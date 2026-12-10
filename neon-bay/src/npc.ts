import * as THREE from 'three';
import { G } from './ctx';
import { Actor, ActorKind } from './actor';
import { Look, randomLook } from './dude';
import { N, blockCenter, LAND, BEACH_X1, roadPos } from './world';
import { WMAP } from './weapons';
import { clamp, rand, pick, wrapAngle } from './util';
import { VMAP, Vehicle, VAI } from './vehicle';
import { copLook } from './traffic';
import { audio } from './audio';

type AIState = 'wander' | 'flee' | 'fight' | 'idle' | 'beach';
const T1 = new THREE.Vector3(), T2 = new THREE.Vector3();
const SW = 23.5; // sidewalk offset from block centre

export class Npc extends Actor {
  state: AIState = 'wander';
  bx = 0; bz = 0; ci = 0; dirSign = 1;
  tx = 0; tz = 0;
  target: Actor | null = null;
  timer = 0; thinkT = 0; arrestT = 0;
  tough = Math.random() < 0.3;
  walkSpeed = rand(1.3, 1.9);
  home = new THREE.Vector3();
  dancer = false; inside = false;

  constructor(kind: ActorKind, look: Look, x: number, z: number) {
    super(kind, look, x, z);
    this.home.set(x, 0, z);
    this.heading = rand(-Math.PI, Math.PI);
    if (kind === 'cop') { this.setWeapon(Math.random() < 0.7 ? 'pistol' : 'smg'); this.hp = this.maxHp = 110; }
    else if (kind === 'gang') { this.setWeapon(pick(['pistol', 'pistol', 'smg', 'bat'])); this.state = 'idle'; }
    this.assignRoute();
    G.peds.list.push(this);
    if (G.cheats.bigHead) this.dude.setScale(1, 2.2);
  }

