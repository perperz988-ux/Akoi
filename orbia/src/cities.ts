// Cities: blocks of wooden buildings (houses with gable roofs, shops, towers of several floors with
// stairs inside), every one with a real door you can open. They are made of the same panels the player
// builds with, so they can be explored, entered and taken apart.
// Where the cities go is decided from the world seed (one near the start, the rest around the planet);
// each one is only built when somebody first comes close, and every player builds it the same way.
import * as THREE from 'three';
import { Blocks, BK, Site } from './blocks';
import { Terrain, Biome } from './terrain';
import { SEA_R } from './config';

export interface City { id: string; name: string; dir: THREE.Vector3; fwd: THREE.Vector3; grid: number; seed: number; }

const NAMES = ['Villa Roble', 'Puerto Ámbar', 'San Abedul', 'Ciudad Pino', 'Monteclaro', 'Valle Dorado', 'Nueva Aurora',
  'Riosol', 'Altamira', 'Bosquerreal', 'Piedrablanca', 'Lunaria', 'Cedral', 'Brisamar'];
const OK_BIOMES = [Biome.PLAINS, Biome.FOREST, Biome.BIRCH, Biome.SAVANNA, Biome.DESERT, Biome.TAIGA, Biome.JUNGLE, Biome.BEACH, Biome.TUNDRA];
const LOT = 13; // metres between building centres (building + street)
export const CITY_COUNT = 8;

function rand(seed: number) { let s = (seed % 2147483646) + 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
/** A point on the surface at a tangent offset (metres) from a direction. */
function offsetDir(dir: THREE.Vector3, right: THREE.Vector3, fwd: THREE.Vector3, x: number, z: number) {
  return dir.clone().addScaledVector(right, x / SEA_R).addScaledVector(fwd, z / SEA_R).normalize();
}
function tangents(dir: THREE.Vector3, hint?: THREE.Vector3) {
  const fwd = (hint ?? new THREE.Vector3(0, 1, 0)).clone().addScaledVector(dir, -(hint ?? new THREE.Vector3(0, 1, 0)).dot(dir));
  if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0).addScaledVector(dir, -dir.x);
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(dir, fwd).normalize(); // same handedness as a building site (r = u x f)
  return { fwd, right };
}
/** Is the land around a direction dry, gentle and in a friendly biome? Returns the height spread or -1. */
function cityGround(T: Terrain, dir: THREE.Vector3, radius: number): number {
  const { fwd, right } = tangents(dir);
  let lo = Infinity, hi = -Infinity;
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const d = offsetDir(dir, right, fwd, a * radius / 3, b * radius / 3);
    const sf = T.surface(d.x, d.y, d.z);
    if (sf.h < 1.2 || !OK_BIOMES.includes(sf.biome)) return -1;
    lo = Math.min(lo, sf.h); hi = Math.max(hi, sf.h);
  }
  return hi - lo;
}
export const cityRadius = (c: City) => (c.grid * LOT) / 2 + 6;

/** Picks the city spots of a world: the first not far from the start, the others spread over the planet. */
export function planCities(T: Terrain, seed: number, spawn: THREE.Vector3): City[] {
  const r = rand(seed * 7 + 13), out: City[] = [];
  const sd = spawn.clone().normalize();
  const far = (d: THREE.Vector3) => out.every(c => c.dir.angleTo(d) * SEA_R > 420);
  const make = (d: THREE.Vector3, n: number): City => {
    const grid = n === 0 ? 3 : 3 + Math.floor(r() * 2);
    return { id: 'city' + n, name: NAMES[(seed + n * 5) % NAMES.length], dir: d, fwd: tangents(d, new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5)).fwd, grid, seed: Math.floor(r() * 1e9) };
  };
  // near the start: 75..260 m away, flattest spot found
  {
    const { fwd, right } = tangents(sd);
    let best: THREE.Vector3 | null = null, bs = 9;
    for (let n = 0; n < 400; n++) {
      const ang = r() * Math.PI * 2, dist = 70 + r() * 260;
      const d = offsetDir(sd, right, fwd, Math.cos(ang) * dist, Math.sin(ang) * dist);
      const sp0 = cityGround(T, d, 25);
      const sp = sp0 < 0 ? -1 : sp0 + dist * 0.006;
      if (sp >= 0 && sp < bs) { bs = sp; best = d; }
    }
    if (best) out.push(make(best, 0));
  }
  // the flattest places first, then rougher ones if there are not enough
  for (const lim of [6, 10, 14]) for (let n = 0; n < 3000 && out.length < CITY_COUNT; n++) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    const d = new THREE.Vector3(q * Math.cos(a), u * 0.85, q * Math.sin(a)).normalize();
    if (!far(d)) continue;
    const sp = cityGround(T, d, 28);
    if (sp >= 0 && sp < lim) out.push(make(d, out.length));
  }
  return out;
}

