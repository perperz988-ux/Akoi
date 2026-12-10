import * as THREE from 'three';
import { G } from './ctx';
import { Vehicle, VMAP, VAI } from './vehicle';
import { N, roadPos, LANE, blockCenter } from './world';
import { clamp, wrapAngle, pick, rand } from './util';
import { Npc } from './npc';
import { randomLook } from './dude';
import { audio } from './audio';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const right = (d: number) => [-DIRS[d][1], DIRS[d][0]];

/** Lane-following driver for the road grid. Modes: traffic / police (chase player) / leave. */
export class RoadAI implements VAI {
  kind: string;
  i = 0; j = 0; dir = 0; phase: 'drive' | 'turn' = 'drive';
  tx = 0; tz = 0; stuck = 0; reverse = 0; honk = 0;
  cruise = rand(10, 14);
  panicT = 0;
  constructor(kind: 'traffic' | 'police' | 'army', i: number, j: number, dir: number) { this.kind = kind; this.i = i; this.j = j; this.dir = dir; this.setApproach(); }
  /** target: approaching intersection (i,j) along dir */
  private setApproach() {
    const [dx, dz] = DIRS[this.dir], [rx, rz] = right(this.dir);
    this.tx = roadPos(this.i) - dx * 9 + rx * LANE; this.tz = roadPos(this.j) - dz * 9 + rz * LANE; this.phase = 'drive';
  }
  private chooseTurn() {
    const opts: number[] = [];
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (this.dir + 2) % 4) continue;
      const ni = this.i + DIRS[nd][0], nj = this.j + DIRS[nd][1];
      if (ni < 0 || nj < 0 || ni > N || nj > N) continue;
      opts.push(nd);
    }
    if (!opts.length) opts.push((this.dir + 2) % 4);
    if (this.kind !== 'traffic' && G.wanted > 0) {
      const p = G.player.pos; let best = opts[0], bd = Infinity;
      for (const nd of opts) {
        const x = roadPos(this.i + DIRS[nd][0]), z = roadPos(this.j + DIRS[nd][1]);
        const d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < bd) { bd = d; best = nd; }
      }
      return best;
    }
    // prefer straight
    if (opts.includes(this.dir) && Math.random() < 0.55) return this.dir;
    return pick(opts);
  }
  update(v: Vehicle, dt: number) {
    if (!v.driver || !v.driver.alive) { v.throttle = 0; v.steer = 0; v.handbrake = true; return; }
    v.handbrake = false;
    const p = G.player; const pp = p.vehicle ? p.vehicle.pos : p.pos;
    const dPlayer = Math.hypot(pp.x - v.pos.x, pp.z - v.pos.z);
    const chasing = this.kind !== 'traffic' && G.wanted > 0 && p.alive;
    let desired = this.kind === 'traffic' ? this.cruise : chasing ? 34 : 14;
    if (this.panicT > 0) { this.panicT -= dt; desired = 22; }
    let tx = this.tx, tz = this.tz;
    let direct = false;
    if (chasing && dPlayer < 45) {
      direct = true; tx = pp.x; tz = pp.z;
      if (!p.vehicle && dPlayer < 16) desired = 0;
      else if (!p.vehicle) desired = 16;
      if (this.kind === 'army') desired = Math.min(desired, 12);
    } else {
      const dx = this.tx - v.pos.x, dz = this.tz - v.pos.z;
      if (dx * dx + dz * dz < 16) {
        if (this.phase === 'drive') {
          const nd = this.chooseTurn();
          const [ndx, ndz] = DIRS[nd], [rx, rz] = right(nd);
          this.tx = roadPos(this.i) + ndx * 9 + rx * LANE; this.tz = roadPos(this.j) + ndz * 9 + rz * LANE;
          this.dir = nd; this.phase = 'turn';
        } else {
          this.i += DIRS[this.dir][0]; this.j += DIRS[this.dir][1];
          this.setApproach();
        }
      }
      if (this.phase === 'turn') desired = Math.min(desired, this.kind === 'traffic' ? 7 : 14);
      else {
        // follow lane line: aim ahead of our projection
        const [ddx, ddz] = DIRS[this.dir];
        const ahead = 12;
        const along = (v.pos.x - this.tx) * ddx + (v.pos.z - this.tz) * ddz; // negative before target
        const a2 = Math.min(0, along + ahead);
        tx = this.tx + ddx * a2; tz = this.tz + ddz * a2;
        if (-along < 20) desired = Math.min(desired, this.kind === 'traffic' ? 8 : 18);
      }
    }
    // obstacle check (traffic only brakes; police push through)
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let block = 99;
    if (!direct) {
      for (const o of G.vehicles) {
        if (o === v) continue;
        const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z; const f = dx * fx + dz * fz;
        if (f < 0 || f > 16) continue; const l = Math.abs(dx * fz - dz * fx); if (l > 2.4) continue;
        block = Math.min(block, f - o.def.len / 2 - v.def.len / 2);
      }
      for (const a of G.actors) {
        if (a.vehicle || !a.alive) continue;
        const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z; const f = dx * fx + dz * fz;
        if (f < 0 || f > 10) continue; const l = Math.abs(dx * fz - dz * fx); if (l > 1.8) continue;
        block = Math.min(block, f - v.def.len / 2);
        if (a.isPlayer && this.honk <= 0 && v.speed < 3) { this.honk = 4; if (dPlayer < 30) audio.horn(); }
      }
    }
    this.honk -= dt;
    if (this.kind === 'traffic' && block < 14 && this.panicT <= 0) desired = Math.min(desired, Math.max(0, (block - 2) * 1.2));
    const ang = wrapAngle(Math.atan2(tx - v.pos.x, tz - v.pos.z) - v.heading);
    let steer = clamp(ang * 2.2, -1, 1);
    const vf = v.fwdSpeed;
    let th = clamp((desired - vf) * 0.4, -1, 1);
    if (Math.abs(ang) > 1.2 && vf > 8) th = -0.5;
    if (this.reverse > 0) { this.reverse -= dt; th = -0.8; steer = -steer; }
    else if (th > 0.3 && Math.abs(vf) < 0.8 && desired > 2) { this.stuck += dt; if (this.stuck > 2) { this.reverse = 1.4; this.stuck = 0; } }
    else this.stuck = Math.max(0, this.stuck - dt);
    v.throttle = th; v.steer = steer; v.siren = this.kind === 'police' && chasing;
  }
}

