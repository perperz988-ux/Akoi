// Vegetation and rocks scattered on the natural surface: low-poly but naturalistic trees (oak, birch,
// spruce, palm, jungle, acacia, willow, cactus), boulders, bushes, plus wind-swayed grass and flowers.
import { hash3 } from './noise';
import { Biome } from './terrain';
import type { Tree } from './world';

export const enum TT { OAK, BIRCH, SPRUCE, PALM, JUNGLE, ACACIA, CACTUS, WILLOW, ROCK, DEAD, SNOW_SPRUCE, BERRY }
export const TREE_NAMES = ['Roble', 'Abedul', 'Abeto', 'Palmera', 'Ceiba', 'Acacia', 'Cactus', 'Sauce', 'Roca', 'Arbusto seco', 'Abeto nevado', 'Arbusto de bayas'];
/** hits needed to fell by hand; radius of trunk for collision; height for targeting */
export const TREE_INFO: { hp: number; r: number; h: number; wood: number }[] = [
  { hp: 6, r: 0.35, h: 6, wood: 4 }, { hp: 5, r: 0.25, h: 7, wood: 3 }, { hp: 6, r: 0.32, h: 9, wood: 4 }, { hp: 5, r: 0.25, h: 7, wood: 3 },
  { hp: 9, r: 0.6, h: 13, wood: 7 }, { hp: 6, r: 0.3, h: 6, wood: 3 }, { hp: 2, r: 0.35, h: 3, wood: 0 }, { hp: 6, r: 0.4, h: 7, wood: 4 },
  { hp: 8, r: 0.9, h: 1.4, wood: 0 }, { hp: 1, r: 0.2, h: 0.8, wood: 0 }, { hp: 6, r: 0.32, h: 9, wood: 4 }, { hp: 1, r: 0.4, h: 1, wood: 0 },
];

interface Spawn { type: number; p: number; }
const TREES_BY_BIOME: Record<number, Spawn[]> = {
  [Biome.PLAINS]: [{ type: TT.OAK, p: 0.0016 }, { type: TT.BERRY, p: 0.0012 }, { type: TT.ROCK, p: 0.0006 }],
  [Biome.FOREST]: [{ type: TT.OAK, p: 0.013 }, { type: TT.BIRCH, p: 0.002 }, { type: TT.BERRY, p: 0.001 }, { type: TT.ROCK, p: 0.0005 }],
  [Biome.BIRCH]: [{ type: TT.BIRCH, p: 0.011 }, { type: TT.OAK, p: 0.002 }, { type: TT.BERRY, p: 0.001 }],
  [Biome.TAIGA]: [{ type: TT.SPRUCE, p: 0.013 }, { type: TT.ROCK, p: 0.001 }, { type: TT.BERRY, p: 0.0015 }],
  [Biome.TUNDRA]: [{ type: TT.SNOW_SPRUCE, p: 0.0018 }, { type: TT.ROCK, p: 0.001 }],
  [Biome.DESERT]: [{ type: TT.CACTUS, p: 0.0016 }, { type: TT.DEAD, p: 0.002 }, { type: TT.ROCK, p: 0.0005 }],
  [Biome.SAVANNA]: [{ type: TT.ACACIA, p: 0.0024 }, { type: TT.DEAD, p: 0.0006 }, { type: TT.ROCK, p: 0.0005 }],
  [Biome.JUNGLE]: [{ type: TT.JUNGLE, p: 0.011 }, { type: TT.PALM, p: 0.003 }, { type: TT.BERRY, p: 0.002 }],
  [Biome.SWAMP]: [{ type: TT.WILLOW, p: 0.006 }, { type: TT.BERRY, p: 0.001 }],
  [Biome.BEACH]: [{ type: TT.PALM, p: 0.0035 }],
  [Biome.MOUNTAIN]: [{ type: TT.SPRUCE, p: 0.0022 }, { type: TT.ROCK, p: 0.004 }],
  [Biome.SNOW_PEAK]: [{ type: TT.ROCK, p: 0.0012 }],
};
const GRASS_BY_BIOME: Record<number, number> = {
  [Biome.PLAINS]: 0.4, [Biome.FOREST]: 0.16, [Biome.BIRCH]: 0.25, [Biome.TAIGA]: 0.08, [Biome.SAVANNA]: 0.35,
  [Biome.JUNGLE]: 0.3, [Biome.SWAMP]: 0.25, [Biome.MOUNTAIN]: 0.03, [Biome.TUNDRA]: 0.02,
};
const GRASS_TINT: Record<number, number> = {
  [Biome.PLAINS]: 0x7fae46, [Biome.FOREST]: 0x5b8f34, [Biome.BIRCH]: 0x78a648, [Biome.TAIGA]: 0x5a7a40,
  [Biome.SAVANNA]: 0xbcae58, [Biome.JUNGLE]: 0x45a02a, [Biome.SWAMP]: 0x56682e, [Biome.MOUNTAIN]: 0x7c9a52, [Biome.TUNDRA]: 0xa8b48a,
};