  assignRoute() {
    this.bx = clamp(Math.floor((this.pos.x + 320) / 64), 0, N - 1); this.bz = clamp(Math.floor((this.pos.z + 320) / 64), 0, N - 1);
    if (this.pos.x > LAND) { this.state = this.kind === 'gang' ? 'idle' : 'beach'; this.pickBeach(); return; }
    // nearest corner
    const cx = blockCenter(this.bx), cz = blockCenter(this.bz);
    const sx = this.pos.x > cx ? 1 : -1, sz = this.pos.z > cz ? 1 : -1;
    this.ci = sx < 0 && sz < 0 ? 0 : sx > 0 && sz < 0 ? 1 : sx > 0 ? 2 : 3;
    this.dirSign = Math.random() < 0.5 ? 1 : -1;
    this.setCorner();
  }
  private setCorner() {
    const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]][this.ci];
    this.tx = blockCenter(this.bx) + C[0] * SW; this.tz = blockCenter(this.bz) + C[1] * SW;
  }
  private pickBeach() { this.tx = rand(LAND + 6, BEACH_X1 - 5); this.tz = clamp(this.pos.z + rand(-40, 40), -LAND + 10, LAND - 10); }
  private nextCorner() {
    if (Math.random() < 0.22) {
      const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]][this.ci];
      const horiz = Math.random() < 0.5;
      const nbx = this.bx + (horiz ? C[0] : 0), nbz = this.bz + (horiz ? 0 : C[1]);
      if (nbx >= 0 && nbz >= 0 && nbx < N && nbz < N) {
        const nC = horiz ? [-C[0], C[1]] : [C[0], -C[1]];
        this.bx = nbx; this.bz = nbz; this.ci = [[-1, -1], [1, -1], [1, 1], [-1, 1]].findIndex((c) => c[0] === nC[0] && c[1] === nC[1]);
        this.setCorner(); return;
      }
    }
    this.ci = (this.ci + this.dirSign + 4) % 4; this.setCorner();
  }

  onHurt(a: Actor | null) {
    if (!a || a === this) return;
    if (this.kind === 'cop') { this.target = a; this.state = 'fight'; if (a.isPlayer) G.addWanted(1); return; }
    if (this.kind === 'gang') { G.peds.gangAngry = 40; this.target = a; this.state = 'fight'; return; }
    if (this.tough && !this.isFleeingOnly()) { this.target = a; this.state = 'fight'; this.timer = 12; }
    else this.flee(a.pos, 8);
  }
  private isFleeingOnly() { return false; }
  onDeath(a: Actor | null) {
    if (a?.isPlayer) {
      G.stats.kills++;
      if (this.kind === 'cop') { G.stats.copsKilled++; G.addWanted(1); } else G.addWanted(G.peds.copNear(this.pos, 45) ? 1 : 0.34);
      G.jobs.onKill(this);
    }
    if (Math.random() < 0.7 && this.kind !== 'cop') G.pickups.cash(this.pos.clone(), Math.floor(rand(10, 120)));
    else if (this.kind === 'cop' && Math.random() < 0.5) G.pickups.ammo(this.pos.clone(), this.weapon);
  }
  flee(from: THREE.Vector3, t: number) {
    if (this.state === 'fight' && this.kind !== 'ped') return;
    this.state = 'flee'; this.timer = t;
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z, l = Math.hypot(dx, dz) || 1;
    this.tx = this.pos.x + (dx / l) * 40 + rand(-10, 10); this.tz = this.pos.z + (dz / l) * 40 + rand(-10, 10);
    if (Math.random() < 0.3) audio.scream();
  }

  think(dt: number) {
    this.want.x = 0; this.want.z = 0; this.aiming = false;
    if (!this.alive || this.ragdolled || this.vehicle) return;
    this.fireCd -= dt; this.timer -= dt;
    const C = G.cheats; const P = G.player;
    if ((C.dance && this.kind !== 'cop') || (this.dancer && this.state === 'idle')) { this.pose = 'dance'; return; }
    if (this.pose === 'dance') this.pose = 'idle';
    // threat acquisition
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = rand(0.3, 0.6);
      if (this.kind === 'cop') {
        if (G.wanted >= 1 && P.alive) { this.target = P; this.state = 'fight'; }
        else if (this.target === P) { this.target = null; this.state = 'wander'; this.assignRoute(); }
      } else if (this.kind === 'gang') {
        if ((G.peds.gangAngry > 0 || C.riot) && P.alive && this.pos.distanceTo(P.pos) < 45) { this.target = P; this.state = 'fight'; }
        else if (this.state === 'fight' && G.peds.gangAngry <= 0) { this.state = 'idle'; this.target = null; }
      } else if (C.riot && this.state !== 'fight') {
        let best: Actor | null = null, bd = 400;
        for (const o of G.actors) { if (o === this || !o.alive || o.vehicle) continue; const d = o.pos.distanceToSquared(this.pos); if (d < bd) { bd = d; best = o; } }
        if (best) { this.target = best; this.state = 'fight'; this.timer = 15; if (C.pedsArmed && this.weapon === 'fists') this.setWeapon(pick(['pistol', 'smg', 'bat', 'shotgun'])); }
      }
      if (C.pedsArmed && this.kind === 'ped' && this.weapon === 'fists') this.setWeapon(pick(['pistol', 'smg', 'bat', 'shotgun', 'katana']));
    }
    switch (this.state) {
      case 'wander': {
        const dx = this.tx - this.pos.x, dz = this.tz - this.pos.z, d = Math.hypot(dx, dz);
        if (d < 1.2) this.nextCorner();
        this.move(dx, dz, this.walkSpeed, dt);
        break;
      }
      case 'beach': {
        const dx = this.tx - this.pos.x, dz = this.tz - this.pos.z, d = Math.hypot(dx, dz);
        if (d < 1.2) { if (this.timer <= 0) { this.pickBeach(); this.timer = rand(2, 10); } }
        else if (this.timer <= 0) this.move(dx, dz, this.walkSpeed * 0.8, dt);
        break;
      }
      case 'idle': {
        const dx = this.home.x - this.pos.x, dz = this.home.z - this.pos.z;
        if (dx * dx + dz * dz > 16) this.move(dx, dz, 1.5, dt);
        else { const p = P.pos; this.heading = damp1(this.heading, Math.atan2(p.x - this.pos.x, p.z - this.pos.z), dt); }
        break;
      }
      case 'flee': {
        const dx = this.tx - this.pos.x, dz = this.tz - this.pos.z;
        this.move(dx, dz, 6.2, dt);
        if (this.timer <= 0) { this.state = 'wander'; this.assignRoute(); }
        break;
      }
      case 'fight': this.fight(dt); break;
    }
  }
  private move(dx: number, dz: number, sp: number, dt: number) {
    const d = Math.hypot(dx, dz); if (d < 0.01) return;
    this.want.x = (dx / d) * sp; this.want.z = (dz / d) * sp;
    this.heading = damp1(this.heading, Math.atan2(dx, dz), dt);
  }
  private fight(dt: number) {
    const t = this.target;
    if (!t || !t.alive || t.removed || (this.kind === 'ped' && this.timer <= 0)) { this.target = null; this.state = this.kind === 'gang' ? 'idle' : 'wander'; this.assignRoute(); return; }
    const tp = t.vehicle ? t.vehicle.pos : t.pos;
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z, d = Math.hypot(dx, dz);
    const w = WMAP[this.weapon];
    const gun = w.kind === 'gun';
    if (gun && d < 28) {
      this.heading = damp1(this.heading, Math.atan2(dx, dz), dt * 2); this.aiming = true;
      if (d > 10) this.move(dx, dz, 1.2, dt);
      if (this.fireCd <= 0) {
        this.fireCd = (1 / w.rate) * (this.kind === 'cop' ? 1.6 : 2.2) * (w.auto ? 1 : 1.3);
        if (w.auto && Math.random() < 0.6) this.fireCd = 1 / w.rate; // short bursts
        const o = T1.copy(this.pos).setY(this.pos.y + 1.4);
        t.chest(T2);
        if (G.world.lineOfSight(o, T2)) {
          const dir = T2.sub(o).normalize();
          const miss = 0.04 + d * 0.004 + (t.isPlayer && t.vel.length() > 5 ? 0.05 : 0);
          dir.x += rand(-miss, miss); dir.y += rand(-miss, miss); dir.z += rand(-miss, miss); dir.normalize();
          G.combat.fire(this, { ...w, dmg: w.dmg * (t.isPlayer ? 0.45 : 1) }, o, dir);
        }
      }
    } else {
      // chase & punch / melee
      if (d > 1.3) this.move(dx, dz, this.kind === 'cop' ? 5.5 : 5, dt);
      else {
        this.heading = damp1(this.heading, Math.atan2(dx, dz), dt * 2);
        if (this.fireCd <= 0) { this.fireCd = 0.9; G.combat.melee(this, w.kind === 'melee' ? w : WMAP.fists); }
      }
      // arrests for low wanted levels
      if (this.kind === 'cop' && t.isPlayer && G.wanted < 2 && d < 1.8 && !t.vehicle && !t.ragdolled) {
        this.arrestT += dt; if (this.arrestT > 1.6) G.player.busted();
      } else this.arrestT = 0;
    }
  }
}

