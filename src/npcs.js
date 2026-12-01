import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './character.js';
import { Car, Boat, steerTo } from './vehicles.js';
import { heightAt, TOWN, ISLANDS } from './terrain.js';
import { angDiff, clamp } from './noise.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SKIN = [0xffffff, 0xf0d8c8, 0xd8b49a, 0xb08060, 0x8a6048, 0x6a4a38];
function outfit(team) {
  if (team === 'cop') return { top: 0x1c2c5a, bottom: 0x1a1f2a, shoes: 0x111111, skin: pick(SKIN) };
  if (team === 'guard') return { top: 0x1a1a1a, bottom: 0x202020, shoes: 0x111111, skin: pick(SKIN), hair: 0x222222 };
  if (team === 'gang') return { top: pick([0x9a1818, 0x6a0e0e, 0xb02a2a]), bottom: pick([0x1a1a1a, 0x3a3a3a]), skin: pick(SKIN), hair: 0x222222 };
  return { top: pick([0xffffff, 0xff9a8a, 0x8ad0ff, 0xffe08a, 0xa8f0b0, 0xe0a0ff, 0xffc890, 0x9aa8b8]), bottom: pick([0xffffff, 0xd8c8a8, 0x8a9ab0, 0x5a6a8a, 0xb8b0a0]), shoes: pick([0xffffff, 0x8a6a4a, 0x333333]), skin: pick(SKIN), hair: pick([0x4a3a2a, 0x222222, 0x8a6a3a, 0xaaaaaa]) };
}
const _v = new THREE.Vector3();

export class Npc {
  constructor(game, team, x, z, { weapon = null, y = null, hp = null, name = '' } = {}) {
    this.game = game; this.team = team; this.name = name;
    this.char = new Character(game.assets.human, outfit(team));
    game.scene.add(this.char.group);
    this.x = x; this.z = z; this.y = y ?? game.col.ground(x, z); this.yaw = Math.random() * 6.28; this.vy = 0;
    this.hp = hp ?? (team === 'civ' ? 40 : team === 'cop' ? 80 : 70);
    this.weapon = weapon; if (weapon) this.char.setWeapon(weapon, game.scene);
    this.state = team === 'civ' ? 'wander' : 'idle'; this.goal = null; this.fireT = 1 + Math.random(); this.dead = false; this.deadT = 0;
    this.vehicle = null; this.alert = team === 'cop'; this.strafe = Math.random() < 0.5 ? 1 : -1; this.thinkT = 0;
    this.aggro = team === 'gang' || team === 'guard' ? false : null;
  }
  get pos() { return new THREE.Vector3(this.x, this.y, this.z); }
  damage(n, fromPlayer = true) {
    if (this.dead) return;
    this.hp -= n; this.char.flinch = 0.25;
    if (this.team !== 'civ') this.aggro = true;
    if (this.hp <= 0) { this.dead = true; this.char.die(); this.game.onNpcKilled(this, fromPlayer); }
    else if (this.team === 'civ') this.state = 'flee';
  }
  dispose() { this.char.dispose(); }
}

export class NpcSystem {
  constructor(game) {
    this.game = game; this.list = []; this.cars = []; this.boats = [];
    this.wanted = 0; this.searchT = 0; this.seenT = 0; this.spawnT = 0; this.bustT = 0;
    this.civT = 0;
  }
  add(team, x, z, opts) { const n = new Npc(this.game, team, x, z, opts); this.list.push(n); return n; }
  remove(n) { n.dispose(); const i = this.list.indexOf(n); if (i >= 0) this.list.splice(i, 1); }
  clearTeam(team) { for (const n of [...this.list]) if (n.team === team) this.remove(n); }

