// Items: sculptable materials (ids 1..17 = terrain materials), resources, tools and food. Recipes.
import { M, MATS } from './terrain';

export type ToolType = 'pick' | 'axe' | 'shovel' | 'sword';
export interface ItemDef {
  id: number; name: string; stack: number;
  mat?: M;                                  // placeable material
  tool?: { type: ToolType; tier: number; speed: number; dmg: number; dur: number };
  food?: number;
  color: number;                            // icon colour
  icon: string;                             // icon shape key
  block?: number;                           // wooden building block kind (blocks.ts)
}

export const ITEMS = new Map<number, ItemDef>();
const PLACEABLE = [M.DIRT, M.STONE, M.SAND, M.SNOW, M.WOOD, M.BRICK, M.PLANKS, M.GRASS, M.ICE, M.CLAY, M.GLASSY, M.LAMP];
for (const m of PLACEABLE) ITEMS.set(m, { id: m, name: MATS[m].name, stack: 99, mat: m, color: MATS[m].color, icon: 'ball' });

export const I = {
  STICK: 100, COAL: 101, IRON: 102, GOLD: 103, DIAMOND: 104, RAW_IRON: 105, RAW_GOLD: 106, FLINT: 107, WHEAT: 108, FIBER: 109,
  WPICK: 110, SPICK: 111, IPICK: 112, DPICK: 113,
  WAXE: 114, SAXE: 115, IAXE: 116, DAXE: 117,
  WSHOVEL: 118, SSHOVEL: 119, ISHOVEL: 120, DSHOVEL: 121,
  WSWORD: 122, SSWORD: 123, ISWORD: 124, DSWORD: 125,
  APPLE: 130, MEAT: 131, COOKED: 132, BERRIES: 133, BREAD: 134, TORCH: 135, PHONE: 140, ROCKET: 141, PLANK_BLOCK: 150, WINDOW_BLOCK: 151, DOOR_BLOCK: 152, DOOR_LEAF: 153, CAR: 154, STAIRS: 155, BED: 156, HOUSE: 157, WOOL: 158, HONEY: 159,
} as const;

