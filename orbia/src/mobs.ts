// Creatures. Farm and wild animals per biome (Oveja, Vaca, Cerdo, Gallina, Jabalí, Conejo, Venado, Pez,
// Pingüino, Camello), neutral Lobo and Abeja (they bite / sting back; bees give honey), dangerous animals
// that hunt you day and night in their biomes (Oso, Escorpión, Caimán, Araña) and monsters that come out
// at night or in dark caves (Sombra, Babosa). Peaceful mode turns every threat off. Every mob is saved.
import * as THREE from 'three';
import { World } from './world';
import { SEA_R, GRAVITY } from './config';
import { Biome } from './terrain';
import { caster } from './shadows';

export const enum MobType { WOOLY, BOAR, SHADE, HEN, RABBIT, DEER, FISH, PENGUIN, CAMEL, WOLF, SPIDER, SLIME, COW, PIG, BEE, BEAR, SCORPION, CROC }

interface MobDef {
  name: string; hp: number; speed: number; run: number; r: number; h: number;
  kind: 'passive' | 'neutral' | 'hostile'; dmg?: number; burns?: boolean; hop?: boolean; swim?: boolean; shy?: number;
  fly?: boolean;   // hovers above the ground (bees)
  wild?: boolean;  // a dangerous animal: hunts you day and night where it lives, if it sees you
  drops: [number, number, number][]; // item, min, max
}
const MEAT = 131, FIBER = 109, COAL = 101, STRING = 109, BONE = 100, WOOL = 158, HONEY = 159;
export const MOBS: MobDef[] = [];
MOBS[MobType.WOOLY] = { name: 'Oveja', hp: 8, speed: 1.4, run: 5.5, r: 0.75, h: 0.8, kind: 'passive', drops: [[MEAT, 1, 2], [WOOL, 1, 3]] };
MOBS[MobType.BOAR] = { name: 'Jabalí', hp: 12, speed: 1.6, run: 6, r: 0.7, h: 0.7, kind: 'passive', drops: [[MEAT, 2, 3]] };
MOBS[MobType.SHADE] = { name: 'Sombra', hp: 20, speed: 1.0, run: 3.7, r: 0.6, h: 1.1, kind: 'hostile', dmg: 3, burns: true, drops: [[COAL, 1, 2]] };
MOBS[MobType.HEN] = { name: 'Gallina', hp: 4, speed: 1.1, run: 4.5, r: 0.45, h: 0.45, kind: 'passive', drops: [[MEAT, 1, 1], [FIBER, 1, 2]] };
MOBS[MobType.RABBIT] = { name: 'Conejo', hp: 3, speed: 2, run: 7, r: 0.4, h: 0.3, kind: 'passive', hop: true, shy: 6, drops: [[MEAT, 1, 1]] };
MOBS[MobType.DEER] = { name: 'Venado', hp: 10, speed: 1.6, run: 8.5, r: 0.8, h: 1.1, kind: 'passive', shy: 10, drops: [[MEAT, 2, 3]] };
MOBS[MobType.FISH] = { name: 'Pez', hp: 3, speed: 1.6, run: 4, r: 0.4, h: 0, kind: 'passive', swim: true, drops: [[MEAT, 1, 1]] };
MOBS[MobType.PENGUIN] = { name: 'Pingüino', hp: 6, speed: 0.9, run: 2.5, r: 0.45, h: 0.5, kind: 'passive', drops: [[MEAT, 1, 1]] };
MOBS[MobType.CAMEL] = { name: 'Camello', hp: 16, speed: 1.3, run: 5, r: 0.9, h: 1.3, kind: 'passive', drops: [[MEAT, 2, 4], [FIBER, 1, 2]] };
MOBS[MobType.WOLF] = { name: 'Lobo', hp: 14, speed: 1.8, run: 6.5, r: 0.6, h: 0.65, kind: 'neutral', dmg: 2, drops: [[BONE, 1, 2]] };
MOBS[MobType.SPIDER] = { name: 'Araña', hp: 12, speed: 1.4, run: 5.2, r: 0.7, h: 0.45, kind: 'hostile', dmg: 2, drops: [[STRING, 1, 3]] };
MOBS[MobType.COW] = { name: 'Vaca', hp: 12, speed: 1.1, run: 4.5, r: 0.85, h: 0.9, kind: 'passive', drops: [[MEAT, 2, 3]] };
MOBS[MobType.PIG] = { name: 'Cerdo', hp: 10, speed: 1.2, run: 5, r: 0.65, h: 0.6, kind: 'passive', drops: [[MEAT, 2, 3]] };
MOBS[MobType.BEE] = { name: 'Abeja', hp: 3, speed: 1.6, run: 5, r: 0.35, h: 0.15, kind: 'neutral', dmg: 1, fly: true, drops: [[HONEY, 1, 2]] };
MOBS[MobType.BEAR] = { name: 'Oso', hp: 26, speed: 1.2, run: 6.2, r: 0.95, h: 1.0, kind: 'hostile', wild: true, dmg: 4, drops: [[MEAT, 3, 4]] };
MOBS[MobType.SCORPION] = { name: 'Escorpión', hp: 12, speed: 1.3, run: 5.8, r: 0.65, h: 0.35, kind: 'hostile', wild: true, dmg: 3, drops: [[STRING, 1, 2]] };
MOBS[MobType.CROC] = { name: 'Caimán', hp: 18, speed: 0.9, run: 5.5, r: 0.85, h: 0.35, kind: 'hostile', wild: true, dmg: 4, drops: [[MEAT, 2, 3]] };
MOBS[MobType.SLIME] = { name: 'Babosa', hp: 10, speed: 1.2, run: 3.2, r: 0.55, h: 0.5, kind: 'hostile', dmg: 2, hop: true, drops: [[FIBER, 1, 2], [COAL, 0, 1]] };