function damp1(a: number, b: number, dt: number) { return a + wrapAngle(b - a) * Math.min(1, dt * 8); }

/** Hovering police helicopter that follows and shoots the player. */
class HeliAI implements VAI {
  kind = 'police'; fireCd = 2; ang = rand(0, 6.28);
  update(v: Vehicle, dt: number) {
    const P = G.player; const pp = P.vehicle ? P.vehicle.pos : P.pos;
    this.ang += dt * 0.25;
    const leaving = G.wanted < 1;
    const tx = leaving ? v.pos.x + Math.sin(v.heading) * 100 : pp.x + Math.cos(this.ang) * 22, tz = leaving ? v.pos.z + Math.cos(v.heading) * 100 : pp.z + Math.sin(this.ang) * 22;
    const ty = pp.y + 26;
    const dx = tx - v.pos.x, dz = tz - v.pos.z, d = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    v.steer = clamp(wrapAngle(want - v.heading) * 1.5, -1, 1);
    v.throttle = clamp(d / 30, 0, 1) * (Math.abs(wrapAngle(want - v.heading)) < 1 ? 1 : 0.2);
    v.up = clamp((ty - v.pos.y) * 0.25, -1, 1);
    v.siren = !leaving;
    this.fireCd -= dt;
    if (!leaving && this.fireCd <= 0 && v.driver && P.alive) {
      this.fireCd = rand(0.15, 0.3);
      if (Math.random() < 0.08) this.fireCd = 3;
      const o = T1.copy(v.pos).setY(v.pos.y - 0.2); P.chest(T2);
      if (o.distanceTo(T2) < 70) {
        const dir = T2.sub(o).normalize(); dir.x += rand(-0.06, 0.06); dir.z += rand(-0.06, 0.06); dir.normalize();
        G.combat.fire(v.driver, { ...WMAP.smg, dmg: 5 }, o, dir, v);
      }
    }
  }
}

export class Peds {
  list: Npc[] = [];
  gangAngry = 0;
  private spawnT = 0; private dispatchT = 0; private seeT = 0;
  constructor() {}

