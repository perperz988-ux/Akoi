// Procedural planet: elevation, biomes, caves, ores and surface colours. Everything is a function of
// position so any chunk (or the far LOD) can be generated independently and identically.
import { Simplex, hash3 } from './noise';
import { SEA_R, CORE_R } from './config';

export const enum Biome {
  OCEAN, DEEP_OCEAN, FROZEN_OCEAN, BEACH, PLAINS, FOREST, BIRCH, TAIGA, TUNDRA, DESERT, SAVANNA, JUNGLE, SWAMP,
  MOUNTAIN, SNOW_PEAK, COUNT,
}

export const BIOME_NAMES = ['Océano', 'Océano profundo', 'Océano helado', 'Playa', 'Pradera', 'Bosque', 'Bosque de abedules',
  'Taiga', 'Tundra', 'Desierto', 'Sabana', 'Selva', 'Pantano', 'Montañas', 'Picos nevados'];

// Natural/placed materials (stored per voxel; 0 = natural, decided by terrain).
export const enum M {
  NATURAL = 0, DIRT, STONE, SAND, SNOW, WOOD, BRICK, PLANKS, GRASS, ICE, COAL, IRON, GOLD, DIAMOND, CLAY, GLASSY, LAMP,
  BASALT, COUNT,
}

export interface MatDef { name: string; color: number; hard: number; tool: 'pick' | 'shovel' | 'axe'; tier: number; glow?: boolean }
export const MATS: MatDef[] = [];
MATS[M.NATURAL] = { name: 'Natural', color: 0x888888, hard: 1, tool: 'shovel', tier: 0 };
MATS[M.DIRT] = { name: 'Tierra', color: 0x6e5134, hard: 0.6, tool: 'shovel', tier: 0 };
MATS[M.STONE] = { name: 'Roca', color: 0x7b7772, hard: 3.5, tool: 'pick', tier: 0 };
MATS[M.SAND] = { name: 'Arena', color: 0xd8c690, hard: 0.5, tool: 'shovel', tier: 0 };
MATS[M.SNOW] = { name: 'Nieve', color: 0xeef3f8, hard: 0.4, tool: 'shovel', tier: 0 };
MATS[M.WOOD] = { name: 'Madera', color: 0x6b4d2e, hard: 2, tool: 'axe', tier: 0 };
MATS[M.BRICK] = { name: 'Ladrillo', color: 0x9a4a36, hard: 3, tool: 'pick', tier: 0 };
MATS[M.PLANKS] = { name: 'Tablones', color: 0xb08a55, hard: 1.5, tool: 'axe', tier: 0 };
MATS[M.GRASS] = { name: 'Césped', color: 0x5c8f36, hard: 0.6, tool: 'shovel', tier: 0 };
MATS[M.ICE] = { name: 'Hielo', color: 0xa9cdeb, hard: 0.8, tool: 'pick', tier: 0 };
MATS[M.COAL] = { name: 'Carbón', color: 0x2a2a2c, hard: 4, tool: 'pick', tier: 0 };
MATS[M.IRON] = { name: 'Hierro', color: 0xb08a70, hard: 5, tool: 'pick', tier: 1 };
MATS[M.GOLD] = { name: 'Oro', color: 0xe2b93c, hard: 5, tool: 'pick', tier: 2 };
MATS[M.DIAMOND] = { name: 'Diamante', color: 0x5ee6e0, hard: 7, tool: 'pick', tier: 2 };
MATS[M.CLAY] = { name: 'Arcilla', color: 0x9ca3ad, hard: 0.7, tool: 'shovel', tier: 0 };
MATS[M.GLASSY] = { name: 'Cristal', color: 0xbfe6f2, hard: 0.8, tool: 'pick', tier: 0 };
MATS[M.LAMP] = { name: 'Piedra luminosa', color: 0xffe39a, hard: 1, tool: 'pick', tier: 0, glow: true };
MATS[M.BASALT] = { name: 'Basalto', color: 0x3c3b40, hard: Infinity, tool: 'pick', tier: 9 };

export interface Surface { h: number; biome: Biome; temp: number; humid: number; }

export class Terrain {
  readonly seed: number;
  private n1: Simplex; private n2: Simplex; private n3: Simplex; private n4: Simplex; private n5: Simplex;
  constructor(seed: number) {
    this.seed = seed;
    this.n1 = new Simplex(seed);
    this.n2 = new Simplex(seed + 101);
    this.n3 = new Simplex(seed + 202);
    this.n4 = new Simplex(seed + 303);
    this.n5 = new Simplex(seed + 404);
  }

