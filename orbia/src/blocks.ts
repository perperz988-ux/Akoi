// Wooden building panels: flat 1 m boards (about 10 cm thick) on a local grid that sits flat on the
// round planet. Every build starts a "site" (its own grid, aligned with the ground where you put the
// first panel); panels placed near existing ones join that grid, so walls stay straight.
// A panel can sit in several positions (its "ori"): upright walls on the grid lines, floors/ceilings,
// diagonal walls across a cell and sloped panels for roofs and ramps.
// Three kinds: solid planks (no gaps), planks with an open wooden window and a door frame two panels tall.
import * as THREE from 'three';
import { blockMaterial, clothMaterial } from './render';
import { caster } from './shadows';

export const enum BK { PLANKS = 1, WINDOW = 2, DOOR = 3, DOOR_TOP = 4, STAIRS = 6, BED = 7 }
export const BLOCK_NAMES: Record<number, string> = { 1: 'Pared de tablas', 2: 'Pared con ventana', 3: 'Marco de puerta', 4: 'Marco de puerta', 6: 'Escalera', 7: 'Cama' };
/** Pieces that fill a cell (stairs, beds) instead of being a thin board: they use the upright orientations 9..12. */
export const isSolidPiece = (t: number) => t === BK.STAIRS || t === BK.BED;

export interface Site { id: string; o: THREE.Vector3; r: THREE.Vector3; u: THREE.Vector3; f: THREE.Vector3; rad?: number; }
/** rot is the panel's position (see ORI); door: 0 none, 1 closed door leaf, 2 open. */
export interface Cell { s: Site; i: number; j: number; k: number; t: BK; rot: number; door?: number; fr?: Frame; }
export interface BlockHit { t: number; p: THREE.Vector3; n: THREE.Vector3; cell: Cell; }
interface Frame { o: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3; sx: number; sy: number; }

