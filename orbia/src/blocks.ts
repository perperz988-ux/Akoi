// Wooden building blocks: 1 m cubes on a local grid that sits flat on the round planet.
// Every build starts a "site" (its own grid, aligned with the ground where you put the first block);
// blocks placed next to existing ones join that grid, so walls stay straight and roofs can step
// diagonally into triangles. Three kinds: solid planks (no gaps), planks with an open wooden window and a
// door frame two blocks tall you can walk through.
import * as THREE from 'three';
import { blockMaterial, glassMaterial } from './render';

export const enum BK { PLANKS = 1, WINDOW = 2, DOOR = 3, DOOR_TOP = 4 }
export const BLOCK_NAMES: Record<number, string> = { 1: 'Tablas de madera', 2: 'Tablas con ventana', 3: 'Marco de puerta', 4: 'Marco de puerta' };

export interface Site { id: string; o: THREE.Vector3; r: THREE.Vector3; u: THREE.Vector3; f: THREE.Vector3; }
export interface Cell { s: Site; i: number; j: number; k: number; t: BK; rot: number; }
export interface BlockHit { t: number; p: THREE.Vector3; n: THREE.Vector3; cell: Cell; }

type Box = [number, number, number, number, number, number]; // x0 y0 z0 x1 y1 z1 in cell units (0..1)
const FRAME = 0.12;
/** Solid parts of each kind, before rotation (opening faces ±z). The second list is the darker trim. */
function parts(t: BK): { wood: Box[]; trim: Box[]; glass?: Box } {
  switch (t) {
    case BK.WINDOW: {
      const x0 = 0.2, x1 = 0.8, y0 = 0.28, y1 = 0.82;
      return {
        wood: [[0, 0, 0, 1, y0, 1], [0, y1, 0, 1, 1, 1], [0, y0, 0, x0, y1, 1], [x1, y0, 0, 1, y1, 1]],
        trim: [
          [x0, y0, 0.38, x1, y0 + 0.05, 0.62], [x0, y1 - 0.05, 0.38, x1, y1, 0.62],
          [x0, y0, 0.38, x0 + 0.05, y1, 0.62], [x1 - 0.05, y0, 0.38, x1, y1, 0.62],
          [0.485, y0, 0.46, 0.515, y1, 0.54], [x0, 0.535, 0.46, x1, 0.565, 0.54], // muntins (cross)
          [x0 - 0.04, y0 - 0.06, -0.04, x1 + 0.04, y0, 0.06], // sill outside
        ],
      };
    }
    case BK.DOOR: return {
      wood: [[0, 0, 0, FRAME, 1, 1], [1 - FRAME, 0, 0, 1, 1, 1]],
      trim: [[FRAME, 0, 0.3, FRAME + 0.05, 1, 0.7], [1 - FRAME - 0.05, 0, 0.3, 1 - FRAME, 1, 0.7]],
    };
    case BK.DOOR_TOP: return {
      wood: [[0, 0, 0, FRAME, 1, 1], [1 - FRAME, 0, 0, 1, 1, 1], [FRAME, 0.9, 0, 1 - FRAME, 1, 1]],
      trim: [[FRAME, 0, 0.3, FRAME + 0.05, 0.9, 0.7], [1 - FRAME - 0.05, 0, 0.3, 1 - FRAME, 0.9, 0.7], [FRAME, 0.85, 0.3, 1 - FRAME, 0.9, 0.7]],
    };
    default: return { wood: [[0, 0, 0, 1, 1, 1]], trim: [] };
  }
}
/** Collision boxes (the door frame lets you walk through; the window is solid). */
function solids(t: BK): Box[] {
  if (t === BK.DOOR) return [[0, 0, 0, FRAME, 1, 1], [1 - FRAME, 0, 0, 1, 1, 1]];
  if (t === BK.DOOR_TOP) return [[0, 0, 0, FRAME, 1, 1], [1 - FRAME, 0, 0, 1, 1, 1], [FRAME, 0.9, 0, 1 - FRAME, 1, 1]];
  return [[0, 0, 0, 1, 1, 1]];
}
/** Rotation 1 turns the opening to face ±x. */
function rotBox(b: Box, rot: number): Box { return rot ? [b[2], b[1], 1 - b[3], b[5], b[4], 1 - b[0]] : b; }

const key = (s: Site, i: number, j: number, k: number) => `${s.id}|${i},${j},${k}`;
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

export class Blocks {
  sites: Site[] = [];
  cells = new Map<string, Cell>();
  group = new THREE.Group();
  private wood: THREE.Mesh; private trim: THREE.Mesh; private glass: THREE.Mesh;
  private dirty = true;
  onChange: () => void = () => { };