export interface FloraData {
  pos: number[]; nor: number[]; col: number[]; sway: number[]; idx: number[];
  gpos: number[]; guv: number[]; gcol: number[]; gsway: number[]; gidx: number[];
  trees: Tree[];
}

/** Builds vegetation for a chunk from mesher ground candidates. */
/** Areas without trees (cities): centre and radius in world space. */
export let treeBlockers: { x: number; y: number; z: number; r: number }[] = [];
export function setTreeBlockers(b: typeof treeBlockers) { treeBlockers = b; }
const blocked = (x: number, y: number, z: number) => treeBlockers.some(b => (x - b.x) ** 2 + (y - b.y) ** 2 + (z - b.z) ** 2 < b.r * b.r);

export function buildFlora(ground: number[], seed: number, removed: Set<number>, grassOn: boolean): FloraData {
  const F: FloraData = { pos: [], nor: [], col: [], sway: [], idx: [], gpos: [], guv: [], gcol: [], gsway: [], gidx: [], trees: [] };
  for (let g = 0; g < ground.length; g += 9) {
    const px = ground[g], py = ground[g + 1], pz = ground[g + 2];
    const biome = ground[g + 7], temp = ground[g + 8];
    const qx = Math.round(px * 2), qy = Math.round(py * 2), qz = Math.round(pz * 2);
    const hsh = hash3(qx, qy, qz, seed);
    const r = Math.hypot(px, py, pz); const ux = px / r, uy = py / r, uz = pz / r;
    let acc = 0, placed = false;
    const list = TREES_BY_BIOME[biome];
    if (list) for (const s of list) {
      acc += s.p;
      if (hsh < acc) {
        if (s.type === TT.PALM && biome === Biome.BEACH && temp < 0.55) break;
        const id = (qx * 73856093) ^ (qy * 19349663) ^ (qz * 83492791);
        if (removed.has(id) || blocked(px, py, pz)) break;
        const scale = 0.75 + hash3(qx, qy, qz, seed + 9) * 0.6;
        const tr: Tree = { id, x: px - ux * 0.25, y: py - uy * 0.25, z: pz - uz * 0.25, type: s.type, scale, ux, uy, uz, hp: TREE_INFO[s.type].hp };
        F.trees.push(tr);
        addTree(F, tr, hash3(qx, qy, qz, seed + 77));
        placed = true;
        break;
      }
    }
    if (placed || !grassOn) continue;
    const gp = GRASS_BY_BIOME[biome] ?? 0;
    const h2 = hash3(qx, qz, qy, seed + 5);
    if (h2 < gp) {
      const flower = hash3(qy, qx, qz, seed + 6);
      const kind = flower < 0.08 ? 1 : flower < 0.14 ? 2 : flower < 0.17 ? 3 : 0;
      addTuft(F, px, py, pz, ux, uy, uz, GRASS_TINT[biome] ?? 0x7fae46, kind, h2 * 97);
    }
  }
  return F;
}