  /** Elevation above sea level (m) for a unit direction. */
  height(x: number, y: number, z: number): number {
    const n1 = this.n1, n2 = this.n2;
    const c = n1.fbm(x * 1.25 + 7.1, y * 1.25, z * 1.25, 5) + 0.06;
    const land = smooth(-0.02, 0.18, c);
    let h: number;
    if (c < 0) h = Math.max(-1, c * 3.2) * 70;           // ocean floor, deeper away from coast
    else h = c * 40 * (0.35 + 0.65 * land);             // gentle coastal plains rising inland
    // rolling hills
    h += n2.fbm(x * 7, y * 7, z * 7, 4) * 9 * land;
    // mountain ranges (masked)
    const mm = smooth(0.05, 0.45, n2.fbm(x * 2.1 + 3.3, y * 2.1, z * 2.1, 3));
    if (mm > 0 && land > 0) {
      const r = n1.ridged(x * 5.5, y * 5.5, z * 5.5, 5);
      h += r * r * 135 * mm * land;
    }
    // small-scale detail
    h += n1.noise(x * 55, y * 55, z * 55) * 1.1;
    return h;
  }

  climate(x: number, y: number, z: number, h: number): [number, number] {
    const temp = 1.05 - Math.abs(y) * 1.35 + this.n3.fbm(x * 2.4, y * 2.4, z * 2.4, 3) * 0.38 - Math.max(0, h) / 170;
    const humid = this.n4.fbm(x * 2.1 + 5, y * 2.1, z * 2.1, 3) * 0.75 + 0.5;
    return [temp, humid];
  }

  biomeOf(h: number, temp: number, humid: number): Biome {
    if (h < -2) return temp < 0.12 ? Biome.FROZEN_OCEAN : h < -38 ? Biome.DEEP_OCEAN : Biome.OCEAN;
    if (h < 2.2) return temp < 0.15 ? Biome.TUNDRA : Biome.BEACH;
    if (h > 92) return Biome.SNOW_PEAK;
    if (h > 58) return temp < 0.25 ? Biome.SNOW_PEAK : Biome.MOUNTAIN;
    if (temp < 0.18) return Biome.TUNDRA;
    if (temp < 0.38) return Biome.TAIGA;
    if (temp > 0.78) {
      if (humid < 0.38) return Biome.DESERT;
      if (humid < 0.62) return Biome.SAVANNA;
      return Biome.JUNGLE;
    }
    if (humid > 0.72 && h < 9) return Biome.SWAMP;
    if (humid < 0.42) return Biome.PLAINS;
    return humid > 0.6 ? Biome.FOREST : Biome.BIRCH;
  }

  surface(x: number, y: number, z: number): Surface {
    const h = this.height(x, y, z);
    const [temp, humid] = this.climate(x, y, z, h);
    return { h, biome: this.biomeOf(h, temp, humid), temp, humid };
  }

  /** Cave carving term: positive = rock, negative = cave air. Evaluated in world metres. */
  cave(px: number, py: number, pz: number): number {
    const s = 0.035;
    const a = this.n4.noise(px * s, py * s, pz * s);
    const b = this.n5.noise(px * s + 31.7, py * s, pz * s);
    const w = Math.abs(a) + Math.abs(b); // spaghetti tunnels where both are near 0
    const big = this.n5.noise(px * 0.012, py * 0.012 + 9, pz * 0.012); // rare caverns
    return Math.min((w - 0.09) * 45, (0.62 - big) * 30);
  }

  /** Material of natural ground at a world point (for mining drops and colouring caves). */
  naturalMat(px: number, py: number, pz: number, depth: number, biome: Biome): M {
    const r = Math.hypot(px, py, pz);
    if (r < CORE_R + 2) return M.BASALT;
    if (depth > 3.2) {
      const xi = Math.floor(px / 2), yi = Math.floor(py / 2), zi = Math.floor(pz / 2);
      const o = hash3(xi, yi, zi, this.seed);
      const v = this.n3.noise(px * 0.11, py * 0.11, pz * 0.11);
      if (v > 0.55) {
        if (depth > 45 && o < 0.18) return M.DIAMOND;
        if (depth > 28 && o < 0.3) return M.GOLD;
        if (depth > 8 && o < 0.55) return M.IRON;
        return M.COAL;
      }
      if (biome === Biome.SWAMP && depth < 7) return M.CLAY;
      return M.STONE;
    }
    switch (biome) {
      case Biome.DESERT: case Biome.BEACH: case Biome.OCEAN: case Biome.DEEP_OCEAN: return M.SAND;
      case Biome.TUNDRA: case Biome.SNOW_PEAK: case Biome.FROZEN_OCEAN: return depth < 1 ? M.SNOW : M.DIRT;
      case Biome.MOUNTAIN: return M.STONE;
      default: return depth < 0.9 ? M.GRASS : M.DIRT;
    }
  }