/** Which animals live where. */
const BY_BIOME: Partial<Record<Biome, MobType[]>> = {
  [Biome.PLAINS]: [MobType.WOOLY, MobType.HEN, MobType.COW, MobType.PIG, MobType.BEE, MobType.RABBIT],
  [Biome.FOREST]: [MobType.PIG, MobType.DEER, MobType.COW, MobType.BEE, MobType.WOOLY, MobType.BOAR],
  [Biome.BIRCH]: [MobType.DEER, MobType.BEE, MobType.HEN, MobType.COW, MobType.PIG],
  [Biome.TAIGA]: [MobType.DEER, MobType.WOLF, MobType.RABBIT],
  [Biome.TUNDRA]: [MobType.PENGUIN, MobType.RABBIT, MobType.WOLF],
  [Biome.SNOW_PEAK]: [MobType.PENGUIN],
  [Biome.DESERT]: [MobType.CAMEL, MobType.RABBIT],
  [Biome.SAVANNA]: [MobType.CAMEL, MobType.COW, MobType.DEER],
  [Biome.JUNGLE]: [MobType.PIG, MobType.HEN, MobType.BEE],
  [Biome.SWAMP]: [MobType.HEN, MobType.PIG],
  [Biome.MOUNTAIN]: [MobType.WOOLY, MobType.WOLF],
  [Biome.BEACH]: [MobType.HEN, MobType.PENGUIN],
};

/** Dangerous animals that live in each biome (any time of day). */
const WILD_BY_BIOME: Partial<Record<Biome, MobType[]>> = {
  [Biome.FOREST]: [MobType.BEAR, MobType.SPIDER], [Biome.TAIGA]: [MobType.BEAR, MobType.WOLF], [Biome.BIRCH]: [MobType.BEAR],
  [Biome.JUNGLE]: [MobType.SPIDER, MobType.CROC], [Biome.SWAMP]: [MobType.CROC], [Biome.BEACH]: [MobType.CROC],
  [Biome.DESERT]: [MobType.SCORPION], [Biome.SAVANNA]: [MobType.SCORPION], [Biome.MOUNTAIN]: [MobType.BEAR],
};
const GROUP = new Set([MobType.HEN, MobType.WOOLY, MobType.PENGUIN, MobType.COW, MobType.PIG, MobType.BEE]);

export interface Mob {
  type: MobType; obj: THREE.Group; legs: THREE.Object3D[]; body: THREE.Object3D | null; pos: THREE.Vector3; vel: THREE.Vector3; fwd: THREE.Vector3;
  hp: number; maxHp: number; t: number; wander: number; hurt: number; flee: number; angry: number; attackCd: number; grounded: boolean; dead: number;
  mats: THREE.MeshLambertMaterial[];
}

const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
const box = (w: number, h: number, d: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const ball = (r: number, m: THREE.Material, sx = 1, sy = 1, sz = 1) => { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m); b.scale.set(sx, sy, sz); return b; };