type Box = [number, number, number, number, number, number]; // x0 y0 z0 x1 y1 z1
const T = 0.05, TT = 0.075, FRAME = 0.12, R2 = Math.SQRT2, H = Math.SQRT1_2;
/** Parts of each panel in panel space: x across (0..1), y up (0..1), z through the thickness (centred on 0). */
interface Parts { wood: Box[]; trim: Box[]; leaf?: Box[]; cloth?: Box[]; pillow?: Box[] }
function parts(t: BK, door = 0): Parts {
  const p = baseParts(t);
  if (door && (t === BK.DOOR || t === BK.DOOR_TOP)) {
    const top = t === BK.DOOR ? 1 : 0.81, L = 1 - 2 * FRAME;
    p.leaf = door === 1
      ? [[FRAME + 0.01, 0, -0.03, 1 - FRAME - 0.01, top, 0.03]]
      : [[FRAME, 0, 0.03, FRAME + 0.06, top, 0.03 + L]]; // swung open on its hinge
    if (door === 1 && t === BK.DOOR) p.trim = [...p.trim, [0.7, 0.9, -0.08, 0.76, 0.98, 0.08]]; // handle
  }
  return p;
}
function baseParts(t: BK): Parts {
  switch (t) {
    case BK.STAIRS: { // four steps climbing along z (panel space = cell space here)
      const wood: Box[] = [], trim: Box[] = [];
      for (let n = 0; n < 4; n++) { wood.push([0, 0, n / 4, 1, (n + 1) / 4 - 0.03, (n + 1) / 4]); trim.push([0, (n + 1) / 4 - 0.03, n / 4 - 0.02, 1, (n + 1) / 4, (n + 1) / 4]); }
      return { wood, trim };
    }
    case BK.BED: { // two cells long: wooden frame, mattress and blanket, pillow at the head (z = 0)
      return {
        wood: [[0.05, 0, 0.05, 0.17, 0.32, 0.17], [0.83, 0, 0.05, 0.95, 0.32, 0.17], [0.05, 0, 1.83, 0.17, 0.32, 1.95], [0.83, 0, 1.83, 0.95, 0.32, 1.95],
          [0.05, 0.2, 0.05, 0.95, 0.32, 1.95]],
        trim: [[0.03, 0.2, -0.02, 0.97, 0.72, 0.06], [0.03, 0.2, 1.92, 0.97, 0.45, 1.98]], // headboard, footboard
        cloth: [[0.08, 0.32, 0.55, 0.92, 0.5, 1.9]],
        pillow: [[0.15, 0.32, 0.1, 0.85, 0.48, 0.5]],
      };
    }
    case BK.WINDOW: {
      const x0 = 0.2, x1 = 0.8, y0 = 0.28, y1 = 0.82;
      return {
        wood: [[0, 0, -T, 1, y0, T], [0, y1, -T, 1, 1, T], [0, y0, -T, x0, y1, T], [x1, y0, -T, 1, y1, T]],
        trim: [
          [x0, y0, -TT, x1, y0 + 0.05, TT], [x0, y1 - 0.05, -TT, x1, y1, TT],
          [x0, y0, -TT, x0 + 0.05, y1, TT], [x1 - 0.05, y0, -TT, x1, y1, TT],
          [0.485, y0, -0.025, 0.515, y1, 0.025], [x0, 0.535, -0.025, x1, 0.565, 0.025], // muntins (cross)
          [x0 - 0.04, y0 - 0.05, -0.11, x1 + 0.04, y0, 0.11], // sill
        ],
      };
    }
    case BK.DOOR: return {
      wood: [[0, 0, -T, FRAME, 1, T], [1 - FRAME, 0, -T, 1, 1, T]],
      trim: [[FRAME, 0, -TT, FRAME + 0.04, 1, TT], [1 - FRAME - 0.04, 0, -TT, 1 - FRAME, 1, TT]],
    };
    case BK.DOOR_TOP: return {
      wood: [[0, 0, -T, FRAME, 1, T], [1 - FRAME, 0, -T, 1, 1, T], [FRAME, 0.85, -T, 1 - FRAME, 1, T]],
      trim: [[FRAME, 0, -TT, FRAME + 0.04, 0.81, TT], [1 - FRAME - 0.04, 0, -TT, 1 - FRAME, 0.81, TT], [FRAME, 0.81, -TT, 1 - FRAME, 0.85, TT]],
    };
    default: return { wood: [[0, 0, -T, 1, 1, T]], trim: [] };
  }
}
const allParts = (p: Parts) => [...p.wood, ...p.trim, ...(p.leaf ?? []), ...(p.cloth ?? []), ...(p.pillow ?? [])];
/** Collision boxes: the wood (the door frame lets you walk through; its lintel is above your head). */
function solids(c: Cell): Box[] {
  if (c.t === BK.BED) return [[0.03, 0, 0, 0.97, 0.5, 1.98]];
  if (c.t === BK.STAIRS) return parts(c.t).wood.map(b => [b[0], b[1], b[2], b[3], b[4] + 0.03, b[5]] as Box);
  const p = parts(c.t, c.door);
  return [...(c.t === BK.DOOR_TOP ? p.wood.slice(0, 2) : p.wood), ...(p.leaf ?? [])];
}