  // ------------------------------------------------------------------ wanted level
  setWanted(n, reason) {
    const w = clamp(Math.max(n, 0), 0, 5);
    if (w > this.wanted) { this.game.hud.flashStars(); if (reason) this.game.hud.toast(reason); }
    this.wanted = w; this.searchT = 0;
    if (w === 0) this.clearPolice();
  }
  crime(level, reason) { if (this.game.missionNoCops) return; if (this.wanted < level) this.setWanted(level, reason); else if (level >= this.wanted && this.wanted < 5 && Math.random() < 0.15) this.setWanted(this.wanted + 1); }
  clearPolice() {
    for (const n of [...this.list]) if (n.team === 'cop') this.remove(n);
    for (const v of [...this.cars, ...this.boats]) if (v.police && v !== this.game.player.vehicle) this.game.removeVehicle(v);
    this.cars = this.cars.filter((v) => !v.police || v === this.game.player.vehicle); this.boats = this.boats.filter((v) => !v.police || v === this.game.player.vehicle);
  }

  spawnPolice() {
    const g = this.game, p = g.player;
    const copsAlive = this.list.filter((n) => n.team === 'cop' && !n.dead).length;
    const want = Math.min(10, this.wanted * 2);
    if (copsAlive >= want) return;
    const onWater = p.inBoat || p.swimming || heightAt(p.x, p.z) < -1;
    const inTown = p.x > TOWN.x0 - 60 && p.x < TOWN.x1 + 60 && p.z > TOWN.z0 - 20 && p.z < TOWN.z1 + 60;
    if (onWater || !inTown) {
      // police boat from a random direction in open water
      for (let tries = 0; tries < 12; tries++) {
        const a = Math.random() * Math.PI * 2, d = 160 + Math.random() * 60;
        const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
        if (heightAt(x, z) > -3) continue;
        const b = new Boat(g, { police: true, length: 10.5 }); b.place(x, z, a + Math.PI); b.team = 'cop'; b.siren = true;
        g.addVehicle(b); this.boats.push(b);
        const pilot = this.add('cop', x, z, { weapon: 'pistol' }); pilot.vehicle = b; pilot.seat = b.seatOffset(); pilot.pilot = true;
        const gunner = this.add('cop', x, z, { weapon: 'rifle' }); gunner.vehicle = b; gunner.seat = new THREE.Vector3(0, 0.3, b.L * 0.3);
        b.ai = { mode: 'chase' }; b.crew = [pilot, gunner];
        g.audio.siren(true);
        return;
      }
    } else {
      // police car on a road node out of sight
      const nodes = g.world.walkNodes.filter((n) => { const d = Math.hypot(n.x - p.x, n.z - p.z); return d > 90 && d < 200; });
      if (!nodes.length) return;
      const n = nodes[Math.floor(Math.random() * nodes.length)];
      const c = new Car(g, { police: true }); c.place(n.x - 8, n.z - 8, Math.atan2(p.x - n.x, p.z - n.z)); c.team = 'cop'; c.siren = true;
      g.addVehicle(c); this.cars.push(c);
      const d1 = this.add('cop', n.x, n.z, { weapon: 'pistol' }); d1.vehicle = c; d1.seat = c.seatOffset(); d1.pilot = true;
      const d2 = this.add('cop', n.x, n.z, { weapon: 'rifle' }); d2.vehicle = c; d2.seat = new THREE.Vector3(0.4, 0.4, 0.1);
      c.ai = { mode: 'chase' }; c.crew = [d1, d2];
      g.audio.siren(true);
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, p = g.player;
    // ambient civilians in town
    this.civT -= dt;
    if (this.civT <= 0) {
      this.civT = 1.2;
      const inTown = p.x > TOWN.x0 - 80 && p.x < TOWN.x1 + 80 && p.z > TOWN.z0 - 80 && p.z < TOWN.z1 + 80;
      const civs = this.list.filter((n) => n.team === 'civ');
      for (const c of civs) if (Math.hypot(c.x - p.x, c.z - p.z) > 170 || (c.dead && c.deadT > 20)) this.remove(c);
      if (inTown && civs.length < g.q.civilians) {
        const nodes = g.world.walkNodes.filter((n) => { const d = Math.hypot(n.x - p.x, n.z - p.z); return d > 30 && d < 120; });
        if (nodes.length) { const n = nodes[Math.floor(Math.random() * nodes.length)]; this.add('civ', n.x + (Math.random() - 0.5) * 6, n.z + (Math.random() - 0.5) * 6); }
      }
    }
    // police
    if (this.wanted > 0) {
      this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnT = 6; this.spawnPolice(); }
      let seen = false;
      for (const n of this.list) if (n.team === 'cop' && !n.dead && Math.hypot(n.x - p.x, n.z - p.z) < 110 && this.los(n, p)) { seen = true; break; }
      for (const v of [...this.cars, ...this.boats]) if (v.police && !v.dead && Math.hypot(v.x - p.x, v.z - p.z) < 90) seen = true;
      if (seen) this.searchT = 0; else this.searchT += dt;
      this.searching = !seen;
      if (this.searchT > 9 + this.wanted * 3) { this.setWanted(0); g.hud.toast('Has despistado a la policía'); g.audio.siren(false); }
    } else { this.searching = false; }
    // despawn far police vehicles
    for (const v of [...this.cars, ...this.boats]) if (v !== p.vehicle && (Math.hypot(v.x - p.x, v.z - p.z) > 450 || v.gone)) { for (const c of v.crew || []) this.remove(c); g.removeVehicle(v); this.cars = this.cars.filter((x) => x !== v); this.boats = this.boats.filter((x) => x !== v); }
    // police vehicle AI
    for (const v of [...this.cars, ...this.boats]) {
      if (!v.ai || v.dead || v === p.vehicle) continue;
      const pilot = v.crew?.[0];
      if (!pilot || pilot.dead || pilot.vehicle !== v) { v.ctl.throttle = 0; v.ctl.steer = 0; continue; }
      const tx = p.vehicle ? p.vehicle.x : p.x, tz = p.vehicle ? p.vehicle.z : p.z;
      const d = Math.hypot(tx - v.x, tz - v.z);
      if (v.kind === 'boat') {
        // circle the target at ~25 m so the gunner has a shot
        if (d < 35) { const a = Math.atan2(v.x - tx, v.z - tz) + 0.6; steerTo(v, tx + Math.sin(a) * 28, tz + Math.cos(a) * 28, 14, dt); }
        else steerTo(v, tx, tz, 26, dt);
      } else {
        if (d > 22 && !(p.vehicle == null && d < 30)) steerTo(v, tx, tz, 30, dt, false);
        else { v.ctl.throttle = v.speed > 1 ? -1 : 0; v.ctl.steer = 0; if (Math.abs(v.speed) < 1.5) for (const c of v.crew) if (c.vehicle === v) { c.vehicle = null; c.x = v.x + (Math.random() - 0.5) * 4; c.z = v.z + (Math.random() - 0.5) * 4; c.y = g.col.ground(c.x, c.z); } }
        // stuck? reverse
        v.stuckT = Math.abs(v.speed) < 1 && v.ctl.throttle > 0 ? (v.stuckT || 0) + dt : 0;
        if (v.stuckT > 1.5) { v.ctl.throttle = -1; v.ctl.steer = 1; if (v.stuckT > 3) v.stuckT = 0; }
      }
    }
    // busted: a cop next to you at 1 star while on foot
    if (this.wanted === 1 && !p.vehicle && p.alive) {
      const near = this.list.some((n) => n.team === 'cop' && !n.dead && !n.vehicle && Math.hypot(n.x - p.x, n.z - p.z) < 2.5);
      this.bustT = near ? this.bustT + dt : 0;
      if (this.bustT > 2.2) { this.bustT = 0; g.busted(); }
    }
    for (const n of [...this.list]) this.updateNpc(n, dt);
  }