  copNear(p: THREE.Vector3, r: number) {
    for (const a of G.actors) if (a.kind === 'cop' && a.alive && a.pos.distanceTo(p) < r) return true;
    return false;
  }
  panic(p: THREE.Vector3, r: number, source: Actor | null) {
    for (const n of this.list) {
      if (n === source || !n.alive) continue;
      if (n.pos.distanceToSquared(p) > r * r) continue;
      if (n.kind === 'ped' && n.state !== 'fight') n.flee(p, rand(6, 12));
      else if (n.kind === 'cop' && source?.isPlayer && G.wanted < 1 && n.pos.distanceTo(p) < 30) G.addWanted(1);
      else if (n.kind === 'gang' && source?.isPlayer && n.pos.distanceTo(p) < 20) this.gangAngry = 30;
    }
    for (const v of G.vehicles) if (v.ai instanceof Object && v.ai.kind === 'traffic' && v.pos.distanceToSquared(p) < r * r) (v.ai as any).panicT = 6;
  }

  spawnPed(near: THREE.Vector3) {
    for (let k = 0; k < 8; k++) {
      const a = rand(0, Math.PI * 2), r = rand(35, 85);
      let x = near.x + Math.cos(a) * r, z = near.z + Math.sin(a) * r;
      if (x > LAND && x < BEACH_X1 - 4 && Math.abs(z) < LAND - 5) {
        const look = randomLook(); if (Math.random() < 0.6) { look.shirt = look.skin; look.pattern = 'plain'; look.pants = pick([0xff2bd6, 0x00c0ff, 0xffe600, 0x39ff88, 0xff6a00]); }
        new Npc('ped', look, x, z); return;
      }
      const bx = Math.floor((x + 320) / 64), bz = Math.floor((z + 320) / 64);
      if (bx < 0 || bz < 0 || bx >= N || bz >= N) continue;
      const cx = blockCenter(bx), cz = blockCenter(bz);
      if (Math.random() < 0.5) { x = cx + (Math.random() < 0.5 ? -SW : SW); z = cz + rand(-SW, SW); } else { z = cz + (Math.random() < 0.5 ? -SW : SW); x = cx + rand(-SW, SW); }
      const zone = G.world.zones[bx][bz];
      const kind: ActorKind = zone === 'gang' ? 'gang' : zone === 'police' && Math.random() < 0.5 ? 'cop' : Math.random() < 0.04 ? 'cop' : 'ped';
      let look = kind === 'cop' ? copLook() : randomLook();
      if (kind === 'gang') { look.shirt = 0xffffff; look.pattern = 'plain'; look.pants = 0x2a3a6a; look.hairStyle = pick(['cap', 'bald', 'short']); look.hat = 0xff2020; look.glasses = true; }
      if (kind === 'gang') { x = cx + rand(-18, 18); z = cz + rand(-18, 18); }
      new Npc(kind, look, x, z); return;
    }
  }