/** Panel positions, in cell space (cell spans 0..1 on each axis): origin, axes, and stretch of x / y. */
type V = [number, number, number];
interface Ori { o: V; x: V; y: V; z: V; sx: number; sy: number; }
export const ORI: Ori[] = [
  { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], sx: 1, sy: 1 },        // 0 wall on the line f = k-0.5
  { o: [0, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [1, 0, 0], sx: 1, sy: 1 },        // 1 wall on the line r = i-0.5
  { o: [0, T, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0], sx: 1, sy: 1 },        // 2 floor / ceiling
  { o: [0, 0, 0], x: [H, 0, H], y: [0, 1, 0], z: [-H, 0, H], sx: R2, sy: 1 },      // 3 diagonal wall ╱
  { o: [0, 0, 1], x: [H, 0, -H], y: [0, 1, 0], z: [H, 0, H], sx: R2, sy: 1 },      // 4 diagonal wall ╲
  { o: [0, 0, 0], x: [1, 0, 0], y: [0, H, H], z: [0, H, -H], sx: 1, sy: R2 },      // 5 slope rising to +f
  { o: [0, 0, 1], x: [1, 0, 0], y: [0, H, -H], z: [0, H, H], sx: 1, sy: R2 },      // 6 slope rising to -f
  { o: [0, 0, 0], x: [0, 0, 1], y: [H, H, 0], z: [-H, H, 0], sx: 1, sy: R2 },      // 7 slope rising to +r
  { o: [1, 0, 0], x: [0, 0, 1], y: [-H, H, 0], z: [H, H, 0], sx: 1, sy: R2 },      // 8 slope rising to -r
  // upright pieces (stairs, beds): y up, z is the way they face / climb
  { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], sx: 1, sy: 1 },        // 9  toward +f
  { o: [1, 0, 1], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1], sx: 1, sy: 1 },      // 10 toward -f
  { o: [0, 0, 1], x: [0, 0, -1], y: [0, 1, 0], z: [1, 0, 0], sx: 1, sy: 1 },       // 11 toward +r
  { o: [1, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [-1, 0, 0], sx: 1, sy: 1 },       // 12 toward -r
];

const key = (s: Site, i: number, j: number, k: number, a: number) => `${s.id}|${i},${j},${k},${a}`;
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

export class Blocks {
  sites: Site[] = [];
  cells = new Map<string, Cell>();
  group = new THREE.Group();
  private meshes = new Map<string, Record<'wood' | 'trim' | 'leaf' | 'cloth' | 'pillow', THREE.Mesh>>();
  private dirtySites = new Set<string>();
  private dirty = true;
  /** Cities already built in this world (so they are not built twice). */
  gen = new Set<string>();
  onChange: () => void = () => { };

  private mats = [blockMaterial(false), blockMaterial(true), clothMaterial(0xb8323a), clothMaterial(0xf2efe6)];

  clear() {
    this.sites = []; this.cells.clear(); this.gen.clear(); this.dirty = true;
    for (const m of this.meshes.values()) for (const x of Object.values(m)) { this.group.remove(x); x.geometry.dispose(); }
    this.meshes.clear(); this.dirtySites.clear();
  }
  private touch(s: Site) { this.dirtySites.add(s.id); this.dirty = true; }

  newSite(at: THREE.Vector3, facing: THREE.Vector3, id?: string): Site { const s = this.makeSite(at, facing, id); this.sites.push(s); return s; }
  /** A grid that is not part of the world yet (used to preview the first panel of a build). */
  makeSite(at: THREE.Vector3, facing: THREE.Vector3, id?: string): Site {
    const u = at.clone().normalize();
    const f = facing.clone().addScaledVector(u, -facing.dot(u)); if (f.lengthSq() < 1e-6) f.set(1, 0, 0).cross(u); f.normalize();
    const r = new THREE.Vector3().crossVectors(u, f).normalize(); // right-handed (r, u, f)
    return { id: id ?? Math.random().toString(36).slice(2, 9), o: at.clone(), r, u, f };
  }
  site(id: string) { return this.sites.find(s => s.id === id); }

  /** The grid to use for a point: an existing site nearby (same "up"), or none. */
  siteNear(p: THREE.Vector3): Site | null {
    let best: Site | null = null, bd = 60;
    const up = v1.copy(p).normalize();
    for (const s of this.sites) { const d = s.o.distanceTo(p); if (d < bd && s.u.dot(up) > 0.995) { bd = d; best = s; } }
    return best;
  }
  /** Local coordinates of a world point in a site (cell i spans x in [i-0.5, i+0.5], j spans y in [j, j+1]). */
  local(s: Site, p: THREE.Vector3): [number, number, number] {
    v1.copy(p).sub(s.o); return [v1.dot(s.r), v1.dot(s.u), v1.dot(s.f)];
  }
  /** World position of a cell's local point (x, y, z in 0..1). */
  toWorld(s: Site, i: number, j: number, k: number, x: number, y: number, z: number, out: THREE.Vector3) {
    return out.copy(s.o).addScaledVector(s.r, i - 0.5 + x).addScaledVector(s.u, j + y).addScaledVector(s.f, k - 0.5 + z);
  }
  get(s: Site, i: number, j: number, k: number, a: number) { return this.cells.get(key(s, i, j, k, a)); }