const add = (d: ItemDef) => ITEMS.set(d.id, d);
add({ id: I.STICK, name: 'Palo', stack: 99, color: 0x8a6a42, icon: 'stick' });
add({ id: I.COAL, name: 'Carbón', stack: 99, color: 0x2a2a2c, icon: 'lump' });
add({ id: I.IRON, name: 'Lingote de hierro', stack: 99, color: 0xd8d8d8, icon: 'ingot' });
add({ id: I.GOLD, name: 'Lingote de oro', stack: 99, color: 0xf2c84a, icon: 'ingot' });
add({ id: I.DIAMOND, name: 'Diamante', stack: 99, color: 0x5ee6e0, icon: 'gem' });
add({ id: I.RAW_IRON, name: 'Hierro en bruto', stack: 99, color: 0xb08a70, icon: 'lump' });
add({ id: I.RAW_GOLD, name: 'Oro en bruto', stack: 99, color: 0xe2b93c, icon: 'lump' });
add({ id: I.FLINT, name: 'Pedernal', stack: 99, color: 0x4a4a52, icon: 'gem' });
add({ id: I.WHEAT, name: 'Trigo', stack: 99, color: 0xd8b85a, icon: 'stick' });
add({ id: I.FIBER, name: 'Fibra vegetal', stack: 99, color: 0x7fae46, icon: 'stick' });
add({ id: I.TORCH, name: 'Antorcha', stack: 99, color: 0xffb030, icon: 'torch' });
add({ id: I.PHONE, name: 'Teléfono', stack: 1, color: 0x1b1f2a, icon: 'phone' });
add({ id: I.ROCKET, name: 'Cohete (a la Luna)', stack: 1, color: 0xe53935, icon: 'rocket' });
add({ id: I.PLANK_BLOCK, name: 'Pared de tablas', stack: 99, color: 0xb88a58, icon: 'planks', block: 1 });
add({ id: I.WINDOW_BLOCK, name: 'Pared con ventana', stack: 99, color: 0xb88a58, icon: 'window', block: 2 });
add({ id: I.DOOR_BLOCK, name: 'Marco de puerta', stack: 99, color: 0xb88a58, icon: 'doorframe', block: 3 });
add({ id: I.DOOR_LEAF, name: 'Puerta', stack: 99, color: 0x9a6a3c, icon: 'door', block: 5 });
add({ id: I.CAR, name: 'Carro', stack: 1, color: 0xd32f2f, icon: 'car' });
add({ id: I.STAIRS, name: 'Escalera', stack: 99, color: 0xb88a58, icon: 'stairs', block: 6 });
add({ id: I.BED, name: 'Cama', stack: 16, color: 0xb8323a, icon: 'bed', block: 7 });
add({ id: I.HOUSE, name: 'Casa (lista para poner)', stack: 16, color: 0xd79c5e, icon: 'house' });
add({ id: I.WOOL, name: 'Lana', stack: 99, color: 0xf4f1ea, icon: 'wool' });
add({ id: I.HONEY, name: 'Miel', food: 6, stack: 99, color: 0xf2a51a, icon: 'honey' });
const TN = ['madera', 'piedra', 'hierro', 'diamante'];
const TC = [0xa8834f, 0x8a8680, 0xe0e0e0, 0x5ee6e0];
const SP = [2, 4, 6.5, 9], DUR = [60, 132, 251, 1562];
const tools: [ToolType, string, number[]][] = [
  ['pick', 'Pico', [I.WPICK, I.SPICK, I.IPICK, I.DPICK]],
  ['axe', 'Hacha', [I.WAXE, I.SAXE, I.IAXE, I.DAXE]],
  ['shovel', 'Pala', [I.WSHOVEL, I.SSHOVEL, I.ISHOVEL, I.DSHOVEL]],
  ['sword', 'Espada', [I.WSWORD, I.SSWORD, I.ISWORD, I.DSWORD]],
];
for (const [type, nm, ids] of tools) ids.forEach((id, t) => add({
  id, name: `${nm} de ${TN[t]}`, stack: 1, color: TC[t], icon: type,
  tool: { type, tier: t, speed: SP[t], dmg: type === 'sword' ? 4 + t * 1.5 : type === 'axe' ? 3 + t : 2 + t * 0.5, dur: DUR[t] },
}));
add({ id: I.APPLE, name: 'Manzana', food: 4, stack: 99, color: 0xd0302a, icon: 'fruit' });
add({ id: I.MEAT, name: 'Carne cruda', food: 3, stack: 99, color: 0xd07070, icon: 'meat' });
add({ id: I.COOKED, name: 'Carne asada', food: 8, stack: 99, color: 0x8a4a2a, icon: 'meat' });
add({ id: I.BERRIES, name: 'Bayas', food: 2, stack: 99, color: 0xc0203a, icon: 'fruit' });
add({ id: I.BREAD, name: 'Pan', food: 6, stack: 99, color: 0xc89a50, icon: 'bread' });

export function item(id: number): ItemDef | undefined { return ITEMS.get(id); }

/** What mining a material yields. */
export function mineDrop(m: M): number {
  switch (m) {
    case M.GRASS: return M.DIRT;
    case M.COAL: return I.COAL;
    case M.IRON: return I.RAW_IRON;
    case M.GOLD: return I.RAW_GOLD;
    case M.DIAMOND: return I.DIAMOND;
    case M.BASALT: return -1;
    default: return m;
  }
}

/** Seconds per dig stroke for material `m` holding `held` (survival). Returns Infinity if impossible. */
export function digTime(m: M, held: number): number {
  const d = MATS[m];
  if (!isFinite(d.hard)) return Infinity;
  const t = item(held)?.tool;
  let mult = 1;
  if (t && t.type === d.tool) mult = t.speed;
  if (d.tool === 'pick') {
    if (!t || t.type !== 'pick') return d.hard * 1.6;           // by hand: slow
    if (t.tier < d.tier) return d.hard * 1.2;
  }
  return Math.max(0.08, (d.hard * 0.45) / mult);
}

/** Can this tool collect the drop of material m? */
export function canHarvest(m: M, held: number): boolean {
  const d = MATS[m];
  if (d.tool !== 'pick') return true;
  const t = item(held)?.tool;
  return !!t && t.type === 'pick' && t.tier >= d.tier;
}