// ---------------------------------------------------------------- geometry helpers (local frame → world)
let bx = [0, 0, 0], by = [0, 0, 0], bz = [0, 0, 0], org = [0, 0, 0];
function frame(x: number, y: number, z: number, ux: number, uy: number, uz: number, rot: number) {
  by = [ux, uy, uz];
  // any tangent
  let tx = Math.abs(uy) < 0.9 ? 0 : 1, ty = Math.abs(uy) < 0.9 ? 1 : 0, tz = 0;
  // t = normalize(cross(helper, up))
  let ax = ty * uz - tz * uy, ay = tz * ux - tx * uz, az = tx * uy - ty * ux;
  let l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;
  let cx = uy * az - uz * ay, cy = uz * ax - ux * az, cz = ux * ay - uy * ax;
  const c = Math.cos(rot), s = Math.sin(rot);
  bx = [ax * c + cx * s, ay * c + cy * s, az * c + cz * s];
  bz = [cx * c - ax * s, cy * c - ay * s, cz * c - az * s];
  org = [x, y, z];
}
function tp(lx: number, ly: number, lz: number, out: number[]) {
  out.push(org[0] + bx[0] * lx + by[0] * ly + bz[0] * lz, org[1] + bx[1] * lx + by[1] * ly + bz[1] * lz, org[2] + bx[2] * lx + by[2] * ly + bz[2] * lz);
}
function tn(lx: number, ly: number, lz: number, out: number[]) {
  const x = bx[0] * lx + by[0] * ly + bz[0] * lz, y = bx[1] * lx + by[1] * ly + bz[1] * lz, z = bx[2] * lx + by[2] * ly + bz[2] * lz;
  const l = Math.hypot(x, y, z) || 1; out.push(x / l, y / l, z / l);
}

let rs = 1;
function rnd() { rs = (rs * 16807) % 2147483647; return rs / 2147483647; }

function colv(hex: number, v: number, out: number[]) {
  out.push(((hex >> 16) & 255) / 255 * v, ((hex >> 8) & 255) / 255 * v, (hex & 255) / 255 * v);
}

/** Tapered cylinder (trunk/branch) between local points a→b. */
function cyl(F: FloraData, ax: number, ay: number, az: number, bx2: number, by2: number, bz2: number, r0: number, r1: number, hex: number, sides: number, swayA: number, swayB: number, bark = 0) {
  const dx = bx2 - ax, dy = by2 - ay, dz = bz2 - az; const L = Math.hypot(dx, dy, dz);
  const wx = dx / L, wy = dy / L, wz = dz / L;
  let px = Math.abs(wy) < 0.95 ? 0 : 1, py = Math.abs(wy) < 0.95 ? 1 : 0;
  let ux = py * wz - 0 * wy, uy = 0 * wx - px * wz, uz = px * wy - py * wx; let l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
  const vx = wy * uz - wz * uy, vy = wz * ux - wx * uz, vz = wx * uy - wy * ux;
  const base = F.pos.length / 3;
  for (let s = 0; s <= sides; s++) {
    const a = (s / sides) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    const nx = ux * c + vx * sn, ny = uy * c + vy * sn, nz = uz * c + vz * sn;
    tp(ax + nx * r0, ay + ny * r0, az + nz * r0, F.pos); tn(nx, ny, nz, F.nor);
    tp(bx2 + nx * r1, by2 + ny * r1, bz2 + nz * r1, F.pos); tn(nx, ny, nz, F.nor);
    const v = 0.85 + 0.15 * Math.sin(a * 3);
    if (bark) { colv(s % 3 === 0 ? 0x8a867c : hex, v, F.col); colv(s % 4 === 1 ? 0x8a867c : hex, v, F.col); }
    else { colv(hex, v * 0.9, F.col); colv(hex, v, F.col); }
    F.sway.push(swayA, swayB);
  }
  for (let s = 0; s < sides; s++) { const i = base + s * 2; F.idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3); }
}

/** Jittered icosphere blob (canopy, rock, bush). */
const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  // one subdivision
  const mid = new Map<string, number>();
  const m = (a: number, b: number) => { const k = a < b ? a + '_' + b : b + '_' + a; let r = mid.get(k); if (r !== undefined) return r; const p = [(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]; const l = Math.hypot(p[0], p[1], p[2]); v.push([p[0] / l, p[1] / l, p[2] / l]); r = v.length - 1; mid.set(k, r); return r; };
  const f2: number[][] = [];
  for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); f2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
  return { v, f: f2 };
})();