function build(type: MobType) {
  const g = new THREE.Group(); const legs: THREE.Object3D[] = []; let body: THREE.Object3D | null = null;
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => { o.position.set(x, y, z); g.add(o); return o; };
  const leg = (x: number, y: number, z: number, w: number, h: number, m: THREE.Material) => { const p = new THREE.Group(); p.position.set(x, y, z); const l = box(w, h, w, m); l.position.y = -h / 2; p.add(l); g.add(p); legs.push(p); };
  const quad = (hx: number, hz: number, y: number, w: number, m: THREE.Material) => { leg(-hx, y, hz, w, y, m); leg(hx, y, hz, w, y, m); leg(-hx, y, -hz, w, y, m); leg(hx, y, -hz, w, y, m); };
  const eyes = (y: number, z: number, sep: number, c = 0x111111) => { for (const x of [-sep, sep]) at(ball(0.035, new THREE.MeshBasicMaterial({ color: c })), x, y, z); };
  switch (type) {
    case MobType.WOOLY: {
      const wool = lam(0xece6da), skin = lam(0x3a3230);
      body = at(ball(0.55, wool, 1, 0.8, 1.35), 0, 0.85, 0);
      at(box(0.34, 0.36, 0.4, skin), 0, 1.08, 0.72); at(ball(0.22, wool), 0, 1.28, 0.66); eyes(1.13, 0.93, 0.1, 0xffffff);
      quad(0.25, 0.4, 0.55, 0.14, skin); break;
    }
    case MobType.BOAR: {
      const hide = lam(0x6a4a34), dark = lam(0x3a2a1e), tusk = lam(0xf0e8d0);
      body = at(box(0.7, 0.62, 1.2, hide), 0, 0.72, 0);
      at(box(0.5, 0.48, 0.5, hide), 0, 0.8, 0.8); at(box(0.26, 0.2, 0.16, dark), 0, 0.7, 1.08);
      for (const x of [-0.16, 0.16]) at(box(0.05, 0.16, 0.05, tusk), x, 0.66, 1.1);
      at(box(0.16, 0.14, 1.0, dark), 0, 1.08, 0.1); eyes(0.9, 1.06, 0.14);
      quad(0.22, 0.4, 0.42, 0.16, dark); break;
    }
    case MobType.SHADE: {
      const sh = lam(0x121018), eye = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
      body = at(new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 8), sh), 0, 1.1, 0);
      at(ball(0.3, sh), 0, 1.95, 0);
      for (const x of [-0.1, 0.1]) at(ball(0.05, eye), x, 1.98, 0.26);
      for (const x of [-0.42, 0.42]) { const p = new THREE.Group(); p.position.set(x, 1.5, 0); const a = box(0.12, 0.9, 0.12, sh); a.position.y = -0.45; p.add(a); g.add(p); legs.push(p); }
      leg(-0.15, 0.62, 0, 0.16, 0.62, sh); leg(0.15, 0.62, 0, 0.16, 0.62, sh); break;
    }
    case MobType.HEN: {
      const w = lam(0xf4f0e8), red = lam(0xd02020), y = lam(0xe8b020);
      body = at(ball(0.25, w, 1, 0.9, 1.2), 0, 0.42, 0);
      at(ball(0.14, w), 0, 0.68, 0.22); at(box(0.06, 0.1, 0.06, red), 0, 0.84, 0.24); at(box(0.08, 0.05, 0.1, y), 0, 0.66, 0.36); eyes(0.71, 0.33, 0.07);
      leg(-0.08, 0.22, 0, 0.05, 0.22, y); leg(0.08, 0.22, 0, 0.05, 0.22, y); break;
    }
    case MobType.RABBIT: {
      const f = lam(0xa88a6a);
      body = at(ball(0.2, f, 1, 0.9, 1.3), 0, 0.26, 0);
      at(ball(0.13, f), 0, 0.4, 0.22); for (const x of [-0.05, 0.05]) at(box(0.05, 0.22, 0.03, f), x, 0.6, 0.2); at(ball(0.07, lam(0xffffff)), 0, 0.3, -0.26); eyes(0.43, 0.33, 0.06);
      leg(-0.1, 0.12, 0.12, 0.06, 0.12, f); leg(0.1, 0.12, 0.12, 0.06, 0.12, f); break;
    }
    case MobType.DEER: {
      const f = lam(0x9a6a3a), d = lam(0x4a3220), ant = lam(0xd8c8a0);
      body = at(ball(0.4, f, 1, 0.85, 1.6), 0, 1.15, 0);
      at(box(0.18, 0.55, 0.18, f), 0, 1.5, 0.55).rotation.x = -0.4; at(box(0.24, 0.26, 0.42, f), 0, 1.78, 0.75); eyes(1.84, 0.9, 0.1);
      for (const x of [-0.1, 0.1]) { at(box(0.04, 0.4, 0.04, ant), x * 1.4, 2.08, 0.68).rotation.z = x * 3; }
      quad(0.2, 0.45, 0.85, 0.1, d); break;
    }
    case MobType.FISH: {
      const c = [0xff8a30, 0x40a0e0, 0xe0d040][Math.floor(Math.random() * 3)];
      body = at(ball(0.22, lam(c), 0.6, 1, 1.5), 0, 0, 0);
      const tail = at(box(0.02, 0.24, 0.18, lam(c)), 0, 0, -0.38); legs.push(tail); eyes(0.05, 0.25, 0.08); break;
    }
    case MobType.PENGUIN: {
      const k = lam(0x1a1a22), w = lam(0xf4f4f4), o = lam(0xf0a020);
      body = at(ball(0.26, k, 1, 1.4, 0.9), 0, 0.45, 0); at(ball(0.2, w, 1, 1.3, 0.6), 0, 0.42, 0.1);
      at(ball(0.16, k), 0, 0.88, 0.02); at(box(0.08, 0.05, 0.14, o), 0, 0.86, 0.2); eyes(0.93, 0.15, 0.06, 0xffffff);
      for (const x of [-0.27, 0.27]) { const p = new THREE.Group(); p.position.set(x, 0.65, 0); const a = box(0.05, 0.35, 0.16, k); a.position.y = -0.17; p.add(a); g.add(p); legs.push(p); }
      leg(-0.1, 0.12, 0.05, 0.08, 0.12, o); leg(0.1, 0.12, 0.05, 0.08, 0.12, o); break;
    }
    case MobType.CAMEL: {
      const f = lam(0xc89a5a);
      body = at(box(0.7, 0.6, 1.5, f), 0, 1.45, 0); at(ball(0.35, f), 0, 1.85, 0.1);
      at(box(0.2, 0.7, 0.2, f), 0, 1.9, 0.8).rotation.x = 0.3; at(box(0.26, 0.26, 0.48, f), 0, 2.3, 1.0); eyes(2.38, 1.2, 0.12);
      quad(0.25, 0.55, 1.15, 0.16, f); break;
    }
    case MobType.WOLF: {
      const f = lam(0x8a8a90), d = lam(0x5a5a60);
      body = at(box(0.45, 0.45, 1.0, f), 0, 0.68, 0); at(box(0.55, 0.52, 0.4, f), 0, 0.75, 0.35);
      at(box(0.36, 0.34, 0.36, f), 0, 0.88, 0.72); at(box(0.18, 0.16, 0.22, d), 0, 0.8, 0.96);
      for (const x of [-0.11, 0.11]) at(box(0.08, 0.14, 0.05, f), x, 1.1, 0.68); eyes(0.95, 0.91, 0.09, 0xffe060);
      at(box(0.1, 0.1, 0.5, f), 0, 0.8, -0.65).rotation.x = 0.6;
      quad(0.15, 0.35, 0.46, 0.12, d); break;
    }
    case MobType.SPIDER: {
      const k = lam(0x221a18), eye = new THREE.MeshBasicMaterial({ color: 0xff2020 });
      body = at(ball(0.42, k, 1, 0.65, 1.2), 0, 0.5, -0.25); at(ball(0.25, k), 0, 0.48, 0.3);
      for (const x of [-0.08, 0.08, -0.15, 0.15]) at(ball(0.035, eye), x, 0.55 + (Math.abs(x) > 0.1 ? 0.04 : 0), 0.52);
      for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) {
        const p = new THREE.Group(); p.position.set(sd * 0.2, 0.5, 0.25 - i * 0.18);
        const l = box(0.7, 0.05, 0.05, k); l.position.x = sd * 0.35; l.rotation.z = sd * -0.5; p.add(l); g.add(p); legs.push(p);
      }
      break;
    }
    case MobType.COW: {
      const w = lam(0xf4f2ee), k = lam(0x2a2422), pink = lam(0xe8a8a0), horn = lam(0xe8e0c8);
      body = at(box(0.8, 0.75, 1.45, w), 0, 1.05, 0);
      at(box(0.02, 0.42, 0.5, k), 0.41, 1.1, 0.2); at(box(0.02, 0.42, 0.45, k), -0.41, 0.95, -0.35); at(box(0.45, 0.02, 0.4, k), 0.1, 1.43, -0.3); // black patches
      at(box(0.5, 0.48, 0.48, w), 0, 1.25, 0.9); at(box(0.42, 0.22, 0.14, pink), 0, 1.1, 1.18); eyes(1.36, 1.15, 0.15);
      for (const x of [-0.27, 0.27]) at(box(0.12, 0.06, 0.06, horn), x, 1.52, 0.86);
      at(box(0.3, 0.12, 0.3, pink), 0, 0.64, -0.25);
      quad(0.28, 0.5, 0.68, 0.18, w); break;
    }
    case MobType.PIG: {
      const p = lam(0xf0a8a8), d = lam(0xd87f86);
      body = at(box(0.62, 0.55, 1.0, p), 0, 0.6, 0);
      at(box(0.48, 0.44, 0.42, p), 0, 0.72, 0.66); at(box(0.24, 0.18, 0.1, d), 0, 0.66, 0.9); eyes(0.82, 0.88, 0.13);
      for (const x of [-0.17, 0.17]) at(box(0.12, 0.1, 0.06, d), x, 0.98, 0.6);
      at(box(0.06, 0.06, 0.14, d), 0, 0.7, -0.56).rotation.x = -0.6;
      quad(0.2, 0.33, 0.33, 0.15, p); break;
    }
    case MobType.BEE: {
      const y = lam(0xf2c12e), k = lam(0x231c16), wing = new THREE.MeshLambertMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.7 });
      body = at(ball(0.16, y, 0.9, 0.9, 1.25), 0, 0, 0);
      for (const z of [-0.06, 0.07]) at(box(0.3, 0.3, 0.05, k), 0, 0, z);
      at(ball(0.1, k), 0, 0.02, 0.2); eyes(0.05, 0.28, 0.05, 0x000000);
      at(box(0.03, 0.03, 0.08, k), 0, -0.02, -0.24);
      for (const sd of [-1, 1]) { const p = new THREE.Group(); p.position.set(sd * 0.08, 0.13, 0.02); const w = box(0.22, 0.01, 0.12, wing); w.position.x = sd * 0.11; p.add(w); g.add(p); legs.push(p); }
      break;
    }
    case MobType.BEAR: {
      const f = lam(0x5a3d26), d = lam(0x3a281a), m = lam(0x9a7a5a);
      body = at(box(1.0, 0.95, 1.6, f), 0, 1.05, 0); at(box(1.05, 0.5, 0.6, f), 0, 1.45, 0.35);
      at(box(0.6, 0.55, 0.55, f), 0, 1.3, 1.0); at(box(0.3, 0.24, 0.24, m), 0, 1.18, 1.32); at(box(0.12, 0.08, 0.05, d), 0, 1.26, 1.45);
      for (const x of [-0.22, 0.22]) at(box(0.14, 0.14, 0.08, f), x, 1.63, 0.9); eyes(1.42, 1.28, 0.14);
      quad(0.32, 0.55, 0.62, 0.26, d); break;
    }
    case MobType.SCORPION: {
      const c = lam(0x2b1d12), a = lam(0x4a3220), st = lam(0xb8862a);
      body = at(ball(0.3, c, 1, 0.55, 1.5), 0, 0.3, 0);
      // tail curling over the back, with the stinger
      let y = 0.36, z = -0.42;
      for (let n = 0; n < 4; n++) { at(ball(0.09 - n * 0.008, a), 0, y, z); y += 0.14; z -= n < 2 ? 0.07 : -0.08; }
      at(box(0.05, 0.12, 0.05, st), 0, y - 0.03, z + 0.05).rotation.x = 0.8;
      for (const sd of [-1, 1]) { at(box(0.06, 0.06, 0.3, a), sd * 0.2, 0.3, 0.45).rotation.y = -sd * 0.4; at(box(0.16, 0.08, 0.12, c), sd * 0.3, 0.3, 0.62); }
      eyes(0.42, 0.42, 0.06, 0xff3020);
      for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) {
        const p = new THREE.Group(); p.position.set(sd * 0.15, 0.3, 0.2 - i * 0.2);
        const l = box(0.45, 0.04, 0.04, a); l.position.x = sd * 0.22; l.rotation.z = sd * -0.6; p.add(l); g.add(p); legs.push(p);
      }
      break;
    }
    case MobType.CROC: {
      const gr = lam(0x3d5a2c), dk = lam(0x2a3f1e), tooth = lam(0xf2f0e0), belly = lam(0x8a9a5a);
      body = at(box(0.7, 0.38, 1.7, gr), 0, 0.35, 0); at(box(0.62, 0.06, 1.6, belly), 0, 0.17, 0);
      at(box(0.5, 0.28, 0.85, gr), 0, 0.33, 1.25); at(box(0.46, 0.08, 0.8, dk), 0, 0.2, 1.27);
      for (let z = 0.95; z < 1.6; z += 0.16) for (const sd of [-1, 1]) at(box(0.03, 0.06, 0.03, tooth), sd * 0.22, 0.23, z);
      for (const x of [-0.14, 0.14]) at(box(0.1, 0.08, 0.1, dk), x, 0.5, 0.95); eyes(0.53, 1.0, 0.14, 0xe8d040);
      at(box(0.4, 0.26, 1.2, gr), 0, 0.3, -1.4).rotation.x = 0.06; at(box(0.22, 0.18, 0.7, gr), 0, 0.28, -2.3);
      for (let z = -0.7; z < 0.8; z += 0.3) at(box(0.4, 0.05, 0.1, dk), 0, 0.56, z);
      quad(0.38, 0.55, 0.2, 0.15, dk); break;
    }
    case MobType.SLIME: {
      const m = new THREE.MeshLambertMaterial({ color: 0x5ac84a, transparent: true, opacity: 0.8 });
      body = at(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), m), 0, 0.4, 0);
      at(box(0.4, 0.4, 0.4, lam(0x3a8a2a)), 0, 0.4, 0); eyes(0.55, 0.41, 0.15); break;
    }
  }
  return { g, legs, body };
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), nrm = [0, 0, 0], m4 = new THREE.Matrix4();