  /** World frame of a panel: origin, unit axes and the size of its x / y sides. */
  frame(s: Site, i: number, j: number, k: number, a: number): Frame {
    const O = ORI[a] ?? ORI[0];
    const w = (v: V) => new THREE.Vector3().addScaledVector(s.r, v[0]).addScaledVector(s.u, v[1]).addScaledVector(s.f, v[2]);
    return { o: this.toWorld(s, i, j, k, O.o[0], O.o[1], O.o[2], new THREE.Vector3()), x: w(O.x), y: w(O.y), z: w(O.z), sx: O.sx, sy: O.sy };
  }
  /** Middle of a panel in world space. */
  center(c: Cell, out: THREE.Vector3) { const F = this.fr(c); return out.copy(F.o).addScaledVector(F.x, F.sx / 2).addScaledVector(F.y, F.sy / 2); }
  private fr(c: Cell) { return c.fr ??= this.frame(c.s, c.i, c.j, c.k, c.rot); }

  add(s: Site, i: number, j: number, k: number, t: BK, rot = 0, door = 0): boolean {
    if (!(rot >= 0 && rot < ORI.length)) rot = 0;
    const kk = key(s, i, j, k, rot); if (this.cells.has(kk)) return false;
    this.cells.set(kk, { s, i, j, k, t, rot, door: t === BK.DOOR || t === BK.DOOR_TOP ? door : 0 }); this.touch(s);
    // how far the site reaches from its origin (to skip far sites quickly)
    s.rad = Math.max(s.rad ?? 0, Math.hypot(i, j, k) + 2);
    return true;
  }
  remove(c: Cell) {
    this.cells.delete(key(c.s, c.i, c.j, c.k, c.rot));
    // a door frame is two panels
    if (c.t === BK.DOOR) { const up = this.get(c.s, c.i, c.j + 1, c.k, c.rot); if (up?.t === BK.DOOR_TOP) this.cells.delete(key(c.s, c.i, c.j + 1, c.k, c.rot)); }
    if (c.t === BK.DOOR_TOP) { const dn = this.get(c.s, c.i, c.j - 1, c.k, c.rot); if (dn?.t === BK.DOOR) this.cells.delete(key(c.s, c.i, c.j - 1, c.k, c.rot)); }
    this.touch(c.s);
    if (![...this.cells.values()].some(x => x.s === c.s)) this.sites = this.sites.filter(x => x !== c.s);
  }
  /** Opens or closes a door (both of its panels). Returns the new state. */
  toggleDoor(c: Cell, state?: number): number {
    const nd = state ?? (c.door === 1 ? 2 : 1);
    const j0 = c.t === BK.DOOR_TOP ? c.j - 1 : c.j;
    for (const j of [j0, j0 + 1]) { const x = this.get(c.s, c.i, j, c.k, c.rot); if (x && x.door) x.door = nd; }
    this.touch(c.s); return nd;
  }

  // ------------------------------------------------------------------ meshing
  update() { if (this.dirty) { this.dirty = false; this.rebuild(); this.onChange(); } }