function blob(F: FloraData, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, hex: number, jitter: number, sway: number, flatBottom = 0) {
  const base = F.pos.length / 3;
  for (const p of ICO.v) {
    const j = 1 + (rnd() - 0.5) * jitter;
    let y = p[1]; if (flatBottom && y < -flatBottom) y = -flatBottom + (y + flatBottom) * 0.25;
    tp(cx + p[0] * rx * j, cy + y * ry * j, cz + p[2] * rz * j, F.pos);
    tn(p[0] / rx, p[1] / ry, p[2] / rz, F.nor);
    // darker underneath and inside, lighter on top: fake sub-surface light for foliage
    const v = (0.62 + 0.38 * (p[1] * 0.5 + 0.5)) * (0.9 + rnd() * 0.2);
    colv(hex, v, F.col); F.sway.push(sway);
  }
  for (const [a, b, c] of ICO.f) F.idx.push(base + a, base + c, base + b);
}

function cone(F: FloraData, y0: number, y1: number, r: number, hex: number, sides: number, sway: number) {
  const base = F.pos.length / 3;
  tp(0, y1, 0, F.pos); tn(0, 1, 0, F.nor); colv(hex, 1.05, F.col); F.sway.push(sway);
  for (let s = 0; s <= sides; s++) {
    const a = (s / sides) * Math.PI * 2 + rnd() * 0.2, rr = r * (0.85 + rnd() * 0.3);
    tp(Math.cos(a) * rr, y0 - rnd() * 0.3, Math.sin(a) * rr, F.pos); tn(Math.cos(a), 0.6, Math.sin(a), F.nor); colv(hex, 0.7 + rnd() * 0.15, F.col); F.sway.push(sway * 0.8);
  }
  for (let s = 0; s < sides; s++) F.idx.push(base, base + 2 + s, base + 1 + s);
  // underside
  const c = F.pos.length / 3; tp(0, y0 + 0.1, 0, F.pos); tn(0, -1, 0, F.nor); colv(hex, 0.45, F.col); F.sway.push(sway * 0.8);
  for (let s = 0; s < sides; s++) F.idx.push(c, base + 1 + s, base + 2 + s);
}

/** Flat leaf/frond as a thin double-sided strip (palms). */
function frond(F: FloraData, x: number, y: number, z: number, ang: number, len: number, hex: number) {
  const base = F.pos.length / 3; const segs = 4;
  const dx = Math.cos(ang), dz = Math.sin(ang);
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, w = Math.sin(t * Math.PI) * 0.55 + 0.05;
    const px = x + dx * len * t, pz = z + dz * len * t, py = y + Math.sin(t * 1.4) * 0.5 - t * t * 1.6;
    tp(px - dz * w, py, pz + dx * w, F.pos); tp(px + dz * w, py, pz - dx * w, F.pos);
    tn(0, 1, 0, F.nor); tn(0, 1, 0, F.nor); colv(hex, 0.8 + t * 0.2, F.col); colv(hex, 0.75 + t * 0.2, F.col); F.sway.push(t, t);
  }
  for (let s = 0; s < segs; s++) { const i = base + s * 2; F.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i, i + 2, i + 1, i + 1, i + 2, i + 3); }
}

