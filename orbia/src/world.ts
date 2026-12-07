// Chunked signed-density field around the planet. Each chunk keeps quantised densities and per-sample
// materials for a 35³ lattice (1 sample of overlap on each side), regenerated from the terrain function
// plus the player's sculpting operations (which are what gets saved).
import { CHUNK, SEA_R, MIN_H, MAX_H, CORE_R } from './config';
import { Terrain, M } from './terrain';

export const S = CHUNK + 3;        // 35 samples per axis; sample s ↔ world origin + s - 1
const S2 = S * S, S3 = S2 * S;
export const Q = 24;               // quantisation: density * Q stored in Int8 (±5.3 m)
const G = 11, GS = 4;              // coarse grid for expensive noise (every 4 m)

/** pit: dig a straight-walled hole (cylinder along the local up) instead of a sphere. */
export interface Op { x: number; y: number; z: number; r: number; add: boolean; mat: number; pit?: number; }

export class Chunk {
  key: string;
  cx: number; cy: number; cz: number;
  ox: number; oy: number; oz: number;
  dens: Int8Array | null = null;   // null → uniform
  mat: Uint8Array | null = null;
  /** original density of lattice points carved away by digging (0 = untouched): marks dug earth for colouring */
  carved: Int8Array | null = null;
  uniform = 0;                     // value when dens === null
  /** coarse grid of (h, temp, humid) for colouring */
  hgrid: Float32Array | null = null;
  dirty = true;
  meshed = false;
  generated = false;
  mesh: any = null;               // THREE objects owned by the renderer
  flora: any = null;
  trees: Tree[] = [];
  dist = 0;
  constructor(cx: number, cy: number, cz: number) {
    this.cx = cx; this.cy = cy; this.cz = cz;
    this.key = cx + ',' + cy + ',' + cz;
    this.ox = cx * CHUNK; this.oy = cy * CHUNK; this.oz = cz * CHUNK;
  }
}

export interface Tree { id: number; x: number; y: number; z: number; type: number; scale: number; ux: number; uy: number; uz: number; hp: number; }

export function chunkKey(cx: number, cy: number, cz: number) { return cx + ',' + cy + ',' + cz; }

export class World {
  terrain: Terrain;
  chunks = new Map<string, Chunk>();
  ops: Op[] = [];
  opIndex = new Map<string, number[]>();
  removedTrees = new Set<number>();
  constructor(seed: number) { this.terrain = new Terrain(seed); }

  /** Does the chunk possibly contain the surface (or caves)? */
  static relevant(cx: number, cy: number, cz: number): boolean {
    const h = CHUNK * 0.866;
    const c = Math.hypot((cx + 0.5) * CHUNK, (cy + 0.5) * CHUNK, (cz + 0.5) * CHUNK);
    return c + h > CORE_R - 2 && c - h < SEA_R + MAX_H + 4;
  }

  get(cx: number, cy: number, cz: number): Chunk | undefined { return this.chunks.get(chunkKey(cx, cy, cz)); }

  ensure(cx: number, cy: number, cz: number): Chunk {
    const k = chunkKey(cx, cy, cz);
    let c = this.chunks.get(k);
    if (!c) { c = new Chunk(cx, cy, cz); this.chunks.set(k, c); }
    if (!c.generated) this.generateLazy(c);
    return c;
  }

  /** Registers a chunk without generating it yet (the streamer generates it within its time budget). */
  ensureLazy(cx: number, cy: number, cz: number): Chunk {
    const k = chunkKey(cx, cy, cz);
    let c = this.chunks.get(k);
    if (!c) { c = new Chunk(cx, cy, cz); this.chunks.set(k, c); }
    return c;
  }

  generateLazy(c: Chunk) { this.generate(c); c.generated = true; }