export class Mobs {
  list: Mob[] = [];
  group = new THREE.Group();
  /** Peaceful mode: no monsters or dangerous animals, and nothing attacks you. */
  peaceful = false;
  constructor(private world: World) {}

  name(m: Mob) { return MOBS[m.type].name; }

  /** Places where animals and monsters must not appear (cities). */
  noSpawn: (p: THREE.Vector3) => boolean = () => false;
  spawn(type: MobType, p: THREE.Vector3, hp?: number): Mob {
    const { g, legs, body } = build(type);
    caster(g);
    const def = MOBS[type];
    const up = p.clone().normalize();
    const fwd = new THREE.Vector3(0, 1, 0).cross(up); if (fwd.lengthSq() < 0.01) fwd.set(1, 0, 0).cross(up); fwd.normalize();
    const mats: THREE.MeshLambertMaterial[] = [];
    g.traverse(o => { const mm = (o as THREE.Mesh).material; if (mm instanceof THREE.MeshLambertMaterial) mats.push(mm); });
    const m: Mob = { type, obj: g, legs, body, pos: p.clone(), vel: new THREE.Vector3(), fwd, hp: hp ?? def.hp, maxHp: def.hp, t: Math.random() * 10, wander: 0, hurt: 0, flee: 0, angry: 0, attackCd: 0, grounded: false, dead: 0, mats };
    this.group.add(g); this.list.push(m);
    return m;
  }