export interface Recipe { out: number; n: number; need: [number, number][]; station?: 'table' | 'furnace'; }
export const RECIPES: Recipe[] = [
  { out: M.PLANKS, n: 4, need: [[M.WOOD, 1]] },
  { out: I.STICK, n: 4, need: [[M.PLANKS, 2]] },
  { out: I.TORCH, n: 4, need: [[I.STICK, 1], [I.COAL, 1]] },
  { out: I.WPICK, n: 1, need: [[M.PLANKS, 3], [I.STICK, 2]] },
  { out: I.WAXE, n: 1, need: [[M.PLANKS, 3], [I.STICK, 2]] },
  { out: I.WSHOVEL, n: 1, need: [[M.PLANKS, 1], [I.STICK, 2]] },
  { out: I.WSWORD, n: 1, need: [[M.PLANKS, 2], [I.STICK, 1]] },
  { out: I.SPICK, n: 1, need: [[M.STONE, 3], [I.STICK, 2]] },
  { out: I.SAXE, n: 1, need: [[M.STONE, 3], [I.STICK, 2]] },
  { out: I.SSHOVEL, n: 1, need: [[M.STONE, 1], [I.STICK, 2]] },
  { out: I.SSWORD, n: 1, need: [[M.STONE, 2], [I.STICK, 1]] },
  { out: I.IRON, n: 1, need: [[I.RAW_IRON, 1], [I.COAL, 1]], station: 'furnace' },
  { out: I.GOLD, n: 1, need: [[I.RAW_GOLD, 1], [I.COAL, 1]], station: 'furnace' },
  { out: M.GLASSY, n: 2, need: [[M.SAND, 2], [I.COAL, 1]], station: 'furnace' },
  { out: M.BRICK, n: 2, need: [[M.CLAY, 2], [I.COAL, 1]], station: 'furnace' },
  { out: I.COOKED, n: 1, need: [[I.MEAT, 1], [I.COAL, 1]], station: 'furnace' },
  { out: I.BREAD, n: 1, need: [[I.WHEAT, 3]] },
  { out: I.IPICK, n: 1, need: [[I.IRON, 3], [I.STICK, 2]] },
  { out: I.IAXE, n: 1, need: [[I.IRON, 3], [I.STICK, 2]] },
  { out: I.ISHOVEL, n: 1, need: [[I.IRON, 1], [I.STICK, 2]] },
  { out: I.ISWORD, n: 1, need: [[I.IRON, 2], [I.STICK, 1]] },
  { out: I.DPICK, n: 1, need: [[I.DIAMOND, 3], [I.STICK, 2]] },
  { out: I.DAXE, n: 1, need: [[I.DIAMOND, 3], [I.STICK, 2]] },
  { out: I.DSHOVEL, n: 1, need: [[I.DIAMOND, 1], [I.STICK, 2]] },
  { out: I.DSWORD, n: 1, need: [[I.DIAMOND, 2], [I.STICK, 1]] },
  { out: M.LAMP, n: 2, need: [[M.GLASSY, 1], [I.GOLD, 1]] },
  // wooden building blocks: only wood, each with its own recipe
  { out: I.PLANK_BLOCK, n: 2, need: [[M.PLANKS, 4]] },
  { out: I.WINDOW_BLOCK, n: 1, need: [[M.PLANKS, 2], [I.STICK, 4]] },
  { out: I.DOOR_BLOCK, n: 1, need: [[M.WOOD, 2], [I.STICK, 2]] },
  { out: I.DOOR_LEAF, n: 1, need: [[M.PLANKS, 3], [M.WOOD, 1]] },
  { out: I.STAIRS, n: 2, need: [[M.PLANKS, 3]] },
  { out: I.BED, n: 1, need: [[M.PLANKS, 3], [I.WOOL, 3]] },
  // a whole house in one go: walls, door, windows, floor and roof
  { out: I.HOUSE, n: 1, need: [[M.PLANKS, 20], [M.WOOD, 4]] },
  // a car: stone for the body, wood for the seats and frame, sticks for the axles and wheel
  { out: I.CAR, n: 1, need: [[M.STONE, 6], [M.WOOD, 4], [I.STICK, 4]] },
  { out: I.ROCKET, n: 1, need: [[I.IRON, 6], [I.COAL, 4], [M.GLASSY, 2], [I.GOLD, 1]] },
];

// Station requirement simplified for phones: furnace recipes need coal (already in the recipe) — no block needed.