  /** Triangles of a panel box, with uvs continuous across neighbouring panels in the same plane. */
  private emit(out: number[][], s: Site, F: Frame, b0: Box) {
    const b = Blocks.scaled(b0, F);
    const ax3 = [F.x, F.y, F.z];
    // the panel origin measured from the site origin along its own axes (keeps the boards lined up)
    v3.copy(F.o).sub(s.o);
    const off = [v3.dot(F.x), v3.dot(F.y), v3.dot(F.z)];
    for (let ax = 0; ax < 3; ax++) for (let sg = 0; sg < 2; sg++) {
      const lo = [b[0], b[1], b[2]], hi = [b[3], b[4], b[5]];
      const plane = sg ? hi[ax] : lo[ax];
      const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
      const corners = [[lo[a1], lo[a2]], [hi[a1], lo[a2]], [hi[a1], hi[a2]], [lo[a1], hi[a2]]];
      const loc = corners.map(([x1, x2]) => { const q = [0, 0, 0]; q[ax] = plane; q[a1] = x1; q[a2] = x2; return q; });
      const pts = loc.map(q => F.o.clone().addScaledVector(F.x, q[0]).addScaledVector(F.y, q[1]).addScaledVector(F.z, q[2]));
      const n = ax3[ax].clone().multiplyScalar(sg ? 1 : -1);
      const cr = v1.subVectors(pts[1], pts[0]).cross(v2.subVectors(pts[2], pts[0]));
      const order = cr.dot(n) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      // uv: boards run along the panel's y; edge faces use the thickness as u
      const uAx = ax === 0 ? 2 : 0, vAx = ax === 1 ? 2 : 1;
      for (const qi of order) {
        const p = pts[qi], q = loc[qi];
        out[0].push(p.x, p.y, p.z); out[1].push(n.x, n.y, n.z);
        out[2].push(q[uAx] + off[uAx], q[vAx] + off[vAx]);
      }
    }
  }