  remove(m: Mob) { this.group.remove(m.obj); const i = this.list.indexOf(m); if (i >= 0) this.list.splice(i, 1); }
  clear() { for (const m of [...this.list]) this.remove(m); }

  serialize() { return this.list.filter(m => m.dead <= 0).map(m => [m.type, +m.pos.x.toFixed(1), +m.pos.y.toFixed(1), +m.pos.z.toFixed(1), Math.ceil(m.hp)]); }
  load(a: number[][]) { for (const [t, x, y, z, hp] of a) if (MOBS[t]) this.spawn(t, new THREE.Vector3(x, y, z), hp); }

  /** Random dry surface spot in a ring around p (or underwater for fish). */
  findSpot(p: THREE.Vector3, minD: number, maxD: number, water = false): { pos: THREE.Vector3; biome: Biome; dark: boolean } | null {
    const up = p.clone().normalize();
    const t1 = new THREE.Vector3(0, 1, 0).cross(up); if (t1.lengthSq() < 0.01) t1.set(1, 0, 0).cross(up); t1.normalize();
    const t2 = up.clone().cross(t1);
    const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
    const dir = p.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
    const s = this.world.terrain.surface(dir.x, dir.y, dir.z);
    if (water) {
      if (s.h > -3) return null;
      const r = SEA_R + s.h + 1 + Math.random() * Math.min(-s.h - 2, 12);
      return { pos: dir.multiplyScalar(r), biome: s.biome, dark: false };
    }
    if (s.h < 0.8) return null;
    const top = dir.clone().multiplyScalar(SEA_R + s.h + 6);
    const dist = this.world.raycast(top.x, top.y, top.z, -dir.x, -dir.y, -dir.z, 20);
    if (dist < 0) return null;
    return { pos: top.addScaledVector(dir, -dist + 0.05), biome: s.biome, dark: false };
  }

