// Where the cities of a planet are: decided from the world seed (one not far from the start, the rest
// spread around the planet on gentle, dry land). The cities themselves are built in modern.ts.
import * as THREE from 'three';
import { Terrain, Biome } from './terrain';
import { SEA_R } from './config';

export interface City { id: string; name: string; dir: THREE.Vector3; fwd: THREE.Vector3; grid: number; seed: number; }

const NAMES = ['Nova Prisma', 'Puerto Cristal', 'San Aurora', 'Metrópolis Sol', 'Torreluz', 'Valle Neón', 'Nueva Vega',
  'Bahía Azul', 'Altavista', 'Ciudad Cobalto', 'Distrito Brisa', 'Lumina', 'Celesta', 'Puerta Norte'];
const OK_BIOMES = [Biome.PLAINS, Biome.FOREST, Biome.BIRCH, Biome.SAVANNA, Biome.DESERT, Biome.TAIGA, Biome.JUNGLE, Biome.BEACH, Biome.TUNDRA];
export const CITY_COUNT = 8;
/** Layout sizes (metres): distance between streets, half road width, sidewalk, sloped edge around the city. */
export const BLOCK = 36, RH = 5, SW = 3, MARGIN = 14;
export const cityHalf = (c: City) => (c.grid / 2) * BLOCK;          // half span between the outer streets
export const cityCore = (c: City) => cityHalf(c) + RH + SW;          // half size of the flat city floor
export const cityEdge = (c: City) => cityCore(c) + MARGIN;           // including the slope down to the land
export const cityRadius = (c: City) => cityEdge(c) * 1.42;

function rand(seed: number) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
export { rand as cityRand };
function offsetDir(dir: THREE.Vector3, right: THREE.Vector3, fwd: THREE.Vector3, x: number, z: number) {
  return dir.clone().addScaledVector(right, x / SEA_R).addScaledVector(fwd, z / SEA_R).normalize();
}
/** Tangent directions at a point of the sphere (right = up x fwd, like a building site). */
export function tangents(dir: THREE.Vector3, hint?: THREE.Vector3) {
  const h = hint ?? new THREE.Vector3(0, 1, 0);
  const fwd = h.clone().addScaledVector(dir, -h.dot(dir));
  if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0).addScaledVector(dir, -dir.x);
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(dir, fwd).normalize();
  return { fwd, right };
}
/** Is the land around a direction dry and in a friendly biome? Returns the height spread, or -1. */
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

/** Picks the city spots of a world: the first next to the start, the others spread over the planet. */
export function planCities(T: Terrain, seed: number, spawn: THREE.Vector3): City[] {
  const r = rand(seed * 7 + 13), out: City[] = [];
  const sd = spawn.clone().normalize();
  const far = (d: THREE.Vector3) => out.every(c => c.dir.angleTo(d) * SEA_R > 430);
  const make = (d: THREE.Vector3, n: number, grid: number): City => ({
    id: 'mcity' + n, name: NAMES[(seed + n * 5) % NAMES.length], dir: d,
    fwd: tangents(d, new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5)).fwd, grid, seed: Math.floor(r() * 1e9),
  });
  {
    const { fwd, right } = tangents(sd);
    let best: THREE.Vector3 | null = null, bs = 16;
    for (let n = 0; n < 400; n++) {
      const ang = r() * Math.PI * 2, dist = 105 + r() * 230;
      const d = offsetDir(sd, right, fwd, Math.cos(ang) * dist, Math.sin(ang) * dist);
      const sp0 = cityGround(T, d, 62);
      const sp = sp0 < 0 ? -1 : sp0 + dist * 0.012;
      if (sp >= 0 && sp < bs) { bs = sp; best = d; }
    }
    if (best) out.push(make(best, 0, 3));
  }
  for (const lim of [7, 12, 18]) for (let n = 0; n < 3000 && out.length < CITY_COUNT; n++) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    const d = new THREE.Vector3(q * Math.cos(a), u * 0.85, q * Math.sin(a)).normalize();
    if (!far(d)) continue;
    const grid = r() < 0.45 ? 4 : 3;
    const sp = cityGround(T, d, grid === 4 ? 80 : 62);
    if (sp >= 0 && sp < lim) out.push(make(d, out.length, grid));
  }
  return out;
}

/** Spots where trees must not grow (cities). */
export function cityAreas(cities: City[]) {
  return cities.map(c => { const p = c.dir.clone().multiplyScalar(SEA_R); return { x: p.x, y: p.y, z: p.z, r: cityRadius(c) }; });
}