  private rebuild() {
    const by = new Map<string, Cell[]>();
    for (const c of this.cells.values()) if (this.dirtySites.has(c.s.id)) { let l = by.get(c.s.id); if (!l) by.set(c.s.id, (l = [])); l.push(c); }
    for (const id of this.dirtySites) {
      let m = this.meshes.get(id);
      const list = by.get(id);
      if (!list) { if (m) { for (const x of Object.values(m)) { this.group.remove(x); x.geometry.dispose(); } this.meshes.delete(id); } continue; }
      if (!m) {
        const mk = (mat: THREE.Material) => { const x = new THREE.Mesh(new THREE.BufferGeometry(), mat); x.frustumCulled = false; caster(x); this.group.add(x); return x; };
        m = { wood: mk(this.mats[0]), trim: mk(this.mats[1]), leaf: mk(this.mats[1]), cloth: mk(this.mats[2]), pillow: mk(this.mats[3]) };
        this.meshes.set(id, m);
      }
      const out = { wood: [[], [], []], trim: [[], [], []], leaf: [[], [], []], cloth: [[], [], []], pillow: [[], [], []] } as Record<keyof Parts, number[][]>; // pos, normal, uv
      for (const c of list) {
        const pr = parts(c.t, c.door), F = this.fr(c);
        for (const kk of Object.keys(out) as (keyof Parts)[]) for (const b of pr[kk] ?? []) this.emit(out[kk], c.s, F, b);
      }
      for (const kk of Object.keys(out) as (keyof Parts)[]) { const x = m[kk]; x.geometry.dispose(); x.geometry = Blocks.geom(out[kk]); }
    }
    this.dirtySites.clear();
  }
  private static geom(a: number[][]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a[0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(a[1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(a[2], 2));
    g.computeBoundingSphere();
    return g;
  }
  /** Geometry of a panel that is not placed yet (for the placement preview). */
  ghost(s: Site, i: number, k: number, a: number, cells: [number, BK][], door = 0): THREE.BufferGeometry {
    const out: number[][] = [[], [], []];
    for (const [j, t] of cells) {
      const F = this.frame(s, i, j, k, a), pr = parts(t, door);
      for (const b of allParts(pr)) this.emit(out, s, F, b);
    }
    return Blocks.geom(out);
  }

  // ------------------------------------------------------------------ picking & collision
  private near(p: THREE.Vector3, r: number): Cell[] {
    const out: Cell[] = [], near = new Set<Site>();
    for (const s of this.sites) if (s.o.distanceTo(p) < r + (s.rad ?? 60)) near.add(s);
    if (!near.size) return out;
    for (const c of this.cells.values()) if (near.has(c.s) && this.center(c, v2).distanceToSquared(p) < r * r) out.push(c);
    return out;
  }
  private static scaled(b: Box, F: Frame): Box { return [b[0] * F.sx, b[1] * F.sy, b[2], b[3] * F.sx, b[4] * F.sy, b[5]]; }

  /** Ray against every panel part; returns the nearest hit with the face normal. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number): BlockHit | null {
    let best: BlockHit | null = null;
    v2.copy(o).addScaledVector(d, max / 2);
    for (const c of this.near(v2.clone(), max / 2 + 2)) {
      const F = this.fr(c);
      const lo = v1.copy(o).sub(F.o);
      const O = [lo.dot(F.x), lo.dot(F.y), lo.dot(F.z)], D = [d.dot(F.x), d.dot(F.y), d.dot(F.z)];
      const pr = parts(c.t, c.door);
      for (const b0 of allParts(pr)) {
        const b = Blocks.scaled(b0, F);
        let t0 = 0, t1 = best ? best.t : max, ax = -1, sgn = 0, ok = true;
        for (let a = 0; a < 3 && ok; a++) {
          if (Math.abs(D[a]) < 1e-9) { if (O[a] < b[a] || O[a] > b[a + 3]) ok = false; continue; }
          let ta = (b[a] - O[a]) / D[a], tb = (b[a + 3] - O[a]) / D[a];
          let sa = -1; if (ta > tb) { [ta, tb] = [tb, ta]; sa = 1; }
          if (ta > t0) { t0 = ta; ax = a; sgn = sa; }
          if (tb < t1) t1 = tb;
          if (t0 > t1) ok = false;
        }
        if (!ok || ax < 0) continue;
        const n = new THREE.Vector3().addScaledVector([F.x, F.y, F.z][ax], sgn);
        best = { t: t0, p: o.clone().addScaledVector(d, t0), n, cell: c };
      }
    }
    return best;
  }

  /** The body is three spheres stacked on the feet: reports how to push each one out of a panel's boxes. */
  private pushOut(F: Frame, boxes: Box[], pos: THREE.Vector3, up: THREE.Vector3, rad: number, height: number,
    hit: (n: THREE.Vector3, depth: number, h: number, b: Box) => void) {
    for (const h of [rad, height / 2, height - rad]) {
      for (const b0 of boxes) {
        const b = Blocks.scaled(b0, F);
        const c = v1.copy(pos).addScaledVector(up, h).sub(F.o);
        const P = [c.dot(F.x), c.dot(F.y), c.dot(F.z)];
        const Q = [0, 1, 2].map(a => Math.min(Math.max(P[a], b[a]), b[a + 3]));
        const dx = P[0] - Q[0], dy = P[1] - Q[1], dz = P[2] - Q[2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rad * rad) continue;
        const n = new THREE.Vector3();
        let depth: number;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2); depth = rad - d;
          n.addScaledVector(F.x, dx / d).addScaledVector(F.y, dy / d).addScaledVector(F.z, dz / d);
        } else { // centre inside the box: leave by the nearest face
          let ba = 0, bs = 1; depth = Infinity;
          for (let a = 0; a < 3; a++) {
            const dl = P[a] - b[a], dh = b[a + 3] - P[a];
            if (dl < depth) { depth = dl; ba = a; bs = -1; }
            if (dh < depth) { depth = dh; ba = a; bs = 1; }
          }
          depth += rad; n.addScaledVector([F.x, F.y, F.z][ba], bs);
        }
        hit(n, depth, h, b);
      }
    }
  }