/** Ambient traffic + parked cars around the player. */
export class Traffic {
  private spotCars = new Map<number, Vehicle>();
  private specialCars = new Map<string, Vehicle>();
  private specials: { key: string; def: string; x: number; z: number; h: number }[] = [];
  private timer = 0;
  constructor() {
    const W = G.world;
    this.specials = [
      { key: 'boat1', def: 'boat', x: 430, z: -192, h: Math.PI / 2 }, { key: 'boat2', def: 'boat', x: 430, z: -208, h: Math.PI / 2 },
      { key: 'heli', def: 'heli', x: 560, z: 48, h: 0 }, { key: 'monster', def: 'monster', x: blockCenter(5) - 10, z: blockCenter(8) - 20, h: 0 },
      { key: 'super', def: 'super', x: 575, z: 20, h: Math.PI }, { key: 'bike', def: 'bike', x: blockCenter(5) + 4, z: blockCenter(8) - 20, h: 0 },
      { key: 'limo', def: 'limo', x: 600, z: 22, h: Math.PI }, { key: 'ice', def: 'icecream', x: 360, z: 80, h: 0 },
      { key: 'golf', def: 'golf', x: 610, z: -45, h: 0 }, { key: 'pol1', def: 'police', x: roadPos(7) + 10, z: blockCenter(1) + 18, h: 0 },
      { key: 'boat3', def: 'boat', x: 440, z: 160, h: 0 },
    ];
    void W;
  }
  get count() { return G.vehicles.filter((v) => v.ai?.kind === 'traffic').length; }