  constructor() {
    const mk = (m: THREE.Material) => { const x = new THREE.Mesh(new THREE.BufferGeometry(), m); x.frustumCulled = false; this.group.add(x); return x; };
    this.wood = mk(blockMaterial(false)); this.trim = mk(blockMaterial(true)); this.glass = mk(glassMaterial());
    this.glass.renderOrder = 3;
  }

  clear() { this.sites = []; this.cells.clear(); this.dirty = true; }

  newSite(at: THREE.Vector3, facing: THREE.Vector3, id?: string): Site {
    const u = at.clone().normalize();
    const f = facing.clone().addScaledVector(u, -facing.dot(u)); if (f.lengthSq() < 1e-6) f.set(1, 0, 0).cross(u); f.normalize();
    const r = new THREE.Vector3().crossVectors(u, f).normalize(); // right-handed (r, u, f)
    const s: Site = { id: id ?? Math.random().toString(36).slice(2, 9), o: at.clone(), r, u, f };
    this.sites.push(s); return s;
  }
  site(id: string) { return this.sites.find(s => s.id === id); }

  /** The grid to use for a point: an existing site nearby (same "up"), or none. */
  siteNear(p: THREE.Vector3): Site | null {
    let best: Site | null = null, bd = 60;
    const up = v1.copy(p).normalize();
    for (const s of this.sites) { const d = s.o.distanceTo(p); if (d < bd && s.u.dot(up) > 0.995) { bd = d; best = s; } }
    return best;
  }
  /** Cell coordinates of a point in a site's grid. */
  cellOf(s: Site, p: THREE.Vector3): [number, number, number] {
    v1.copy(p).sub(s.o);
    return [Math.floor(v1.dot(s.r) + 0.5), Math.floor(v1.dot(s.u)), Math.floor(v1.dot(s.f) + 0.5)];
  }
  /** World position of a cell's local point (x, y, z in 0..1). */
  toWorld(s: Site, i: number, j: number, k: number, x: number, y: number, z: number, out: THREE.Vector3) {
    return out.copy(s.o).addScaledVector(s.r, i - 0.5 + x).addScaledVector(s.u, j + y).addScaledVector(s.f, k - 0.5 + z);
  }
  get(s: Site, i: number, j: number, k: number) { return this.cells.get(key(s, i, j, k)); }

  add(s: Site, i: number, j: number, k: number, t: BK, rot = 0): boolean {
    const kk = key(s, i, j, k); if (this.cells.has(kk)) return false;
    this.cells.set(kk, { s, i, j, k, t, rot }); this.dirty = true; return true;
  }
  remove(c: Cell) {
    this.cells.delete(key(c.s, c.i, c.j, c.k));
    // a door frame is two cells
    if (c.t === BK.DOOR) { const up = this.get(c.s, c.i, c.j + 1, c.k); if (up?.t === BK.DOOR_TOP) this.cells.delete(key(c.s, c.i, c.j + 1, c.k)); }
    if (c.t === BK.DOOR_TOP) { const dn = this.get(c.s, c.i, c.j - 1, c.k); if (dn?.t === BK.DOOR) this.cells.delete(key(c.s, c.i, c.j - 1, c.k)); }
    for (const s of [...this.sites]) if (![...this.cells.values()].some(x => x.s === s)) this.sites = this.sites.filter(x => x !== s);
    this.dirty = true;
  }

  // ------------------------------------------------------------------ meshing
  update() { if (this.dirty) { this.dirty = false; this.rebuild(); this.onChange(); } }