function addTree(F: FloraData, t: Tree, h: number) {
  rs = Math.floor(h * 2147483646) + 1;
  frame(t.x, t.y, t.z, t.ux, t.uy, t.uz, h * 6.28);
  const s = t.scale;
  switch (t.type) {
    case TT.OAK: {
      const H = 4.2 * s;
      cyl(F, 0, -0.5, 0, 0, H, 0, 0.32 * s, 0.22 * s, 0x5b4630, 6, 0, 0.2);
      cyl(F, 0, H * 0.6, 0, 1.3 * s, H * 1.05, 0.3 * s, 0.14 * s, 0.08 * s, 0x5b4630, 5, 0.1, 0.4);
      cyl(F, 0, H * 0.65, 0, -1.1 * s, H * 1.1, -0.5 * s, 0.13 * s, 0.07 * s, 0x5b4630, 5, 0.1, 0.4);
      const n = 4 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.28, d = rnd() * 1.6 * s;
        const r = (1.5 + rnd() * 0.9) * s;
        blob(F, Math.cos(a) * d, H + (rnd() * 1.6 - 0.2) * s, Math.sin(a) * d, r, r * 0.8, r, rnd() < 0.5 ? 0x3f6b28 : 0x4a7a2e, 0.2, 1);
      }
      break;
    }
    case TT.BIRCH: {
      const H = 5.5 * s;
      cyl(F, 0, -0.5, 0, 0, H + 1.5 * s, 0, 0.2 * s, 0.13 * s, 0xe6e2d6, 6, 0, 0.3, 1);
      for (let i = 0; i < 4; i++) {
        const a = rnd() * 6.28, d = rnd() * 0.8 * s, r = (1.0 + rnd() * 0.6) * s;
        blob(F, Math.cos(a) * d, H - 0.5 * s + i * 0.8 * s, Math.sin(a) * d, r, r * 1.2, r, rnd() < 0.5 ? 0x6f9a3a : 0x7ea844, 0.22, 1);
      }
      break;
    }
    case TT.SPRUCE: case TT.SNOW_SPRUCE: {
      const H = 7.5 * s;
      cyl(F, 0, -0.5, 0, 0, H * 0.6, 0, 0.3 * s, 0.18 * s, 0x4a3524, 6, 0, 0.1);
      const snow = t.type === TT.SNOW_SPRUCE;
      const tiers = 5;
      for (let i = 0; i < tiers; i++) {
        const f = i / tiers; const y0 = 1.2 * s + f * H * 0.85; const r = (2.3 - f * 1.8) * s;
        const hex = snow && i % 2 === 1 ? 0xe8eef2 : 0x2c4a2e;
        frameSave(); cone(F, y0, y0 + 2.0 * s, r, hex, 8, 0.4 + f);
      }
      break;
    }
    case TT.PALM: {
      const H = 6 * s; const lean = (rnd() - 0.5) * 2.2 * s;
      const segs = 5; let px = 0, py = -0.4;
      for (let i = 0; i < segs; i++) {
        const t2 = (i + 1) / segs; const nx = lean * t2 * t2, ny = H * t2;
        cyl(F, px, py, 0, nx, ny, 0, 0.26 * s * (1 - i * 0.08), 0.24 * s * (1 - i * 0.08), i % 2 ? 0x8a7350 : 0x7a6545, 6, t2 * 0.3 - 0.06, t2 * 0.3);
        px = nx; py = ny;
      }
      for (let i = 0; i < 8; i++) frond(F, px, py, 0, i * 0.785 + rnd() * 0.3, 3.2 * s, rnd() < 0.5 ? 0x3e7a2a : 0x4c8a30);
      blob(F, px, py - 0.2, 0, 0.35, 0.3, 0.35, 0x5a4a2a, 0.2, 0.3);
      break;
    }
    case TT.JUNGLE: {
      const H = 11 * s;
      cyl(F, 0, -0.8, 0, 0, H, 0, 0.6 * s, 0.4 * s, 0x5a4a32, 8, 0, 0.1);
      // buttress roots
      for (let i = 0; i < 4; i++) { const a = i * 1.57 + rnd(); cyl(F, Math.cos(a) * 1.3 * s, -0.6, Math.sin(a) * 1.3 * s, 0, 2.2 * s, 0, 0.14 * s, 0.3 * s, 0x5a4a32, 4, 0, 0); }
      for (let i = 0; i < 7; i++) {
        const a = rnd() * 6.28, d = (0.5 + rnd() * 2.4) * s, r = (2 + rnd() * 1.3) * s;
        blob(F, Math.cos(a) * d, H + (rnd() * 2 - 0.6) * s, Math.sin(a) * d, r, r * 0.6, r, rnd() < 0.5 ? 0x2f6e22 : 0x3a8028, 0.22, 0.8, 0.3);
      }
      break;
    }
    case TT.ACACIA: {
      const H = 4.5 * s;
      cyl(F, 0, -0.5, 0, 0.6 * s, H, 0, 0.25 * s, 0.16 * s, 0x6a5038, 6, 0, 0.2);
      cyl(F, 0.6 * s, H * 0.7, 0, -1.4 * s, H + 0.6 * s, 0.6 * s, 0.13 * s, 0.09 * s, 0x6a5038, 5, 0.1, 0.3);
      blob(F, 0.8 * s, H + 0.5 * s, 0, 3.2 * s, 0.6 * s, 3 * s, 0x6a8a30, 0.3, 0.6, 0.2);
      blob(F, -1.4 * s, H + 0.9 * s, 0.6 * s, 2.2 * s, 0.45 * s, 2.1 * s, 0x5f8028, 0.3, 0.6, 0.2);
      break;
    }
    case TT.WILLOW: {
      const H = 5 * s;
      cyl(F, 0, -0.5, 0, 0, H, 0, 0.4 * s, 0.25 * s, 0x4a4030, 6, 0, 0.2);
      for (let i = 0; i < 5; i++) {
        const a = rnd() * 6.28, d = rnd() * 1.8 * s, r = (1.6 + rnd() * 0.6) * s;
        blob(F, Math.cos(a) * d, H - 0.5 * s, Math.sin(a) * d, r, r * 1.6, r, 0x4a6a2a, 0.5, 1);
      }
      break;
    }
    case TT.CACTUS: {
      const H = 2.8 * s;
      cyl(F, 0, -0.3, 0, 0, H, 0, 0.32 * s, 0.3 * s, 0x3e7a34, 8, 0, 0);
      blob(F, 0, H, 0, 0.3 * s, 0.2 * s, 0.3 * s, 0x3e7a34, 0.05, 0);
      if (rnd() < 0.7) { cyl(F, 0.3 * s, H * 0.45, 0, 0.8 * s, H * 0.5, 0, 0.16 * s, 0.16 * s, 0x3a7230, 6, 0, 0); cyl(F, 0.8 * s, H * 0.5, 0, 0.8 * s, H * 0.85, 0, 0.16 * s, 0.14 * s, 0x3a7230, 6, 0, 0); }
      if (rnd() < 0.6) { cyl(F, -0.3 * s, H * 0.6, 0, -0.75 * s, H * 0.62, 0, 0.15 * s, 0.15 * s, 0x3a7230, 6, 0, 0); cyl(F, -0.75 * s, H * 0.62, 0, -0.75 * s, H * 0.95, 0, 0.15 * s, 0.13 * s, 0x3a7230, 6, 0, 0); }
      break;
    }
    case TT.ROCK: {
      const r = 0.9 * s;
      blob(F, 0, 0.1, 0, r * 1.3, r * 0.8, r, rnd() < 0.5 ? 0x7a7670 : 0x6d6964, 0.5, 0, 0.5);
      if (rnd() < 0.5) blob(F, r, 0, r * 0.5, r * 0.6, r * 0.45, r * 0.55, 0x737069, 0.5, 0, 0.5);
      break;
    }
    case TT.DEAD: {
      for (let i = 0; i < 5; i++) { const a = rnd() * 6.28; cyl(F, 0, -0.1, 0, Math.cos(a) * 0.5 * s, 0.7 * s, Math.sin(a) * 0.5 * s, 0.03, 0.015, 0x7a6040, 3, 0, 0.5); }
      break;
    }
    case TT.BERRY: {
      blob(F, 0, 0.35 * s, 0, 0.75 * s, 0.55 * s, 0.75 * s, 0x35602a, 0.45, 0.4, 0.4);
      for (let i = 0; i < 9; i++) { const a = rnd() * 6.28, e = rnd() * 1.2; blob(F, Math.cos(a) * Math.cos(e) * 0.7 * s, 0.35 * s + Math.sin(e) * 0.5 * s, Math.sin(a) * Math.cos(e) * 0.7 * s, 0.09, 0.09, 0.09, 0xc0203a, 0, 0.4); }
      break;
    }
  }
}
function frameSave() { /* cones are built in the current frame */ }

/** Grass tuft: 3 crossed alpha-textured quads; kind 0 grass, 1 red flowers, 2 yellow, 3 blue. */
function addTuft(F: FloraData, x: number, y: number, z: number, ux: number, uy: number, uz: number, tint: number, kind: number, rot: number) {
  frame(x - ux * 0.05, y - uy * 0.05, z - uz * 0.05, ux, uy, uz, rot);
  const hgt = kind ? 0.55 : 0.5 + (rot % 1) * 0.5, w = 0.55;
  const u0 = kind * 0.25, u1 = u0 + 0.25;
  for (let q = 0; q < 3; q++) {
    const a = q * 1.047, c = Math.cos(a) * w, s = Math.sin(a) * w;
    const base = F.gpos.length / 3;
    tp(-c, 0, -s, F.gpos); tp(c, 0, s, F.gpos); tp(c, hgt, s, F.gpos); tp(-c, hgt, -s, F.gpos);
    F.guv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    const hex = kind ? 0xffffff : tint;
    for (let k = 0; k < 4; k++) colv(hex, k < 2 ? 0.65 : 1, F.gcol);
    F.gsway.push(0, 0, 1, 1);
    F.gidx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