  // ---------------------------------------------------------------- generation
  generate(c: Chunk): void {
    const t = this.terrain;
    const cc = Math.hypot((c.cx + 0.5) * CHUNK, (c.cy + 0.5) * CHUNK, (c.cz + 0.5) * CHUNK);
    const half = CHUNK * 0.9;
    const ops = this.opIndex.get(c.key);
    // quick uniform rejects
    if (!ops) {
      if (cc - half > SEA_R + MAX_H + 3) { c.dens = null; c.uniform = -Q * 5; c.hgrid = null; return; }
      if (cc + half < CORE_R - 1) { c.dens = null; c.uniform = Q * 5; return; }
    }
    // coarse grid: h, cave, temp, humid
    const gh = new Float32Array(G * G * G);
    const gcave = new Float32Array(G * G * G);
    const needCave = cc - half < SEA_R + MAX_H; // anywhere with rock
    let gi = 0;
    for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++, gi++) {
      const px = c.ox - 1 + x * GS, py = c.oy - 1 + y * GS, pz = c.oz - 1 + z * GS;
      const r = Math.hypot(px, py, pz) || 1;
      const h = t.height(px / r, py / r, pz / r);
      gh[gi] = h;
      gcave[gi] = needCave && r < SEA_R + h + 4 && r > CORE_R - 4 ? t.cave(px, py, pz) : 99;
    }
    c.hgrid = gh;
    const dens = new Int8Array(S3);
    let min = 999, max = -999;
    let i = 0;
    for (let z = 0; z < S; z++) {
      const pz = c.oz - 1 + z, fz = z / GS, z0 = Math.min(G - 2, fz | 0), tz = fz - z0;
      for (let y = 0; y < S; y++) {
        const py = c.oy - 1 + y, fy = y / GS, y0 = Math.min(G - 2, fy | 0), ty = fy - y0;
        for (let x = 0; x < S; x++, i++) {
          const px = c.ox - 1 + x, fx = x / GS, x0 = Math.min(G - 2, fx | 0), tx = fx - x0;
          const h = tri(gh, x0, y0, z0, tx, ty, tz);
          const r = Math.hypot(px, py, pz);
          let d = SEA_R + h - r;
          if (r < CORE_R) d = 6;
          else if (d > -2) {
            const cv = tri(gcave, x0, y0, z0, tx, ty, tz);
            const fade = d < 6 ? (6 - d) * 1.4 : 0;
            const dc = r - CORE_R;
            d = Math.min(d, cv + fade + (dc < 8 ? (8 - dc) * 3 : 0));
          }
          let q = Math.round(d * Q);
          q = q > 127 ? 127 : q < -127 ? -127 : q;
          dens[i] = q;
          if (q < min) min = q; if (q > max) max = q;
        }
      }
    }
    c.dens = dens;
    c.mat = null; c.carved = null;
    if (ops) { for (const oi of ops) this.applyOp(c, this.ops[oi]); }
    else if (min > 0 || max < 0) { c.uniform = min > 0 ? min : max; c.dens = null; } // no surface
    c.dirty = true;
  }

  /** Interpolated coarse h at a lattice-local position (for colouring). */
  hAt(c: Chunk, lx: number, ly: number, lz: number): number {
    if (!c.hgrid) { const r = Math.hypot(c.ox + lx - 1, c.oy + ly - 1, c.oz + lz - 1); const t = this.terrain; return t.height((c.ox + lx - 1) / r, (c.oy + ly - 1) / r, (c.oz + lz - 1) / r); }
    const fx = Math.min(G - 1.001, Math.max(0, lx / GS)), fy = Math.min(G - 1.001, Math.max(0, ly / GS)), fz = Math.min(G - 1.001, Math.max(0, lz / GS));
    const x0 = Math.min(G - 2, fx | 0), y0 = Math.min(G - 2, fy | 0), z0 = Math.min(G - 2, fz | 0);
    return tri(c.hgrid, x0, y0, z0, fx - x0, fy - y0, fz - z0);
  }

  // ---------------------------------------------------------------- sculpting
  /** Adds a sculpt op, applies it to loaded chunks and returns the touched chunks. */
  sculpt(op: Op, record = true): Chunk[] {
    const id = this.ops.length;
    if (record) this.ops.push(op);
    const touched: Chunk[] = [];
    const m = op.r + 2;
    const x0 = Math.floor((op.x - m - 2) / CHUNK), x1 = Math.floor((op.x + m + 1) / CHUNK);
    const y0 = Math.floor((op.y - m - 2) / CHUNK), y1 = Math.floor((op.y + m + 1) / CHUNK);
    const z0 = Math.floor((op.z - m - 2) / CHUNK), z1 = Math.floor((op.z + m + 1) / CHUNK);
    for (let cz = z0; cz <= z1; cz++) for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const k = chunkKey(cx, cy, cz);
      if (record) { let l = this.opIndex.get(k); if (!l) this.opIndex.set(k, (l = [])); l.push(id); }
      const c = this.chunks.get(k);
      if (c && c.generated) { this.applyOp(c, op); c.dirty = true; touched.push(c); }
    }
    return touched;
  }

  private applyOp(c: Chunk, op: Op): void {
    if (!c.dens) { c.dens = new Int8Array(S3).fill(c.uniform); }
    const dens = c.dens;
    const lx = op.x - (c.ox - 1), ly = op.y - (c.oy - 1), lz = op.z - (c.oz - 1);
    const m = op.r + 2;
    const xa = Math.max(0, Math.floor(lx - m)), xb = Math.min(S - 1, Math.ceil(lx + m));
    const ya = Math.max(0, Math.floor(ly - m)), yb = Math.min(S - 1, Math.ceil(ly + m));
    const za = Math.max(0, Math.floor(lz - m)), zb = Math.min(S - 1, Math.ceil(lz + m));
    if (xa > xb || ya > yb || za > zb) return;
    const ol = Math.hypot(op.x, op.y, op.z) || 1, ux = op.x / ol, uy = op.y / ol, uz = op.z / ol;
    for (let z = za; z <= zb; z++) for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const i = x + y * S + z * S2;
      const wx = c.ox - 1 + x, wy = c.oy - 1 + y, wz = c.oz - 1 + z;
      // never carve the core
      if (!op.add && Math.hypot(wx, wy, wz) < CORE_R + 1) continue;
      let sd: number; // <0 inside the brush
      if (op.pit) {
        // straight-walled hole: radius r around the up axis, from 1.5 m above down to `pit` below the centre
        const vx = x - lx, vy = y - ly, vz = z - lz;
        const al = vx * ux + vy * uy + vz * uz;
        const rad = Math.hypot(vx - al * ux, vy - al * uy, vz - al * uz);
        const dx = rad - op.r, dy = Math.max(-al - op.pit, al - 1.5);
        sd = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
      } else sd = Math.hypot(x - lx, y - ly, z - lz) - op.r;
      const q = Math.max(-127, Math.min(127, Math.round(-sd * Q)));
      if (op.add) {
        if (q > dens[i]) {
          dens[i] = q;
          if (c.carved) c.carved[i] = 0;
          if (q > -Q * 0.9) { if (!c.mat) c.mat = new Uint8Array(S3); c.mat[i] = op.mat; }
        }
      } else if (-q < dens[i]) {
        if (dens[i] > 0) { if (!c.carved) c.carved = new Int8Array(S3); if (dens[i] > c.carved[i]) c.carved[i] = dens[i]; }
        dens[i] = -q;
      }
    }
  }

  // ---------------------------------------------------------------- queries
  /** Density (metres, >0 solid) at a world point, trilinear from the loaded lattice. */
  density(x: number, y: number, z: number): number {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), cz = Math.floor(z / CHUNK);
    if (!World.relevant(cx, cy, cz)) return Math.hypot(x, y, z) < CORE_R ? 5 : -5;
    const c = this.ensure(cx, cy, cz);
    if (!c.dens) return c.uniform / Q;
    const lx = x - c.ox + 1, ly = y - c.oy + 1, lz = z - c.oz + 1;
    const x0 = Math.floor(lx), y0 = Math.floor(ly), z0 = Math.floor(lz);
    const tx = lx - x0, ty = ly - y0, tz = lz - z0;
    const d = c.dens;
    const i = x0 + y0 * S + z0 * S2;
    const a = d[i] + (d[i + 1] - d[i]) * tx;
    const b = d[i + S] + (d[i + S + 1] - d[i + S]) * tx;
    const e = d[i + S2] + (d[i + S2 + 1] - d[i + S2]) * tx;
    const f = d[i + S2 + S] + (d[i + S2 + S + 1] - d[i + S2 + S]) * tx;
    const ab = a + (b - a) * ty, ef = e + (f - e) * ty;
    return (ab + (ef - ab) * tz) / Q;
  }

  /** Placed material at nearest sample, or NATURAL. */
  matAt(x: number, y: number, z: number): number {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), cz = Math.floor(z / CHUNK);
    const c = this.chunks.get(chunkKey(cx, cy, cz));
    if (!c || !c.mat) return M.NATURAL;
    const i = Math.round(x - c.ox + 1) + Math.round(y - c.oy + 1) * S + Math.round(z - c.oz + 1) * S2;
    return c.mat[i] ?? 0;
  }

  normal(x: number, y: number, z: number, out: number[]): number[] {
    const e = 0.5;
    const gx = this.density(x + e, y, z) - this.density(x - e, y, z);
    const gy = this.density(x, y + e, z) - this.density(x, y - e, z);
    const gz = this.density(x, y, z + e) - this.density(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    out[0] = -gx / l; out[1] = -gy / l; out[2] = -gz / l;
    return out;
  }

  /** Ray march to the first solid point. Returns distance or -1. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number): number {
    let t = 0, prev = this.density(ox, oy, oz);
    if (prev > 0) return 0;
    const step = 0.2;
    while (t < maxD) {
      const nt = t + step;
      const d = this.density(ox + dx * nt, oy + dy * nt, oz + dz * nt);
      if (d > 0) {
        let a = t, b = nt; // bisection
        for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (this.density(ox + dx * m, oy + dy * m, oz + dz * m) > 0) b = m; else a = m; }
        return b;
      }
      prev = d; t = nt;
    }
    return -1;
  }

  /** Underwater test: below sea radius and the column is ocean/lake bed (not inside a dry cave). */
  inWater(x: number, y: number, z: number): boolean {
    const r = Math.hypot(x, y, z);
    if (r >= SEA_R) return false;
    const h = this.terrain.height(x / r, y / r, z / r);
    return h < -0.2 && r > SEA_R + MIN_H - 10;
  }

  // ---------------------------------------------------------------- save
  serialize(): string {
    const a: number[] = [];
    for (const o of this.ops) a.push(Math.round(o.x * 10), Math.round(o.y * 10), Math.round(o.z * 10), Math.round(o.r * 10), (o.add ? 1 : 0) | (o.mat << 1));
    return a.join(',') + '|' + [...this.removedTrees].join(',');
  }

  deserialize(s: string): void {
    const [ops, trees] = s.split('|');
    if (ops) {
      const a = ops.split(',').map(Number);
      for (let i = 0; i + 4 < a.length; i += 5) this.sculpt({ x: a[i] / 10, y: a[i + 1] / 10, z: a[i + 2] / 10, r: a[i + 3] / 10, add: !!(a[i + 4] & 1), mat: a[i + 4] >> 1 });
    }
    if (trees) for (const t of trees.split(',')) if (t) this.removedTrees.add(Number(t));
  }
}

function tri(g: Float32Array, x0: number, y0: number, z0: number, tx: number, ty: number, tz: number): number {
  const i = x0 + y0 * G + z0 * G * G;
  const a = g[i] + (g[i + 1] - g[i]) * tx;
  const b = g[i + G] + (g[i + G + 1] - g[i + G]) * tx;
  const e = g[i + G * G] + (g[i + G * G + 1] - g[i + G * G]) * tx;
  const f = g[i + G * G + G] + (g[i + G * G + G + 1] - g[i + G * G + G]) * tx;
  const ab = a + (b - a) * ty, ef = e + (f - e) * ty;
  return ab + (ef - ab) * tz;
}