  los(n, p) {
    const a = new THREE.Vector3(n.x, n.y + 1.6, n.z), b = new THREE.Vector3(p.x, p.y + 1.4, p.z);
    const d = a.distanceTo(b); const dir = b.clone().sub(a).normalize();
    if (this.game.col.raycast(a, dir, d) < d - 0.5) return false;
    for (let k = 0.25; k < 1; k += 0.25) { const q = a.clone().lerp(b, k); if (heightAt(q.x, q.z) > q.y) return false; }
    return true;
  }

  updateNpc(n, dt) {
    const g = this.game, p = g.player, ch = n.char;
    if (n.dead) {
      n.deadT += dt; ch.update(dt);
      if (n.vehicle) { const s = n.seat.clone().applyQuaternion(n.vehicle.group.quaternion); ch.group.position.copy(n.vehicle.pos).add(s); }
      if (n.deadT > 60 && Math.hypot(n.x - p.x, n.z - p.z) > 60) this.remove(n);
      return;
    }
    const dx = p.x - n.x, dz = p.z - n.z, dist = Math.hypot(dx, dz);
    // riding a vehicle
    if (n.vehicle) {
      const v = n.vehicle;
      if (v.dead && v.kind === 'car') { n.vehicle = null; }
      else {
        const s = n.seat.clone().applyQuaternion(v.group.quaternion);
        n.x = v.x + s.x; n.y = v.y + s.y; n.z = v.z + s.z;
        ch.group.position.set(n.x, n.y, n.z); ch.group.rotation.y = v.yaw; ch.speed = 0;
        ch.group.visible = v.kind === 'boat';
        ch.pose = 'normal';
        if (v.dead && v.kind === 'boat' && v.sink > 0.6) { n.damage(999, false); return; }
        if (!n.pilot && v.kind === 'boat' && dist < 70 && this.hostile(n) && p.alive) this.shoot(n, dt, dist);
        else ch.pose = 'normal';
        ch.update(dt);
        return;
      }
    }
    ch.group.visible = true;
    let mx = 0, mz = 0, speed = 0;
    const hostile = this.hostile(n) && p.alive;
    if (n.team === 'civ') {
      if (n.state === 'still') { speed = 0; n.yaw = Math.atan2(dx, dz); }
      else if (n.state === 'flee') {
        const d = Math.max(1, dist); mx = -dx / d; mz = -dz / d; speed = 5.2;
        if (dist > 70) n.state = 'wander';
      } else {
        if (!n.goal || Math.hypot(n.goal.x - n.x, n.goal.z - n.z) < 2) { const nodes = g.world.walkNodes; const k = nodes[Math.floor(Math.random() * nodes.length)]; n.goal = { x: k.x + (Math.random() - 0.5) * 10, z: k.z + (Math.random() - 0.5) * 10 }; if (Math.hypot(n.goal.x - n.x, n.goal.z - n.z) > 120) n.goal = { x: n.x + (Math.random() - 0.5) * 40, z: n.z + (Math.random() - 0.5) * 40 }; }
        const gx = n.goal.x - n.x, gz = n.goal.z - n.z, gd = Math.hypot(gx, gz) || 1; mx = gx / gd; mz = gz / gd; speed = 1.4;
      }
    } else if (hostile && dist < 90) {
      const seen = dist < 70 && this.los(n, p);
      if (seen) {
        // keep a fighting distance and strafe
        n.thinkT -= dt; if (n.thinkT <= 0) { n.thinkT = 1.5 + Math.random() * 2; n.strafe = -n.strafe; }
        const ideal = n.weapon === 'rifle' ? 22 : 14;
        const fwd = dist > ideal + 4 ? 1 : dist < ideal - 6 ? -1 : 0;
        const ux = dx / dist, uz = dz / dist;
        mx = ux * fwd + uz * n.strafe * 0.6; mz = uz * fwd - ux * n.strafe * 0.6; speed = fwd > 0 ? 4 : 2.2;
        this.shoot(n, dt, dist);
      } else { // chase to last known position
        const ux = dx / dist, uz = dz / dist; mx = ux; mz = uz; speed = 4.5; ch.pose = 'normal';
      }
    } else if (n.team === 'cop' && this.wanted > 0) {
      const ux = dx / Math.max(dist, 1), uz = dz / Math.max(dist, 1); mx = ux; mz = uz; speed = dist > 3 ? 4.6 : 0; ch.pose = 'normal';
    } else {
      ch.pose = 'normal';
      // patrol idle: notice the player
      const range = 28 * (1 - 0.5 * g.atm.night) * (p.swimming ? 0.4 : 1) * (p.vehicle ? 1.4 : 1);
      if ((n.team === 'gang' || n.team === 'guard') && dist < range && this.los(n, p)) { n.aggro = true; this.alertGroup(n.team, n); }
    }
    // move
    if (speed > 0) {
      const len = Math.hypot(mx, mz) || 1; mx /= len; mz /= len;
      let nx = n.x + mx * speed * dt, nz = n.z + mz * speed * dt;
      const r = g.col.resolve(nx, nz, 0.35, n.y, 1.7); nx = r.x; nz = r.z;
      const gy = g.col.ground(nx, nz, n.y);
      if (gy < -1.0 || gy > n.y + 0.8) { nx = n.x; nz = n.z; n.goal = null; } // don't walk into the sea / up walls
      n.x = nx; n.z = nz;
      if (ch.pose !== 'aim') n.yaw += angDiff(n.yaw, Math.atan2(mx, mz)) * Math.min(1, dt * 8);
    }
    const gy = g.col.ground(n.x, n.z, n.y);
    if (n.y > gy + 0.05) { n.vy -= 20 * dt; n.y = Math.max(gy, n.y + n.vy * dt); } else { n.y = gy; n.vy = 0; }
    if (ch.pose === 'aim') n.yaw = Math.atan2(dx, dz);
    ch.speed = speed;
    ch.group.position.set(n.x, n.y, n.z); ch.group.rotation.y = n.yaw;
    ch.update(dt);
  }
  hostile(n) {
    if (n.team === 'cop') return this.wanted >= 2 || (this.wanted === 1 && n.aggro === true);
    if (n.team === 'gang' || n.team === 'guard') return n.aggro === true;
    return false;
  }
  alertGroup(team, src) { for (const o of this.list) if (o.team === team && !o.dead && !o.aggro && Math.hypot(o.x - src.x, o.z - src.z) < 60) { o.aggro = true; o.fireT = 1.2 + Math.random() * 1.5; } }
  shoot(n, dt, dist) {
    const g = this.game, p = g.player, ch = n.char;
    ch.pose = 'aim';
    const head = new THREE.Vector3(n.x, n.y + 1.45, n.z);
    const tgt = new THREE.Vector3(p.x, p.y + 1.1, p.z); if (p.vehicle) tgt.set(p.vehicle.x, p.vehicle.y + 0.9, p.vehicle.z);
    ch.aimDir.copy(tgt).sub(head).normalize();
    n.fireT -= dt;
    if (n.fireT > 0) return;
    const rifle = n.weapon === 'rifle';
    n.fireT = rifle ? 0.18 + Math.random() * 0.25 : 0.55 + Math.random() * 0.6;
    if (rifle && Math.random() < 0.15) n.fireT = 1.2;
    const m = ch.muzzle();
    g.fx.muzzle(m); g.audio.gun(m, rifle ? 'rifle' : 'pistol', 0.6);
    const moving = Math.hypot(p.vx || 0, p.vz || 0) > 3 || (p.vehicle && Math.abs(p.vehicle.speed) > 8);
    let chance = (n.team === 'guard' ? 0.3 : 0.28) * (1 - dist / 90) * (moving ? 0.5 : 1) * (p.swimming ? 0.5 : 1) * g.difficulty;
    if (p.crouch) chance *= 0.7;
    const hit = Math.random() < chance;
    const end = tgt.clone().add(hit ? new THREE.Vector3() : new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.3) * 2, (Math.random() - 0.5) * 3));
    g.fx.tracer(m, end);
    if (hit) {
      if (p.vehicle) p.vehicle.damage(rifle ? 4 : 3, 'npc');
      else g.player.hurt(rifle ? 7 : 9, n);
    } else if (Math.random() < 0.3) g.audio.whiz(end);
  }
  /** Ray test against NPC capsules; returns {npc, t}. */
  raycast(o, d, maxD, ignoreTeam) {
    let best = null, bt = maxD;
    for (const n of this.list) {
      if (n.dead || n.team === ignoreTeam) continue;
      const cx = n.x - o.x, cz = n.z - o.z;
      const t = cx * d.x + cz * d.z; const tt = t / Math.max(1e-6, d.x * d.x + d.z * d.z);
      if (tt < 0 || tt > bt) continue;
      const px = o.x + d.x * tt - n.x, pz = o.z + d.z * tt - n.z;
      if (px * px + pz * pz > 0.45 * 0.45) continue;
      const y = o.y + d.y * tt; const base = n.y + (n.char.pose === 'dead' ? 0 : 0);
      if (y < base - 0.1 || y > base + 1.85) continue;
      bt = tt; best = { npc: n, t: tt, head: y > base + 1.5 };
    }
    return best;
  }
}

