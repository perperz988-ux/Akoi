import * as THREE from 'three';
import { Character } from './character.js';
import { heightAt } from './terrain.js';
import { angDiff, clamp } from './noise.js';
import { waveHeight } from './water.js';

export const WEAPONS = {
  fists: { name: 'Puños', rate: 0.4 },
  pistol: { name: 'Pistola 9mm', dmg: 34, rate: 0.26, range: 80, spread: 0.008 },
  rifle: { name: 'Rifle de asalto', dmg: 27, rate: 0.1, range: 140, spread: 0.014 },
};

export class Player {
  constructor(game) {
    this.game = game;
    this.char = new Character(game.assets.human, { top: 0x4a6aa8, bottom: 0x3a4a70 });
    game.scene.add(this.char.group);
    this.x = 0; this.y = 5; this.z = 0; this.yaw = 0; this.vx = 0; this.vz = 0; this.vy = 0;
    this.health = 100; this.armor = 0; this.alive = true;
    this.ammo = { pistol: 60, rifle: 0 }; this.weapon = 'pistol'; this.owned = new Set(['fists', 'pistol']);
    this.vehicle = null; this.swimming = false; this.crouch = false; this.fireT = 0; this.hurtT = 0; this.regenT = 0;
    this.onGround = true; this.money = 500;
    this.setWeapon('pistol');
  }
  get inBoat() { return this.vehicle?.kind === 'boat'; }
  get pos() { return new THREE.Vector3(this.x, this.y, this.z); }
  teleport(x, z, yaw = 0, y = null) {
    if (this.vehicle) this.leaveVehicle(true);
    this.x = x; this.z = z; this.yaw = yaw; this.y = y ?? this.game.col.ground(x, z, 999); this.vx = this.vz = this.vy = 0;
    this.char.group.position.set(this.x, this.y, this.z);
  }
  setWeapon(w) { this.weapon = w; this.char.setWeapon(w === 'fists' ? null : w, this.game.scene); }
  give(w, ammo) { this.owned.add(w); this.ammo[w] = (this.ammo[w] || 0) + ammo; this.setWeapon(w); }
  cycleWeapon() {
    const order = ['fists', 'pistol', 'rifle'].filter((w) => this.owned.has(w));
    this.setWeapon(order[(order.indexOf(this.weapon) + 1) % order.length]);
    this.game.hud.toast(WEAPONS[this.weapon].name);
  }
  hurt(n, src) {
    if (!this.alive || this.game.god) return;
    if (this.armor > 0) { const a = Math.min(this.armor, n * 0.7); this.armor -= a; n -= a; }
    this.health -= n; this.hurtT = 0.4; this.regenT = 6; this.char.flinch = 0.2;
    this.game.hud.damageFlash(src ? Math.atan2(src.x - this.x, src.z - this.z) : null);
    if (this.health <= 0) { this.health = 0; this.die(); }
  }
  die() {
    if (!this.alive) return; this.alive = false;
    if (this.vehicle) this.leaveVehicle(true);
    this.char.die(); this.game.onPlayerDeath();
  }
  revive() { this.alive = true; this.health = 100; this.char.pose = 'normal'; this.char.pivot.rotation.x = 0; for (const a of Object.values(this.char.actions)) a.paused = false; this.char.current = null; this.char.play('Idle', 0); }