  /** Does a sphere (centre in world space) overlap a scaled box of a panel? */
  private static overlaps(F: Frame, b: Box, c: THREE.Vector3, rad: number) {
    const v = v3.copy(c).sub(F.o), P = [v.dot(F.x), v.dot(F.y), v.dot(F.z)];
    let d2 = 0;
    for (let a = 0; a < 3; a++) { const q = Math.min(Math.max(P[a], b[a]), b[a + 3]); d2 += (P[a] - q) ** 2; }
    return d2 < rad * rad;
  }

  /** Would a body (feet at p) overlap the solid parts of a panel that is not placed yet? */
  blocksBody(p: THREE.Vector3, rad: number, h: number, s: Site, i: number, j: number, k: number, t: BK, rot: number): boolean {
    let hit = false;
    this.pushOut(this.frame(s, i, j, k, rot), solids({ s, i, j, k, t, rot }), p, p.clone().normalize(), rad * 0.9, h, (_n, d) => { if (d > 0.02) hit = true; });
    return hit;
  }

  /** Pushes the player out of panels. Returns true when standing on one. */
  collide(pos: THREE.Vector3, vel: THREE.Vector3, rad = 0.3, height = 1.8): boolean {
    let ground = false;
    const up = pos.clone().normalize();
    const cells = this.near(pos, 4);
    for (let pass = 0; pass < 2; pass++) for (const c of cells) {
      const F = this.fr(c);
      this.pushOut(F, solids(c), pos, up, rad, height, (n, depth, h, b) => {
        const nu = n.dot(up);
        // a low edge under the feet (start of a ramp, a floor panel): step up onto it
        if (h === rad && nu <= 0.6) {
          const ctr = new THREE.Vector3();
          for (let lift = 0.05; lift <= 0.45; lift += 0.05) {
            ctr.copy(pos).addScaledVector(up, h + lift);
            if (!Blocks.overlaps(F, b, ctr, rad)) {
              pos.addScaledVector(up, lift); ground = true;
              const vu = vel.dot(up); if (vu < 0) vel.addScaledVector(up, -vu);
              return;
            }
          }
        }
        if (nu > 0.6) { // standing on it: push straight up so slopes don't slide you sideways
          pos.addScaledVector(up, depth / nu); ground = true;
          const vu = vel.dot(up); if (vu < 0) vel.addScaledVector(up, -vu);
          return;
        }
        pos.addScaledVector(n, depth);
        const vn = vel.dot(n); if (vn < 0) vel.addScaledVector(n, -vn);
      });
    }
    return ground;
  }

  // ------------------------------------------------------------------ save / network
  serialize() {
    const used = new Set([...this.cells.values()].map(c => c.s));
    return {
      sites: [...used].map(s => ({ id: s.id, o: s.o.toArray().map(x => +x.toFixed(4)), f: s.f.toArray().map(x => +x.toFixed(6)) })),
      cells: [...this.cells.values()].map(c => c.door ? [c.s.id, c.i, c.j, c.k, c.t, c.rot, c.door] : [c.s.id, c.i, c.j, c.k, c.t, c.rot]),
      gen: [...this.gen],
    };
  }
  load(d: any) {
    this.clear();
    if (!d || !Array.isArray(d.sites)) return;
    for (const s of d.sites) this.siteFrom(s);
    for (const c of d.cells ?? []) { const s = this.site(String(c[0])); if (s) this.add(s, c[1] | 0, c[2] | 0, c[3] | 0, (c[4] | 0) as BK, c[5] | 0, c[6] | 0); }
    for (const g of d.gen ?? []) this.gen.add(String(g));
  }
  siteFrom(s: any): Site {
    const ex = this.site(String(s.id)); if (ex) return ex;
    return this.newSite(new THREE.Vector3().fromArray(s.o), new THREE.Vector3().fromArray(s.f), String(s.id));
  }
  siteData(s: Site) { return { id: s.id, o: s.o.toArray(), f: s.f.toArray() }; }
}