/** Flamingo flocks + parrots + the samba dancer at the beach bar. */
export class Ambient {
  constructor(game) {
    this.game = game; this.birds = [];
    const A = game.assets;
    const mk = (gltf, scale, x, z, h, r, sp) => {
      const m = SkeletonUtils.clone(gltf.scene); m.scale.setScalar(scale);
      m.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
      const mixer = new THREE.AnimationMixer(m); mixer.clipAction(gltf.animations[0]).setDuration(1.2 + Math.random() * 0.3).play();
      game.scene.add(m); this.birds.push({ m, mixer, cx: x, cz: z, h, r, sp, a: Math.random() * 6.28 });
    };
    for (let i = 0; i < 7; i++) mk(A.flamingo, 0.035, 300, -100, 30 + i * 1.5, 120 + i * 6, 0.12);
    for (let i = 0; i < 5; i++) mk(A.flamingo, 0.035, -560, 350, 26 + i, 90 + i * 5, -0.14);
    for (let i = 0; i < 4; i++) mk(A.parrot, 0.03, 560, 430, 14 + i * 2, 30 + i * 4, 0.3);
    for (let i = 0; i < 3; i++) mk(A.parrot, 0.03, 40, -150, 30 + i * 2, 60 + i * 5, -0.25);
    // dancer
    const bar = game.world.poi.bar;
    if (bar && A.michelle) {
      const d = SkeletonUtils.clone(A.michelle.scene); d.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
      d.position.set(bar.x + 2, bar.y, bar.z + 1); d.rotation.y = Math.PI / 2;
      const mixer = new THREE.AnimationMixer(d); mixer.clipAction(A.michelle.animations.find((a) => a.name === 'SambaDance') || A.michelle.animations[0]).play();
      game.scene.add(d); this.dancer = { d, mixer };
    }
  }
  update(dt) {
    const cam = this.game.cam.camera.position;
    for (const b of this.birds) {
      b.a += b.sp * dt * (60 / b.r);
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r * 0.7, y = b.h + Math.sin(b.a * 3) * 2;
      b.m.position.set(x, y, z);
      const tx = b.cx + Math.cos(b.a + 0.05 * Math.sign(b.sp)) * b.r, tz = b.cz + Math.sin(b.a + 0.05 * Math.sign(b.sp)) * b.r * 0.7;
      b.m.rotation.y = Math.atan2(tx - x, tz - z);
      if (b.m.position.distanceTo(cam) < 400) b.mixer.update(dt);
    }
    if (this.dancer && this.dancer.d.position.distanceTo(cam) < 120) this.dancer.mixer.update(dt);
  }
}
export { ISLANDS };