  private rebuild() {
    const W: number[][] = [[], [], []], T: number[][] = [[], [], []], G: number[][] = [[], [], []]; // pos, normal, uv
    const p = new THREE.Vector3(), nW = new THREE.Vector3();
    const solidAt = (s: Site, i: number, j: number, k: number) => this.get(s, i, j, k)?.t === BK.PLANKS;
    const emit = (out: number[][], c: Cell, b: Box, cull: boolean, wOnly = false) => {
      const { s, i, j, k } = c;
      // 6 faces: axis, sign
      for (let ax = 0; ax < 3; ax++) for (let sg = 0; sg < 2; sg++) {
        const lo = [b[0], b[1], b[2]], hi = [b[3], b[4], b[5]];
        const plane = sg ? hi[ax] : lo[ax];
        // hide faces pressed against a solid neighbour
        if (cull && (plane <= 0.0001 || plane >= 0.9999)) {
          const d = [0, 0, 0]; d[ax] = sg ? 1 : -1;
          if (solidAt(s, i + d[0], j + d[1], k + d[2])) continue;
        }
        if (wOnly && ax !== 2) continue;
        const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
        const corners = [[lo[a1], lo[a2]], [hi[a1], lo[a2]], [hi[a1], hi[a2]], [lo[a1], hi[a2]]];
        const quad: THREE.Vector3[] = corners.map(([x1, x2]) => {
          const q = [0, 0, 0]; q[ax] = plane; q[a1] = x1; q[a2] = x2;
          return this.toWorld(s, i, j, k, q[0], q[1], q[2], new THREE.Vector3());
        });
        const ln = [0, 0, 0]; ln[ax] = sg ? 1 : -1;
        nW.set(0, 0, 0).addScaledVector(s.r, ln[0]).addScaledVector(s.u, ln[1]).addScaledVector(s.f, ln[2]);
        // uv: continuous across neighbouring blocks; boards run horizontally on walls
        const uvOf = (qi: number) => {
          const [x1, x2] = corners[qi]; const q = [0, 0, 0]; q[ax] = plane; q[a1] = x1; q[a2] = x2;
          const X = i + q[0], Y = j + q[1], Z = k + q[2];
          return ax === 1 ? [X, Z] : ax === 0 ? [Z, Y] : [X, Y];
        };
        // winding: (a1, a2) order gives outward normal along +ax; flip for the negative side
        const order = sg ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const qi of order) {
          p.copy(quad[qi]); out[0].push(p.x, p.y, p.z); out[1].push(nW.x, nW.y, nW.z);
          const uv = uvOf(qi); out[2].push(uv[0], uv[1]);
        }
      }
    };
    for (const c of this.cells.values()) {
      const pr = parts(c.t);
      for (const b of pr.wood) emit(W, c, rotBox(b, c.rot), true);
      for (const b of pr.trim) emit(T, c, rotBox(b, c.rot), false);
      if (pr.glass) emit(G, c, rotBox(pr.glass, c.rot), false, false);
    }
    const set = (m: THREE.Mesh, a: number[][]) => {
      m.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(a[0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(a[1], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(a[2], 2));
      g.computeBoundingSphere();
      m.geometry = g;
    };
    set(this.wood, W); set(this.trim, T); set(this.glass, G);
  }

  // ------------------------------------------------------------------ picking & collision
  private near(p: THREE.Vector3, r: number): Cell[] {
    const out: Cell[] = [];
    for (const c of this.cells.values()) {
      this.toWorld(c.s, c.i, c.j, c.k, 0.5, 0.5, 0.5, v2);
      if (v2.distanceToSquared(p) < r * r) out.push(c);
    }
    return out;
  }

  /** Ray against every block part; returns the nearest hit with the face normal. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number): BlockHit | null {
    let best: BlockHit | null = null;
    v2.copy(o).addScaledVector(d, max / 2);
    for (const c of this.near(v2, max / 2 + 2)) {
      const { s } = c;
      // ray in the cell's local frame
      const lo = v1.copy(o).sub(s.o);
      const ox = lo.dot(s.r) - (c.i - 0.5), oy = lo.dot(s.u) - c.j, oz = lo.dot(s.f) - (c.k - 0.5);
      const dx = d.dot(s.r), dy = d.dot(s.u), dz = d.dot(s.f);
      const boxes = [...parts(c.t).wood, ...parts(c.t).trim].map(b => rotBox(b, c.rot));
      for (const b of boxes) {
        let t0 = 0, t1 = best ? best.t : max, ax = -1, sgn = 0;
        const O = [ox, oy, oz], D = [dx, dy, dz];
        let ok = true;
        for (let a = 0; a < 3 && ok; a++) {
          if (Math.abs(D[a]) < 1e-9) { if (O[a] < b[a] || O[a] > b[a + 3]) ok = false; continue; }
          let ta = (b[a] - O[a]) / D[a], tb = (b[a + 3] - O[a]) / D[a];
          let sa = -1; if (ta > tb) { [ta, tb] = [tb, ta]; sa = 1; }
          if (ta > t0) { t0 = ta; ax = a; sgn = sa; }
          if (tb < t1) t1 = tb;
          if (t0 > t1) ok = false;
        }
        if (!ok || ax < 0) continue;
        const n = new THREE.Vector3().addScaledVector([s.r, s.u, s.f][ax], sgn);
        best = { t: t0, p: o.clone().addScaledVector(d, t0), n, cell: c };
      }
    }
    return best;
  }

  /** Is any solid part inside the box around a body (feet at p, up, radius, height)? */
  blocksBody(p: THREE.Vector3, rad: number, h: number, s: Site, i: number, j: number, k: number, t: BK, rot: number): boolean {
    const lo = v1.copy(p).sub(s.o);
    const px = lo.dot(s.r) - (i - 0.5), py = lo.dot(s.u) - j, pz = lo.dot(s.f) - (k - 0.5);
    for (const b0 of solids(t)) {
      const b = rotBox(b0, rot);
      if (px + rad > b[0] && px - rad < b[3] && pz + rad > b[2] && pz - rad < b[5] && py + h > b[1] && py < b[4]) return true;
    }
    return false;
  }

  /** Pushes the player out of blocks. Returns true when standing on one. */
  collide(pos: THREE.Vector3, vel: THREE.Vector3, rad = 0.3, height = 1.8): boolean {
    let ground = false;
    for (const c of this.near(pos, 4)) {
      const { s } = c;
      for (const b0 of solids(c.t)) {
        const b = rotBox(b0, c.rot);
        const lo = v1.copy(pos).sub(s.o);
        const px = lo.dot(s.r) - (c.i - 0.5), py = lo.dot(s.u) - c.j, pz = lo.dot(s.f) - (c.k - 0.5);
        const ox = Math.min(px + rad, b[3]) - Math.max(px - rad, b[0]);
        const oz = Math.min(pz + rad, b[5]) - Math.max(pz - rad, b[2]);
        const oy = Math.min(py + height, b[4]) - Math.max(py, b[1]);
        if (ox <= 0 || oy <= 0 || oz <= 0) continue;
        const vu = vel.dot(s.u);
        // landing on top (or a small step)
        const top = b[4] - py;
        if (top <= 0.55 && vu <= 0.5) { pos.addScaledVector(s.u, top); if (vu < 0) vel.addScaledVector(s.u, -vu); ground = true; continue; }
        // head under a block
        if (py + height - b[1] < 0.3 && vu > 0) { pos.addScaledVector(s.u, -(py + height - b[1])); vel.addScaledVector(s.u, -vu); continue; }
        // sideways: the smaller overlap
        if (ox < oz) {
          const dir = px < (b[0] + b[3]) / 2 ? -1 : 1;
          pos.addScaledVector(s.r, dir * ox); const vr = vel.dot(s.r); if (vr * dir < 0) vel.addScaledVector(s.r, -vr);
        } else {
          const dir = pz < (b[2] + b[5]) / 2 ? -1 : 1;
          pos.addScaledVector(s.f, dir * oz); const vf = vel.dot(s.f); if (vf * dir < 0) vel.addScaledVector(s.f, -vf);
        }
      }
    }
    return ground;
  }

  // ------------------------------------------------------------------ save / network
  serialize() {
    const used = new Set([...this.cells.values()].map(c => c.s));
    return {
      sites: [...used].map(s => ({ id: s.id, o: s.o.toArray().map(x => +x.toFixed(4)), f: s.f.toArray().map(x => +x.toFixed(6)) })),
      cells: [...this.cells.values()].map(c => [c.s.id, c.i, c.j, c.k, c.t, c.rot]),
    };
  }
  load(d: any) {
    this.clear();
    if (!d || !Array.isArray(d.sites)) return;
    for (const s of d.sites) this.siteFrom(s);
    for (const c of d.cells ?? []) { const s = this.site(String(c[0])); if (s) this.add(s, c[1] | 0, c[2] | 0, c[3] | 0, (c[4] | 0) as BK, c[5] | 0); }
  }
  siteFrom(s: any): Site {
    const ex = this.site(String(s.id)); if (ex) return ex;
    return this.newSite(new THREE.Vector3().fromArray(s.o), new THREE.Vector3().fromArray(s.f), String(s.id));
  }
  siteData(s: Site) { return { id: s.id, o: s.o.toArray(), f: s.f.toArray() }; }

  /** An A-frame cabin of planks (a triangular gable like the builds in the videos): door, windows. */
  buildCabin(s: Site) {
    const W = 3, L = 3; // half sizes → 7 wide, 7 long
    for (let k = -L; k <= L; k++) {
      // triangular profile: each layer steps in one block on both sides
      for (let j = 0; j <= W; j++) {
        const x = W - j;
        const end = k === -L || k === L;
        if (end) {
          for (let i = -x; i <= x; i++) {
            if (k === -L && i === 0 && j <= 1) { if (j === 0) { this.add(s, 0, 0, k, BK.DOOR); this.add(s, 0, 1, k, BK.DOOR_TOP); } continue; }
            const win = k === L && j === 1 && Math.abs(i) === 1;
            this.add(s, i, j, k, win ? BK.WINDOW : BK.PLANKS);
          }
        } else {
          this.add(s, -x, j, k, BK.PLANKS); this.add(s, x, j, k, BK.PLANKS);
          if (j === 0 && k === 0) { this.cells.delete(key(s, -x, 0, 0)); this.cells.delete(key(s, x, 0, 0)); this.add(s, -x, 0, 0, BK.WINDOW, 1); this.add(s, x, 0, 0, BK.WINDOW, 1); }
        }
      }
      this.add(s, 0, W + 1, k, BK.PLANKS); // ridge
    }
    this.dirty = true;
  }
}