/** Spots where trees must not grow (cities). */
export function cityAreas(cities: City[]) {
  return cities.map(c => { const p = c.dir.clone().multiplyScalar(SEA_R); return { x: p.x, y: p.y, z: p.z, r: cityRadius(c) }; });
}

type Kind = 'house' | 'shop' | 'tower';

/** Builds a whole city out of panels. Returns spots for street lamps. */
export function buildCity(B: Blocks, T: Terrain, c: City): THREE.Vector3[] {
  const r = rand(c.seed);
  const { right } = tangents(c.dir, c.fwd);
  const fwd = c.fwd;
  const lamps: THREE.Vector3[] = [];
  const g = c.grid, half = (g - 1) / 2;
  const groundAt = (w: THREE.Vector3) => { const d = w.clone().normalize(); return SEA_R + T.surface(d.x, d.y, d.z).h; };
  for (let a = 0; a < g; a++) for (let b = 0; b < g; b++) {
    const x = (a - half) * LOT, z = (b - half) * LOT;
    // middle lot of an odd grid: a little square with lamps
    if (g % 2 === 1 && a === Math.floor(g / 2) && b === Math.floor(g / 2)) {
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { const d = offsetDir(c.dir, right, fwd, x + dx, z + dz); lamps.push(d.multiplyScalar(groundAt(d) + 0.05)); }
      continue;
    }
    const centre = Math.abs(a - half) + Math.abs(b - half);
    const roll = r();
    const kind: Kind = centre <= 1 && roll < 0.55 ? 'tower' : roll < 0.3 ? 'shop' : 'house';
    // doors face the street between rows (the front wall is on the building's -f side)
    const out = b < half ? 1 : b > half ? -1 : (r() < 0.5 ? 1 : -1);
    const d = offsetDir(c.dir, right, fwd, x, z);
    const siteF = fwd.clone().multiplyScalar(-out);
    building(B, T, `${c.id}-${a}-${b}`, d, siteF, kind, r);
    // a lamp at the street corner
    if (a < g - 1 && b < g - 1) { const ld = offsetDir(c.dir, right, fwd, x + LOT / 2, z + LOT / 2); lamps.push(ld.multiplyScalar(groundAt(ld) + 0.05)); }
  }
  return lamps;
}