  update(dt: number) {
    this.timer -= dt;
    if (G.world.interior) return;
    const pp = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
    // despawn far vehicles
    for (const v of [...G.vehicles]) {
      if (v.driver?.isPlayer || v.persistent) continue;
      const d = Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z);
      const far = v.ai?.kind === 'police' || v.ai?.kind === 'army' ? 260 : 210;
      if (d > far || (v.dead && v.wreckTime > 40) || v.pos.y < -50) v.remove();
    }
    if (this.timer > 0) return;
    this.timer = 0.4;
    // moving traffic
    const target = Math.round(G.density.traffic * 18);
    if (this.count < target) this.spawnMoving(pp);
    // parking spots
    G.world.parkingSpots.forEach((s, i) => {
      const car = this.spotCars.get(i);
      if (car && (car.removed || Math.hypot(car.pos.x - s.x, car.pos.z - s.z) > 12)) this.spotCars.delete(i);
      const d = Math.hypot(s.x - pp.x, s.z - pp.z);
      if (!this.spotCars.get(i) && d < 150 && d > 40 && Math.random() < 0.5) {
        const v = new Vehicle(VMAP[pick(['compact', 'sedan', 'sports', 'muscle', 'van', 'taxi', 'super'])], s.x, s.z, s.h); this.spotCars.set(i, v);
      }
    });
    for (const s of this.specials) {
      const car = this.specialCars.get(s.key);
      if (car && (car.removed || Math.hypot(car.pos.x - s.x, car.pos.z - s.z) > 15)) this.specialCars.delete(s.key);
      const d = Math.hypot(s.x - pp.x, s.z - pp.z);
      if (!this.specialCars.get(s.key) && d < 160 && d > 35) this.specialCars.set(s.key, new Vehicle(VMAP[s.def], s.x, s.z, s.h));
    }
    // random curb-parked cars
    const parked = G.vehicles.filter((v) => !v.driver && !v.ai).length;
    if (parked < 10 * G.density.traffic + 4) this.spawnParked(pp);
  }

  private roadSpawn(pp: THREE.Vector3, minD: number, maxD: number) {
    for (let tries = 0; tries < 12; tries++) {
      const i = Math.floor(rand(0, N + 1)), j = Math.floor(rand(0, N + 1)), dir = Math.floor(rand(0, 4));
      const pi = i - DIRS[dir][0], pj = j - DIRS[dir][1];
      if (pi < 0 || pj < 0 || pi > N || pj > N) continue;
      const t = rand(0.25, 0.65);
      const [rx, rz] = right(dir);
      const x = roadPos(pi) + (roadPos(i) - roadPos(pi)) * t + rx * LANE, z = roadPos(pj) + (roadPos(j) - roadPos(pj)) * t + rz * LANE;
      const d = Math.hypot(x - pp.x, z - pp.z);
      if (d < minD || d > maxD) continue;
      if (G.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 9)) continue;
      return { x, z, i, j, dir, h: Math.atan2(DIRS[dir][0], DIRS[dir][1]) };
    }
    return null;
  }
  spawnMoving(pp: THREE.Vector3) {
    const s = this.roadSpawn(pp, 70, 170); if (!s) return;
    const def = VMAP[pick(['compact', 'sedan', 'sedan', 'taxi', 'taxi', 'sports', 'muscle', 'van', 'compact', 'limo', 'icecream', 'bike', 'super'])];
    const v = new Vehicle(def, s.x, s.z, s.h);
    v.ai = new RoadAI('traffic', s.i, s.j, s.dir);
    const drv = new Npc('ped', randomLook(), s.x, s.z); v.enter(drv);
    const sp = 8; v.vel.set(Math.sin(s.h) * sp, 0, Math.cos(s.h) * sp);
  }
  spawnPolice(pp: THREE.Vector3, kind: 'police' | 'army' = 'police') {
    const s = this.roadSpawn(pp, 90, 170); if (!s) return null;
    const v = new Vehicle(VMAP[kind === 'army' ? 'tank' : 'police'], s.x, s.z, s.h);
    v.ai = new RoadAI(kind, s.i, s.j, s.dir);
    const drv = new Npc('cop', copLook(), s.x, s.z); v.enter(drv);
    if (kind === 'police') { const p2 = new Npc('cop', copLook(), s.x, s.z); v.passengers.push(p2); p2.vehicle = v; p2.dude.root.visible = false; }
    v.vel.set(Math.sin(s.h) * 15, 0, Math.cos(s.h) * 15);
    return v;
  }
  private spawnParked(pp: THREE.Vector3) {
    const s = this.roadSpawn(pp, 45, 140); if (!s) return;
    const [rx, rz] = right(s.dir);
    const x = s.x + rx * (6.0 - LANE), z = s.z + rz * (6.0 - LANE);
    if (G.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 7)) return;
    new Vehicle(VMAP[pick(['compact', 'sedan', 'sports', 'muscle', 'van', 'taxi', 'bike', 'super', 'golf'])], x, z, s.h);
  }
}

export function copLook() {
  const l = randomLook(); l.pattern = 'cop'; l.shirt = 0x2a4aa0; l.pants = 0x1a2340; l.hairStyle = 'cap'; l.hat = 0x1a2340; l.glasses = Math.random() < 0.6; l.shoes = 0x111111;
  return l;
}