  update(dt: number) {
    const P = G.player; const pp = P.vehicle ? P.vehicle.pos : P.pos;
    this.gangAngry -= dt;
    // despawn
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      if (n.removed) { this.list.splice(i, 1); continue; }
      if (n.vehicle) continue;
      if (n.inside) { if (!n.alive && n.deadTime > 25) { n.remove(); this.list.splice(i, 1); } continue; }
      if (G.world.interior) continue;
      const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z);
      if (d > 130 || (!n.alive && n.deadTime > 25) || n.pos.y < -30) { n.remove(); this.list.splice(i, 1); }
    }
    this.spawnT -= dt;
    const onFoot = this.list.filter((n) => !n.vehicle).length;
    if (!G.world.interior && this.spawnT <= 0 && onFoot < Math.round(G.density.peds * 30)) { this.spawnT = 0.15; this.spawnPed(pp); }
    for (const n of this.list) {
      if (!n.alive) n.deadTime += dt;
      const d2 = n.pos.distanceToSquared(pp);
      if (d2 > 90 * 90 && !n.vehicle) { if (Math.random() > 0.25) continue; } // LOD: update less often far away
      n.think(dt);
      n.updateBody(dt);
    }
    this.police(dt);
  }

  private police(dt: number) {
    const P = G.player; const pp = P.vehicle ? P.vehicle.pos : P.pos;
    // perception -> wanted decay
    this.seeT -= dt;
    if (this.seeT <= 0) {
      this.seeT = 0.5;
      let seen = false;
      const eye = T1.copy(pp).setY(pp.y + 1.5);
      for (const a of G.actors) {
        if (a.kind !== 'cop' || !a.alive) continue;
        const ap = a.vehicle ? a.vehicle.pos : a.pos;
        if (ap.distanceTo(pp) > 75) continue;
        if (a.vehicle?.flies || G.world.lineOfSight(T2.copy(ap).setY(ap.y + 1.6), eye)) { seen = true; break; }
      }
      if (seen) G.wantedSeen = 0; else G.wantedSeen += 0.5;
    }
    if (G.wanted > 0 && G.wantedSeen > 16) {
      G.wantedLose += dt;
      if (G.wantedLose > 7) { G.wantedLose = 0; G.wanted = Math.max(0, Math.ceil(G.wanted) - 1); if (G.wanted === 0) G.toast('Perdiste a la policía 😎'); }
    } else G.wantedLose = 0;
    if (G.cheats.neverWanted) G.wanted = 0;
    // dispatch
    this.dispatchT -= dt;
    const w = Math.ceil(G.wanted - 0.01);
    const cars = G.vehicles.filter((v) => v.ai?.kind === 'police' && !v.flies && !v.dead && v.driver?.alive).length;
    const helis = G.vehicles.filter((v) => v.def.id === 'policeheli' && !v.dead).length;
    const tanks = G.vehicles.filter((v) => v.ai?.kind === 'army' && !v.dead).length;
    if (this.dispatchT <= 0 && w > 0 && P.alive && !G.world.interior) {
      this.dispatchT = 3;
      const wantCars = [0, 1, 2, 3, 4, 4][w];
      if (cars < wantCars) G.traffic.spawnPolice(pp);
      else if (w >= 4 && helis < 1) this.spawnHeli(pp);
      else if (w >= 5 && tanks < 1) G.traffic.spawnPolice(pp, 'army');
    }
    // deploy cops from cars near an on-foot player; tanks shoot
    for (const v of G.vehicles) {
      if (!v.ai || v.dead) continue;
      if (v.ai.kind === 'police' && !v.flies && w > 0 && !P.vehicle && v.speed < 4) {
        const d = Math.hypot(v.pos.x - P.pos.x, v.pos.z - P.pos.z);
        if (d < 22) {
          const occ: Npc[] = [];
          if (v.driver) { const dr = v.driver as Npc; v.eject(dr, false); occ.push(dr); }
          for (const o of v.passengers as Npc[]) {
            o.vehicle = null; o.dude.setVisible(true);
            o.pos.set(v.pos.x - Math.cos(v.heading) * (v.def.wid / 2 + 0.9), v.pos.y + 0.1, v.pos.z + Math.sin(v.heading) * (v.def.wid / 2 + 0.9));
            o.dude.root.position.copy(o.pos); occ.push(o);
          }
          v.passengers = [];
          for (const o of occ) { o.target = P; o.state = 'fight'; }
          v.ai = null; v.siren = true; v.throttle = 0; v.handbrake = true;
        }
      }
      if (v.ai?.kind === 'army' && v.driver?.alive && w > 0) {
        const tankAny = v as Vehicle & { shotT?: number };
        tankAny.shotT = (tankAny.shotT ?? 3) - dt;
        const want = Math.atan2(pp.x - v.pos.x, pp.z - v.pos.z);
        v.turretYaw = v.turretYaw + wrapAngle(want - v.turretYaw) * Math.min(1, dt * 2);
        const d = Math.hypot(pp.x - v.pos.x, pp.z - v.pos.z);
        if (tankAny.shotT <= 0 && d < 70) {
          tankAny.shotT = 4.5;
          const o = new THREE.Vector3(v.pos.x + Math.sin(v.turretYaw) * 4.6, v.pos.y + 2.0, v.pos.z + Math.cos(v.turretYaw) * 4.6);
          const dir = new THREE.Vector3(pp.x - o.x, pp.y + 1 - o.y, pp.z - o.z).normalize();
          dir.x += rand(-0.05, 0.05); dir.z += rand(-0.05, 0.05);
          G.combat.launch('shell', o, dir.multiplyScalar(60), v.driver); audio.shot('tank', 0.7);
        }
      }
    }
  }
  private spawnHeli(pp: THREE.Vector3) {
    const a = rand(0, Math.PI * 2);
    const v = new Vehicle(VMAP.policeheli, pp.x + Math.cos(a) * 140, pp.z + Math.sin(a) * 140, a + Math.PI);
    v.pos.y = 45; v.ai = new HeliAI();
    const c = new Npc('cop', copLook(), v.pos.x, v.pos.z); c.setWeapon('smg'); v.enter(c);
    void roadPos;
  }
}