function building(B: Blocks, T: Terrain, id: string, dir: THREE.Vector3, facing: THREE.Vector3, kind: Kind, r: () => number) {
  const w = kind === 'tower' ? 5 + Math.floor(r() * 2) : kind === 'shop' ? 6 : 4 + Math.floor(r() * 2);
  const dd = kind === 'tower' ? 5 + Math.floor(r() * 2) : kind === 'shop' ? 4 : 4 + Math.floor(r() * 2);
  const floors = kind === 'tower' ? 2 + Math.floor(r() * 3) : 1;
  const i0 = -Math.floor(w / 2), k0 = -Math.floor(dd / 2), i1 = i0 + w, k1 = k0 + dd;
  // floor level: the highest ground under the building (so no ground pokes through the floor)
  const tmp = B.makeSite(dir.clone().multiplyScalar(SEA_R), facing);
  const groundAt = (i: number, k: number) => {
    const p = B.toWorld(tmp, i, 0, k, 0, 0, 0, new THREE.Vector3()).normalize();
    return SEA_R + T.surface(p.x, p.y, p.z).h;
  };
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) { const h = groundAt(i, k); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  if (hi - lo > 7) return; // too steep: leave the lot empty
  const s = B.newSite(dir.clone().multiplyScalar(hi + 0.05), facing, id);
  const depthAt = (i: number, k: number) => {
    const p = B.toWorld(s, i, 0, k, 0, 0, 0, new THREE.Vector3());
    return Math.min(7, Math.max(0, Math.ceil(p.length() - groundAt(i, k) - 0.05)));
  };
  const H = 3; // panels per floor (doors are two tall, windows at eye level)
  // ground floor and the floors above (with a hole over the stairs)
  const stairK = k1 - 1;
  for (let f = 0; f <= floors; f++) {
    if (f === floors && kind === 'house') break; // houses get a pitched roof instead
    for (let i = i0; i < i1; i++) for (let k = k0; k < k1; k++) {
      if (f > 0 && f < floors && k === stairK && (i === i0 + 1 || i === i0 + 2)) continue;
      B.add(s, i, f * H, k, BK.PLANKS, 2);
    }
  }
  // stairs: three sloped panels along the back wall, one flight per floor
  for (let f = 0; f < floors - 1; f++) for (let n = 0; n < 3; n++) B.add(s, i0 + n, f * H + n, stairK, BK.PLANKS, 7);
  // walls
  const doorI = i0 + Math.floor(w / 2);
  const wall = (i: number, k: number, a: number, front: boolean) => {
    // foundation down to the ground
    const dep = depthAt(i, k);
    for (let j = -1; j >= -dep; j--) B.add(s, i, j, k, BK.PLANKS, a);
    for (let f = 0; f < floors; f++) for (let n = 0; n < H; n++) {
      const j = f * H + n;
      if (front && f === 0 && i === doorI) {
        if (n === 0) { B.add(s, i, j, k, BK.DOOR, a, 1); B.add(s, i, j + 1, k, BK.DOOR_TOP, a, 1); }
        if (n === 2) B.add(s, i, j, k, BK.PLANKS, a);
        continue;
      }
      const along = a === 0 ? i - i0 : k - k0, len = a === 0 ? w : dd;
      const edge = along === 0 || along === len - 1;
      const win = n === 1 && !edge && (kind === 'shop' && front && f === 0 ? true : along % 2 === 1);
      B.add(s, i, j, k, win ? BK.WINDOW : BK.PLANKS, a);
    }
  };
  for (let i = i0; i < i1; i++) { wall(i, k0, 0, true); wall(i, k1, 0, false); }
  for (let k = k0; k < k1; k++) { wall(i0, k, 1, false); wall(i1, k, 1, false); }
  // steps up to the door when the floor sits above the street
  const step = depthAt(doorI, k0);
  if (step > 0) for (let n = 0; n < Math.min(step, 7); n++) B.add(s, doorI, -1 - n, k0 - 1 - n, BK.PLANKS, 5);
  // roof
  const roofJ = floors * H;
  if (kind === 'house') {
    const m = Math.floor(dd / 2);
    for (let n = 0; n < m; n++) for (let i = i0; i < i1; i++) {
      B.add(s, i, roofJ + n, k0 + n, BK.PLANKS, 5);
      B.add(s, i, roofJ + n, k1 - 1 - n, BK.PLANKS, 6);
    }
    if (dd % 2 === 1) for (let i = i0; i < i1; i++) B.add(s, i, roofJ + m, k0 + m, BK.PLANKS, 2);
    // gable ends: stepped boards under the slopes
    for (let n = 0; n < m; n++) for (let k = k0 + n + 1; k <= k1 - 2 - n; k++) { B.add(s, i0, roofJ + n, k, BK.PLANKS, 1); B.add(s, i1, roofJ + n, k, BK.PLANKS, 1); }
  } else {
    // flat roof with a low rim
    for (let i = i0; i < i1; i++) { B.add(s, i, roofJ, k0, BK.PLANKS, 0); B.add(s, i, roofJ, k1, BK.PLANKS, 0); }
    for (let k = k0; k < k1; k++) { B.add(s, i0, roofJ, k, BK.PLANKS, 1); B.add(s, i1, roofJ, k, BK.PLANKS, 1); }
  }
}

export type { Site };