  /** Signed density: >0 solid. Uses an exact radial distance to the surface, so it is ~SDF on gentle terrain. */
  densityAt(px: number, py: number, pz: number, h: number): number {
    const r = Math.hypot(px, py, pz);
    let d = SEA_R + h - r;
    if (r < CORE_R) return 8;
    if (d > -2) {
      // caves: only where there is some rock above, fade near surface so entrances are rare but exist
      const cv = this.cave(px, py, pz);
      const fade = d < 6 ? (6 - d) * 1.4 : 0;
      const depthFromCore = r - CORE_R;
      d = Math.min(d, cv + fade + (depthFromCore < 8 ? (8 - depthFromCore) * 3 : 0));
    }
    return d;
  }

  /** Grass/foliage colour per biome. */
  grassColor(b: Biome, out: number[]): number[] {
    return hexTo(GRASS_COL[b] ?? 0x5c8f36, out);
  }
}

const GRASS_COL: Record<number, number> = {
  [Biome.PLAINS]: 0x6f9e3e, [Biome.FOREST]: 0x4d7d2c, [Biome.BIRCH]: 0x6a9440, [Biome.TAIGA]: 0x4c6b3a,
  [Biome.TUNDRA]: 0xe9eef4, [Biome.DESERT]: 0xd8c290, [Biome.SAVANNA]: 0xa39a4c, [Biome.JUNGLE]: 0x3b8a24,
  [Biome.SWAMP]: 0x4a5c2b, [Biome.MOUNTAIN]: 0x7d7a74, [Biome.SNOW_PEAK]: 0xf1f5fa, [Biome.BEACH]: 0xe0d1a0,
  [Biome.OCEAN]: 0xc9b98a, [Biome.DEEP_OCEAN]: 0x6b6a66, [Biome.FROZEN_OCEAN]: 0xc9b98a,
};

export function hexTo(hex: number, out: number[]): number[] {
  out[0] = ((hex >> 16) & 255) / 255; out[1] = ((hex >> 8) & 255) / 255; out[2] = (hex & 255) / 255;
  return out;
}

export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const tmpA = [0, 0, 0], tmpB = [0, 0, 0];
/**
 * Realistic surface colour: biome ground, rock on steep slopes, snow caps, wet sand at the shore,
 * strata in deep rock, ore flecks. `slope` = dot(normal, up).
 */
export function groundColor(t: Terrain, s: Surface, mat: M, px: number, py: number, pz: number, slope: number, depth: number, out: number[]): number[] {
  if (mat !== M.NATURAL) {
    hexTo(MATS[mat].color, out);
    const v = 0.92 + hash3(Math.floor(px * 2), Math.floor(py * 2), Math.floor(pz * 2), 7) * 0.16;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  }
  const nm = t.naturalMat(px, py, pz, depth, s.biome);
  if (depth > 3.2 || nm === M.BASALT) {
    hexTo(MATS[nm].color, out);
    if (nm === M.STONE) { // strata bands
      const r = Math.hypot(px, py, pz);
      const band = 0.9 + 0.1 * Math.sin(r * 0.9 + Math.sin(px * 0.05) * 2);
      out[0] *= band; out[1] *= band * 0.99; out[2] *= band * 0.97;
    }
    return out;
  }
  t.grassColor(s.biome, out);
  // shore: wet sand band
  if (s.h < 1.6 && s.h > -3 && s.biome !== Biome.TUNDRA) { hexTo(0xcdbb88, out); if (s.h < 0.3) { out[0] *= 0.8; out[1] *= 0.8; out[2] *= 0.8; } }
  // under the sea: sand → mud → dark rock
  if (s.h < -3) { hexTo(s.h < -30 ? 0x5f5c55 : 0xb9a87c, out); }
  // dirt where slightly exposed
  // dug holes (soil below the natural surface): the shader paints the earth, here just no rock tint
  const dug = nm === M.DIRT || nm === M.GRASS ? smooth(0.1, 0.3, depth) : 0;
  // steep → rock
  const rock = (1 - smooth(0.55, 0.78, slope)) * (1 - dug);
  if (rock > 0) {
    hexTo(s.biome === Biome.DESERT || s.biome === Biome.SAVANNA ? 0xa8805a : 0x77736d, tmpA);
    mix(out, tmpA, rock);
  }
  // snow caps: high + flat-ish, or cold
  const snowLine = 95 - Math.max(0, s.temp) * 25;
  const snow = Math.max(smooth(snowLine - 6, snowLine + 6, s.h) * smooth(0.5, 0.7, slope), s.temp < 0.15 && s.h > 0 ? smooth(0.45, 0.65, slope) : 0);
  if (snow > 0) { hexTo(0xf2f6fb, tmpB); mix(out, tmpB, snow); }
  // subtle large-scale variation so plains aren't flat colour
  const v = 0.9 + 0.2 * hash3(Math.floor(px / 3), Math.floor(py / 3), Math.floor(pz / 3), t.seed);
  out[0] *= v; out[1] *= v; out[2] *= v;
  return out;
}

function mix(a: number[], b: number[], t: number) {
  a[0] += (b[0] - a[0]) * t; a[1] += (b[1] - a[1]) * t; a[2] += (b[2] - a[2]) * t;
}