  // ------------------------------------------------------------------ vehicles
  nearestVehicle() {
    let best = null, bd = 1e9;
    for (const v of this.game.vehicles) {
      if (v.dead) continue;
      const r = v.kind === 'boat' ? v.L * 0.6 + 1.5 : 3.6;
      const d = Math.hypot(v.x - this.x, v.z - this.z);
      if (d < r && d < bd) { bd = d; best = v; }
    }
    return best;
  }
  enterVehicle(v) {
    const g = this.game;
    const drv = g.npcs.list.find((n) => n.vehicle === v && n.pilot && !n.dead);
    if (drv) { drv.vehicle = null; drv.x = v.x + 2; drv.z = v.z; drv.y = g.col.ground(drv.x, drv.z); drv.pilot = false; if (drv.team === 'civ') drv.state = 'flee'; else drv.aggro = true; }
    if (v.police) g.npcs.crime(Math.max(2, g.npcs.wanted), 'Robo de vehículo policial');
    else if (drv && drv.team === 'civ') g.npcs.crime(1, 'Robo de vehículo');
    this.vehicle = v; v.driver = this; this.swimming = false;
    g.audio.door(); g.hud.toast(v.kind === 'boat' ? 'Lancha: ↑ acelerar, ↓ marcha atrás' : 'Coche: ↑ acelerar, ↓ frenar');
    g.onEnterVehicle?.(v);
  }
  leaveVehicle(force = false) {
    const v = this.vehicle; if (!v) return;
    if (!force && Math.abs(v.speed) > 6 && v.kind === 'car') return;
    v.driver = null; v.ctl.throttle = 0; v.ctl.steer = 0; v.ctl.brake = 1;
    this.vehicle = null;
    const g = this.game;
    // find the best spot to step out: platform/land nearby, else water beside the vehicle
    let best = null;
    const right = new THREE.Vector3(-Math.cos(v.yaw), 0, Math.sin(v.yaw));
    for (const r of [1.6, 2.5, 4, 5.5, 7, 9]) for (let k = 0; k < 24; k++) { const a = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 12);
      const dir = right.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      const x = v.x + dir.x * (r + (v.kind === 'boat' ? v.Bm * 0.5 : 0.6)), z = v.z + dir.z * (r + (v.kind === 'boat' ? v.Bm * 0.5 : 0.6));
      const gy = g.col.ground(x, z, v.y + 3, 3);
      if (gy > -0.5 && !g.col.resolve(x, z, 0.35, gy, 1.7).hit) { best = { x, z, y: gy }; break; }
    }
    if (!best) { const x = v.x + right.x * (v.kind === 'boat' ? v.Bm : 2), z = v.z + right.z * (v.kind === 'boat' ? v.Bm : 2); best = { x, z, y: Math.max(g.col.ground(x, z), -1.2) }; }
    this.x = best.x; this.z = best.z; this.y = best.y; this.vx = this.vz = this.vy = 0; this.yaw = v.yaw;
    this.char.pose = 'normal'; this.char.group.visible = true;
    g.audio.door();
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, inp = g.input, ch = this.char;
    this.fireT -= dt; this.hurtT -= dt;
    if (!this.alive) { ch.update(dt); return; }
    // regeneration up to 60
    this.regenT -= dt; if (this.regenT <= 0 && this.health < 60) this.health = Math.min(60, this.health + dt * 3);
    if (inp.consume('weapon')) this.cycleWeapon();
    if (this.vehicle) return this.updateVehicle(dt);
    if (inp.consume('enter')) { const v = this.nearestVehicle(); if (v) { this.enterVehicle(v); return; } }
    // movement relative to camera
    const camYaw = g.cam.yaw;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -fz, rz = fx;
    const mvx = inp.move.x, mvy = inp.move.y;
    let wx = fx * mvy + rx * mvx, wz = fz * mvy + rz * mvx;
    const mag = Math.min(1, Math.hypot(mvx, mvy));
    const aiming = inp.aiming && this.weapon !== 'fists' && !this.swimming;
    if (inp.consume('jump') && this.onGround && !this.swimming) { this.vy = 5.2; this.onGround = false; this.crouch = false; }
    const sprint = inp.held.sprint && !aiming;
    let speed = this.swimming ? (sprint ? 2.6 : 1.7) * mag : aiming ? 2.0 * mag : mag < 0.6 ? 1.6 * mag / 0.6 : sprint ? 6.6 : 4.4 * mag;
    const len = Math.hypot(wx, wz) || 1; const tvx = (wx / len) * speed, tvz = (wz / len) * speed;
    const acc = this.onGround || this.swimming ? 12 : 2;
    this.vx += (tvx - this.vx) * Math.min(1, acc * dt); this.vz += (tvz - this.vz) * Math.min(1, acc * dt);
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    const r = g.col.resolve(nx, nz, 0.38, this.y, 1.75); nx = r.x; nz = r.z;
    // step limits
    const step = this.swimming ? 1.8 : 0.75;
    const gy = g.col.ground(nx, nz, this.y, step);
    if (gy > this.y + step + 0.05) { nx = this.x; nz = this.z; }
    this.x = nx; this.z = nz;
    // vertical
    const ground = g.col.ground(this.x, this.z, this.y, step);
    const waterY = waveHeight(this.x, this.z, g.ocean.time) * 0.6 - 1.25;
    if (ground < waterY - 0.1 && this.y <= waterY + 0.3) {
      if (!this.swimming) { this.swimming = true; g.fx.splash(new THREE.Vector3(this.x, 0.2, this.z), 8); g.audio.splash(this.pos); }
      this.y += (waterY - this.y) * Math.min(1, dt * 6); this.vy = 0; this.onGround = false;
    } else {
      if (this.swimming && ground > this.y) { this.y = ground; this.vy = 0; } // climb out onto a dock / swim platform
      this.swimming = false;
      this.vy -= 20 * dt; this.y += this.vy * dt;
      if (this.y <= ground) { if (this.vy < -14) this.hurt((-this.vy - 14) * 6); this.y = ground; this.vy = 0; this.onGround = true; } else this.onGround = this.y - ground < 0.05;
      if (this.y > ground + 0.4) this.onGround = false;
    }
    // facing
    const moving = Math.hypot(this.vx, this.vz) > 0.3;
    if (aiming) this.yaw += angDiff(this.yaw, camYaw) * Math.min(1, dt * 18);
    else if (moving) this.yaw += angDiff(this.yaw, Math.atan2(this.vx, this.vz)) * Math.min(1, dt * 10);
    ch.pose = this.swimming ? 'swim' : aiming ? 'aim' : 'normal';
    ch.speed = Math.hypot(this.vx, this.vz);
    ch.group.position.set(this.x, this.y, this.z); ch.group.rotation.y = this.yaw; ch.group.visible = true;
    if (aiming || inp.held.fire) ch.aimDir.copy(g.cam.aimDirection());
    // shooting on foot (holding fire without aim => quick-fire with assist)
    if (inp.held.fire && this.weapon !== 'fists' && !this.swimming) {
      if (!aiming) { this.yaw += angDiff(this.yaw, camYaw) * Math.min(1, dt * 20); ch.pose = 'aim'; }
      this.tryFire();
    }
    ch.update(dt);
  }

  updateVehicle(dt) {
    const g = this.game, inp = g.input, v = this.vehicle, ch = this.char;
    if (inp.consume('enter')) { this.leaveVehicle(); if (!this.vehicle) return; }
    if (v.dead && v.kind === 'boat' && v.sink > 0.4) { this.leaveVehicle(true); return; }
    if (!v.dead) {
      v.ctl.throttle = clamp(inp.move.y * 1.4, -1, 1); v.ctl.steer = clamp(inp.move.x * 1.2, -1, 1); v.ctl.brake = inp.held.brake ? 1 : 0;
      if (Math.abs(inp.move.y) < 0.15) v.ctl.throttle = 0;
    }
    const s = v.seatOffset().applyQuaternion(v.group.quaternion);
    this.x = v.x + s.x; this.y = v.y + s.y; this.z = v.z + s.z; this.yaw = v.yaw;
    ch.group.position.set(this.x, this.y, this.z); ch.group.quaternion.copy(v.group.quaternion);
    ch.group.visible = v.kind === 'boat';
    ch.pose = 'normal'; ch.speed = 0;
    if (inp.held.fire && this.weapon !== 'fists') { ch.aimDir.copy(g.cam.aimDirection()); this.tryFire(true); }
    ch.update(dt);
    ch.group.rotation.set(0, v.yaw, 0);
  }

  // ------------------------------------------------------------------ combat
  tryFire(fromVehicle = false) {
    const g = this.game, w = WEAPONS[this.weapon];
    if (this.fireT > 0) return;
    if ((this.ammo[this.weapon] || 0) <= 0) { if (g.input.consume('fire')) { g.audio.click(); g.hud.toast('Sin munición'); } return; }
    this.fireT = w.rate; this.ammo[this.weapon]--;
    const cam = g.cam.camera;
    const o = cam.position.clone();
    let d = g.cam.aimDirection();
    // aim assist: snap to the most centred hostile inside a cone
    const assist = g.input.touchMode || fromVehicle ? 0.17 : 0.05;
    let best = null, bs = assist;
    const consider = (pos, obj) => { const to = pos.clone().sub(o); const dist = to.length(); if (dist > w.range || dist < 1) return; to.normalize(); const ang = Math.acos(clamp(to.dot(d), -1, 1)); if (ang < bs) { bs = ang; best = { pos, obj }; } };
    for (const n of g.npcs.list) if (!n.dead && (n.team !== 'civ' || g.input.aiming) && (g.npcs.hostile(n) || n.team === 'gang' || n.team === 'guard' || g.input.aiming)) consider(new THREE.Vector3(n.x, n.y + 1.25, n.z), n);
    for (const v of g.vehicles) if (!v.dead && v !== this.vehicle && (v.team === 'cop' || v.team === 'enemy')) consider(new THREE.Vector3(v.x, v.y + 0.8, v.z), v);
    if (best) d = best.pos.clone().sub(o).normalize();
    d.x += (Math.random() - 0.5) * w.spread; d.y += (Math.random() - 0.5) * w.spread; d.z += (Math.random() - 0.5) * w.spread; d.normalize();
    // start the ray at the player's depth so we can't hit things behind us
    const toP = this.pos.add(new THREE.Vector3(0, 1.4, 0)).sub(o).dot(d);
    o.addScaledVector(d, Math.max(0, toP - 0.5));
    // hits
    let tHit = w.range, hit = null;
    const nh = g.npcs.raycast(o, d, tHit, null); if (nh) { tHit = nh.t; hit = { kind: 'npc', npc: nh.npc, head: nh.head }; }
    for (const v of g.vehicles) {
      if (v === this.vehicle || v.dead && v.kind === 'boat') continue;
      const c = new THREE.Vector3(v.x, v.y + 0.7, v.z); const rad = v.kind === 'boat' ? v.L * 0.42 : 2.1;
      const t = c.clone().sub(o).dot(d); if (t < 0 || t > tHit) continue;
      const pt = o.clone().addScaledVector(d, t); if (pt.distanceTo(c) < rad * 0.65) { tHit = t; hit = { kind: 'veh', v }; }
    }
    const wt = g.col.raycast(o, d, tHit); if (wt < tHit) { tHit = wt; hit = { kind: 'wall' }; }
    for (let t = 2; t < tHit; t += 2) { const p = o.clone().addScaledVector(d, t); if (p.y < heightAt(p.x, p.z)) { tHit = t; hit = { kind: 'ground' }; break; } if (p.y < 0 && o.y > 0) { tHit = t; hit = { kind: 'water' }; break; } }
    const end = o.clone().addScaledVector(d, tHit);
    const muz = this.char.weapon && this.char.weapon.visible ? this.char.muzzle() : this.pos.add(new THREE.Vector3(0, 1.4, 0));
    g.fx.muzzle(muz); g.fx.tracer(muz, end); g.audio.gun(muz, this.weapon, 1);
    g.cam.kick(this.weapon === 'rifle' ? 0.004 : 0.012);
    if (hit?.kind === 'npc') { hit.npc.damage(w.dmg * (hit.head ? 2.5 : 1), true); g.fx.impact(end, 'blood'); g.hud.hitmarker(hit.npc.dead); }
    else if (hit?.kind === 'veh') { hit.v.damage(w.dmg * 0.5, 'player'); g.fx.impact(end, 'spark'); g.hud.hitmarker(false); if (hit.v.team === 'cop') g.npcs.crime(2, 'Disparos contra la policía'); }
    else if (hit?.kind === 'water') g.fx.splash(end, 3, 0.4);
    else if (hit) g.fx.impact(end, 'spark');
    g.onPlayerShot(end);
  }
}