  /** Spot inside a nearby cave (below the natural surface, in air) for cave monsters. */
  findCaveSpot(p: THREE.Vector3): THREE.Vector3 | null {
    for (let i = 0; i < 6; i++) {
      const q = p.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(40));
      const r = q.length(); const h = this.world.terrain.height(q.x / r, q.y / r, q.z / r);
      if (SEA_R + h - r < 6 || q.distanceTo(p) < 12) continue;
      if (this.world.density(q.x, q.y, q.z) > -0.5) continue;
      // drop to the cave floor
      const dn = q.clone().normalize().negate();
      const d = this.world.raycast(q.x, q.y, q.z, dn.x, dn.y, dn.z, 12);
      if (d >= 0) return q.addScaledVector(dn, d - 0.05);
    }
    return null;
  }

  update(dt: number, player: THREE.Vector3, dayAtPlayer: number, hostileOn: boolean, survival: boolean, hurtPlayer: (dmg: number, from: THREE.Vector3, who: string) => void, spawnOk: boolean, playerUnderground: boolean) {
    const passive = this.list.filter(m => MOBS[m.type].kind !== 'hostile' && m.type !== MobType.FISH).length;
    const fish = this.list.filter(m => m.type === MobType.FISH).length;
    const hostile = this.list.filter(m => MOBS[m.type].kind === 'hostile').length;
    if (this.peaceful) { hostileOn = false; for (const m of [...this.list]) if (MOBS[m.type].kind === 'hostile' && m.dead <= 0) this.remove(m); }
    const up0 = tmp.copy(player).normalize().clone();
    const wild = this.list.filter(m => MOBS[m.type].wild).length;
    if (spawnOk && Math.random() < dt * 0.8) {
      if (passive < 9 && !playerUnderground) {
        const s = this.findSpot(player, 24, 60);
        if (s && !this.noSpawn(s.pos)) { const opts = BY_BIOME[s.biome]; if (opts) { const t = opts[Math.floor(Math.random() * opts.length)]; const n = GROUP.has(t) ? 2 + (Math.random() < 0.4 ? 1 : 0) : 1; for (let k = 0; k < n; k++) this.spawn(t, s.pos.clone().addScaledVector(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5), 2).addScaledVector(up0, MOBS[t].fly ? 1.5 : 0)); } }
      }
      if (fish < 6) { const s = this.findSpot(player, 10, 45, true); if (s) this.spawn(MobType.FISH, s.pos); }
      if (hostileOn && hostile < 6) {
        if (dayAtPlayer < 0.25 && !playerUnderground) {
          const s = this.findSpot(player, 22, 45);
          if (s && !this.noSpawn(s.pos)) this.spawn(s.biome === Biome.SWAMP ? MobType.SLIME : Math.random() < 0.65 ? MobType.SHADE : MobType.SPIDER, s.pos);
        }
        if (playerUnderground) { const c = this.findCaveSpot(player); if (c) this.spawn([MobType.SPIDER, MobType.SLIME, MobType.SHADE][Math.floor(Math.random() * 3)], c); }
        // dangerous animals, day and night, in their biomes
        if (wild < 2 && !playerUnderground && Math.random() < 0.35) {
          const s = this.findSpot(player, 30, 55);
          const opts = s && !this.noSpawn(s.pos) ? WILD_BY_BIOME[s.biome] : undefined;
          if (s && opts) this.spawn(opts[Math.floor(Math.random() * opts.length)], s.pos);
        }
      }
    }
    for (const m of [...this.list]) {
      const def = MOBS[m.type];
      const dist = m.pos.distanceTo(player);
      if (dist > 150) { this.remove(m); continue; }
      if (m.dead > 0) { m.dead -= dt; m.obj.scale.setScalar(Math.max(0.01, m.dead / 0.6)); m.obj.rotation.z += dt * 3; if (m.dead <= 0) this.remove(m); continue; }
      m.t += dt; m.hurt = Math.max(0, m.hurt - dt); m.flee = Math.max(0, m.flee - dt); m.angry = Math.max(0, m.angry - dt); m.attackCd -= dt;
      const up = tmp.copy(m.pos).normalize();
      m.fwd.addScaledVector(up, -m.fwd.dot(up)).normalize();
      const r = m.pos.length();
      const underground = SEA_R + this.world.terrain.height(up.x, up.y, up.z) - r > 4;
      let speed = 0;
      if (this.peaceful) m.angry = 0;
      const chase = (def.kind === 'hostile' || m.angry > 0) && survival && !this.peaceful && dist < (def.wild && m.angry <= 0 ? 16 : 26);
      if (def.burns && dayAtPlayer > 0.45 && !underground) { m.hp -= dt * 6; m.hurt = 0.2; if (m.hp <= 0) { m.dead = 0.6; continue; } }
      if (chase) {
        tmp2.copy(player).sub(m.pos); tmp2.addScaledVector(up, -tmp2.dot(up)).normalize();
        m.fwd.lerp(tmp2, Math.min(1, dt * 5)).normalize(); speed = def.run;
        if (dist < def.r + 1.1 && m.attackCd <= 0) { m.attackCd = 1.1; hurtPlayer(def.dmg ?? 1, m.pos, def.name); }
      } else if (m.flee > 0 || (def.shy && dist < def.shy && survival)) {
        if (def.shy && dist < def.shy) m.flee = Math.max(m.flee, 2);
        tmp2.copy(m.pos).sub(player); tmp2.addScaledVector(up, -tmp2.dot(up)).normalize();
        m.fwd.lerp(tmp2, Math.min(1, dt * 6)).normalize(); speed = def.run;
      } else {
        m.wander -= dt;
        if (m.wander < 0) m.wander = 2 + Math.random() * 5;
        speed = m.wander > 2.5 ? def.speed : 0;
        this.wanderTurn(m, dt, up);
      }
      if (def.swim) { this.swim(m, dt, up, speed); continue; }
      if (def.fly) { this.fly(m, dt, up, speed, chase ? player : null); continue; }
      // physics: tangential velocity toward heading, gravity, sphere collision
      const vr = m.vel.dot(up);
      const vt = tmp2.copy(m.vel).addScaledVector(up, -vr);
      vt.lerp(m.fwd.clone().multiplyScalar(speed), 1 - Math.exp(-dt * 6));
      m.vel.copy(vt).addScaledVector(up, vr - GRAVITY * dt);
      m.pos.addScaledVector(m.vel, dt);
      const wasG = m.grounded; m.grounded = false;
      const rad = Math.min(0.5, def.r * 0.7);
      for (let it = 0; it < 2; it++) {
        const c = tmp2.copy(m.pos).addScaledVector(up, rad);
        const d = this.world.density(c.x, c.y, c.z);
        if (d + rad > 0) {
          this.world.normal(c.x, c.y, c.z, nrm);
          const n = new THREE.Vector3(nrm[0], nrm[1], nrm[2]);
          if (n.dot(up) > 0.5) { n.copy(up); m.grounded = true; }
          m.pos.addScaledVector(n, Math.min(0.5, d + rad));
          const vn = m.vel.dot(n); if (vn < 0) m.vel.addScaledVector(n, -vn);
        }
      }
      const hs = vt.length();
      if (m.grounded && speed > 0 && (hs < speed * 0.3 || (def.hop && wasG && Math.random() < dt * 3))) m.vel.addScaledVector(up, def.hop ? 4.5 : 5);
      if (this.world.inWater(m.pos.x, m.pos.y, m.pos.z)) m.vel.addScaledVector(up, GRAVITY * 1.15 * dt);
      this.pose(m, up, dt, hs);
    }
  }

  private swim(m: Mob, dt: number, up: THREE.Vector3, speed: number) {
    const s = this.world.terrain.surface(up.x, up.y, up.z);
    const r = m.pos.length();
    const floor = SEA_R + s.h + 0.8, top = SEA_R - 0.6;
    const target = m.fwd.clone().multiplyScalar(speed + 0.3);
    if (r > top) target.addScaledVector(up, -1.2); else if (r < floor) target.addScaledVector(up, 1.2);
    else target.addScaledVector(up, Math.sin(m.t * 0.8) * 0.3);
    m.vel.lerp(target, 1 - Math.exp(-dt * 3));
    m.pos.addScaledVector(m.vel, dt);
    if (!this.world.inWater(m.pos.x, m.pos.y, m.pos.z) || this.world.density(m.pos.x, m.pos.y, m.pos.z) > -0.2) { m.pos.addScaledVector(m.vel, -dt); m.fwd.negate(); }
    this.pose(m, up, dt, m.vel.length());
    m.legs[0].rotation.y = Math.sin(m.t * 12) * 0.5;
  }

  /** Bees: hover a little above the ground (or dive at you when angry), wings buzzing. */
  private fly(m: Mob, dt: number, up: THREE.Vector3, speed: number, target: THREE.Vector3 | null) {
    const top = m.pos.clone().addScaledVector(up, 3);
    const d = this.world.raycast(top.x, top.y, top.z, -up.x, -up.y, -up.z, 12);
    const ground = d >= 0 ? m.pos.length() + 3 - d : SEA_R + Math.max(0, this.world.terrain.surface(up.x, up.y, up.z).h);
    const wantR = target ? Math.max(ground + 0.4, target.length() + 1.2) : ground + 1.2 + Math.sin(m.t * 1.7) * 0.35;
    const want = m.fwd.clone().multiplyScalar(Math.max(speed, 0.6)).addScaledVector(up, (wantR - m.pos.length()) * 2.5);
    m.vel.lerp(want, 1 - Math.exp(-dt * 3));
    m.pos.addScaledVector(m.vel, dt);
    if (m.pos.length() < ground + 0.25) m.pos.setLength(ground + 0.25);
    if (!target && Math.random() < dt * 0.5) this.wanderTurn(m, 0.5, up);
    this.pose(m, up, dt, m.vel.length());
    m.legs.forEach((l, i) => { l.rotation.z = Math.sin(m.t * 45) * 0.6 * (i ? 1 : -1); });
  }

  private pose(m: Mob, up: THREE.Vector3, dt: number, hs: number) {
    const right = new THREE.Vector3().crossVectors(m.fwd, up).normalize();
    m4.makeBasis(right.negate(), up, m.fwd);
    m.obj.quaternion.setFromRotationMatrix(m4);
    m.obj.position.copy(m.pos);
    const sw = Math.sin(m.t * (MOBS[m.type].hop ? 14 : 9)) * Math.min(1, hs / 2) * 0.7;
    if (m.type === MobType.BEE) { /* wings animated in fly() */ }
    else if (m.type === MobType.SPIDER || m.type === MobType.SCORPION) m.legs.forEach((l, i) => { l.rotation.y = Math.sin(m.t * 14 + i) * 0.3 * Math.min(1, hs); });
    else if (m.type !== MobType.FISH) m.legs.forEach((l, i) => { l.rotation.x = (i % 2 ? sw : -sw); });
    if (m.type === MobType.SLIME && m.body) { const sq = m.grounded ? 0.85 : 1.15; m.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); }
    const h = m.hurt > 0 ? 0.6 : 0;
    for (const mm of m.mats) mm.emissive.setRGB(h, 0, 0);
  }

  private wanderTurn(m: Mob, dt: number, up: THREE.Vector3) {
    const a = Math.sin(m.t * 0.7 + m.maxHp) * dt * 0.8;
    const right = new THREE.Vector3().crossVectors(m.fwd, up);
    m.fwd.multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a)).normalize();
  }

  pick(o: THREE.Vector3, d: THREE.Vector3, maxD: number): { m: Mob; t: number } | null {
    let best: { m: Mob; t: number } | null = null;
    for (const m of this.list) {
      if (m.dead > 0) continue;
      const def = MOBS[m.type];
      const up = tmp.copy(m.pos).normalize();
      const c = tmp2.copy(m.pos).addScaledVector(up, def.h);
      const r = def.r;
      const oc = c.sub(o); const b = oc.dot(d); const cc = oc.lengthSq() - b * b;
      if (cc > r * r) continue;
      const t = b - Math.sqrt(r * r - cc);
      if (t > 0 && t < maxD && (!best || t < best.t)) best = { m, t };
    }
    return best;
  }

  /** Damages a mob; returns drops if it died. */
  hit(m: Mob, dmg: number, from: THREE.Vector3): [number, number][] | null {
    const def = MOBS[m.type];
    m.hp -= dmg; m.hurt = 0.3;
    if (def.kind === 'passive' || this.peaceful) m.flee = 5; else m.angry = 30;
    // bees defend each other
    if (m.type === MobType.BEE && !this.peaceful) for (const o of this.list) if (o.type === MobType.BEE && o.pos.distanceTo(m.pos) < 10) o.angry = 20;
    const push = m.pos.clone().sub(from).normalize().multiplyScalar(5);
    m.vel.add(push).addScaledVector(m.pos.clone().normalize(), 4);
    if (m.hp <= 0) {
      m.dead = 0.6;
      // a big slime splits into two small ones
      if (m.type === MobType.SLIME && m.obj.scale.x > 0.7 && m.maxHp >= 10) {
        for (let k = 0; k < 2; k++) { const s = this.spawn(MobType.SLIME, m.pos.clone().add(new THREE.Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5)), 4); s.maxHp = 4; s.obj.scale.setScalar(0.55); }
      }
      return def.drops.map(([id, a, b]) => [id, a + Math.floor(Math.random() * (b - a + 1))] as [number, number]).filter(([, n]) => n > 0);
    }
    return null;
  }
}
