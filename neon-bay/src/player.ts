import * as THREE from 'three';
import { G } from './ctx';
import { Actor } from './actor';
import { Dude, Look } from './dude';
import { WMAP, WEAPONS } from './weapons';
import { audio } from './audio';
import { clamp, rand, wrapAngle } from './util';
import type { Npc } from './npc';
import type { Vehicle } from './vehicle';

const O = new THREE.Vector3(), D = new THREE.Vector3(), A = new THREE.Vector3(), M = new THREE.Vector3(), T = new THREE.Vector3();

export const OUTFITS: { name: string; look: Look }[] = [
  { name: 'Turista Flamenco', look: { skin: 0xf1c27d, shirt: 0xff4fa0, pants: 0xf0f0f0, hair: 0x3a2010, pattern: 'hawaii', glasses: true, hairStyle: 'short', shoes: 0xffffff } },
  { name: 'Traje Neón', look: { skin: 0xffd9b8, shirt: 0x30e0ff, pants: 0x30e0ff, hair: 0x1a1010, pattern: 'suit', glasses: true, hairStyle: 'tall', shoes: 0xffffff } },
  { name: 'Socorrista', look: { skin: 0xc68642, shirt: 0xc68642, pants: 0xff2020, hair: 0xe8c060, pattern: 'plain', glasses: true, hairStyle: 'short', shoes: 0xc68642 } },
  { name: 'Rockero', look: { skin: 0xffe0c4, shirt: 0x111111, pants: 0x2a3a6a, hair: 0xff2bd6, pattern: 'plain', glasses: false, hairStyle: 'mohawk', shoes: 0x111111 } },
  { name: 'Patinador', look: { skin: 0x8d5524, shirt: 0xffe030, pants: 0x9d4dff, hair: 0x1a1010, pattern: 'stripes', glasses: false, hairStyle: 'cap', hat: 0x00c0ff, shoes: 0xff2bd6 } },
  { name: 'Agente', look: { skin: 0xf1c27d, shirt: 0x2a4aa0, pants: 0x1a2340, hair: 0x1a1010, pattern: 'cop', glasses: true, hairStyle: 'cap', hat: 0x1a2340, shoes: 0x111111 } },
  { name: 'Jefe del Puerto', look: { skin: 0x5c3a21, shirt: 0xffffff, pants: 0xffffff, hair: 0x1a1010, pattern: 'suit', glasses: true, hairStyle: 'bald', shoes: 0xff2bd6 } },
];

export class Player extends Actor {
  money = 5000;
  ammo: Record<string, number> = { fists: 0 };
  owned: string[] = ['fists'];
  outfit = 0;
  deathT = 0; bustedT = 0;
  jetpackOn = false;
  private jetMesh: THREE.Group;
  nitro = 100;
  private stepT = 0;

  constructor(x: number, z: number) {
    super('player', OUTFITS[0].look, x, z);
    this.jetMesh = this.makeJetpack();
    this.give('pistol', 60); this.give('bat', 0);
  }
  private makeJetpack() {
    const g = new THREE.Group();
    const m = new THREE.MeshLambertMaterial({ color: 0xc0c8d0 }), r = new THREE.MeshBasicMaterial({ color: 0xff2bd6 });
    for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 0.18), m); t.position.set(s * 0.13, 0.3, -0.26); g.add(t); const n = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.14), r); n.position.set(s * 0.13, 0.02, -0.26); g.add(n); }
    g.visible = false; this.dude.hips.add(g); return g;
  }
  give(id: string, ammo: number) {
    if (!this.owned.includes(id)) { this.owned.push(id); this.owned.sort((a, b) => WEAPONS.findIndex((w) => w.id === a) - WEAPONS.findIndex((w) => w.id === b)); }
    this.ammo[id] = Math.min((this.ammo[id] ?? 0) + ammo, WMAP[id].maxAmmo || 0);
  }
  giveAll() { for (const w of WEAPONS) this.give(w.id, w.maxAmmo); }
  cycle(dir: number) {
    const i = this.owned.indexOf(this.weapon);
    let n = i;
    for (let k = 0; k < this.owned.length; k++) {
      n = (n + dir + this.owned.length) % this.owned.length;
      const w = WMAP[this.owned[n]]; if (w.maxAmmo === 0 || (this.ammo[w.id] ?? 0) > 0 || G.cheats.infAmmo) break;
    }
    this.setWeapon(this.owned[n]); audio.beep();
  }
  setOutfit(i: number) {
    this.outfit = i;
    const keep = { pos: this.pos.clone(), heading: this.heading };
    const veh = this.vehicle; if (veh) veh.eject(this, false);
    this.dude.dispose();
    this.dude = new Dude(OUTFITS[i].look, G.scene);
    this.jetMesh = this.makeJetpack();
    this.pos.copy(keep.pos); this.heading = keep.heading; this.dude.root.position.copy(this.pos);
    this.setWeapon(this.weapon); this.applyCheats();
    if (veh) veh.enter(this);
  }
  applyCheats() {
    const C = G.cheats;
    const s = C.giant ? 3 : C.tiny ? 0.4 : 1;
    this.dude.setScale(s, C.bigHead ? 2.4 : 1); this.dude.resetConstraints();
    this.jetMesh.visible = C.jetpack;
    for (const a of G.actors) if (a !== this) { a.dude.setScale(a.dude.scale, C.bigHead ? 2.2 : 1); a.dude.resetConstraints(); }
  }
  flying() { return this.jetpackOn; }
  jumpSpeed() { return G.cheats.superJump ? 24 : G.cheats.giant ? 10 : 6.8; }
  onHurt() { if (G.cheats.god) this.hp = this.maxHp; }
  onDeath() {
    this.deathT = 0;
    G.big('¡K.O.!<small>Te despiertas en el hospital…</small>', '#ff2bd6', 3500);
  }
  busted() {
    if (this.bustedT > 0 || !this.alive) return;
    this.bustedT = 3.2; this.pose = 'surrender';
    G.big('¡ARRESTADO!<small>-$500 de fianza</small>', '#4aa0ff', 3200);
  }
  respawn(where: string) {
    const p = G.world.places[where];
    if (this.vehicle) this.vehicle.eject(this, false);
    if (this.dude.ragdoll) this.dude.endRagdoll();
    this.pos.set(p.x, G.world.groundAt(p.x, p.z, 5), p.z); this.vel.set(0, 0, 0);
    this.hp = this.maxHp; this.alive = true; this.pose = 'idle'; this.armor = 0;
    this.money = Math.max(0, this.money - 500);
    G.wanted = 0;
    for (const v of [...G.vehicles]) if (v.ai?.kind === 'police' || v.ai?.kind === 'army' || v.def.id === 'policeheli') v.remove();
    for (const a of [...G.actors]) if (a.kind === 'cop' && !a.vehicle) a.remove();
    this.dude.root.position.copy(this.pos);
  }

  teleport(x: number, z: number, y?: number) {
    if (this.vehicle) {
      const v = this.vehicle; v.pos.set(x, y ?? G.world.groundAt(x, z, 200), z); v.vel.set(0, 0, 0);
      if (v.flies) v.pos.y += 2;
    } else {
      if (this.dude.ragdoll) this.dude.endRagdoll();
      this.pos.set(x, y ?? G.world.groundAt(x, z, 200), z); this.vel.set(0, 0, 0); this.dude.root.position.copy(this.pos);
    }
  }

  /** door or vehicle the F key would use (whichever is closer) */
  interactTargets() {
    if (G.interiors.inside) return { door: null, v: null };
    let door = G.world.nearDoor(this.pos.x, this.pos.z);
    if (door && Math.abs(this.pos.y - G.world.groundAt(door.x, door.z, this.pos.y + 1)) > 2) door = null;
    let v = this.nearestVehicle();
    if (door && v) { const dd = Math.hypot(door.x - this.pos.x, door.z - this.pos.z), dv = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z) - v.def.len * 0.35; if (dv < dd) door = null; else v = null; }
    return { door, v };
  }

  nearestVehicle(): Vehicle | null {
    let best: Vehicle | null = null, bd = Infinity;
    for (const v of G.vehicles) {
      if (v.dead || v.removed) continue;
      const d = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z) - v.def.len / 2;
      if (d < 3.2 * Math.max(1, this.dude.scale) && Math.abs(v.pos.y - this.pos.y) < 3 && d < bd) { bd = d; best = v; }
    }
    return best;
  }

  update(dt: number) {
    const I = G.input, C = G.cheats;
    this.fireCd -= dt;
    if (C.god) { this.hp = this.maxHp; }
    if (!this.alive) {
      this.deathT += dt; this.updateBody(dt);
      if (this.deathT > 4) this.respawn('Hospital');
      return;
    }
    if (this.bustedT > 0) {
      this.bustedT -= dt; this.want.x = this.want.z = 0;
      if (this.vehicle) this.vehicle.eject(this, false);
      this.updateBody(dt);
      if (this.bustedT <= 0) this.respawn('Comisaría');
      return;
    }
    if (this.vehicle) { this.drive(dt); return; }
    // ragdoll toggle
    if (I.hit('ragdoll')) {
      if (this.ragdolled) { if (this.ragTime > 0.5) this.getUp(); }
      else { const f = Math.sin(this.heading), g = Math.cos(this.heading); this.ragdoll(f * 3, 3, g * 3); audio.scream(); }
    }
    if (this.ragdolled) { this.aiming = false; this.updateBody(dt); return; }
    // movement relative to camera
    const cam = G.cam; const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx;
    const mx = I.move.x, my = I.move.y; const mag = Math.min(1, Math.hypot(mx, my));
    let speed = (I.down('sprint') ? 7.8 : 4.4 * Math.max(0.35, mag));
    if (C.superSpeed) speed *= 3.2;
    if (C.giant) speed *= 1.8; if (C.tiny) speed *= 0.7;
    if (this.swimming) speed = 2.6;
    const jet = C.jetpack && !this.swimming && (I.down('jump') || (!this.onGround && this.jetpackOn));
    this.jetpackOn = jet && !this.onGround || (C.jetpack && I.down('jump'));
    if (this.jetpackOn) speed = Math.max(speed, 14);
    const wx = (fx * my + rx * mx) * speed * (mag > 0.05 ? 1 / Math.max(mag, 1) : 0), wz = (fz * my + rz * mx) * speed * (mag > 0.05 ? 1 / Math.max(mag, 1) : 0);
    this.want.x = wx; this.want.z = wz;
    const def = WMAP[this.weapon];
    const firing = I.down('fire') && !this.swimming;
    this.aiming = (firing || I.down('aim')) && def.kind !== 'melee';
    if (G.cam.fp || this.aiming || (firing && def.kind === 'melee')) this.heading += wrapAngle(cam.yaw - this.heading) * Math.min(1, dt * 20);
    else if (mag > 0.1) this.heading += wrapAngle(Math.atan2(wx, wz) - this.heading) * Math.min(1, dt * 12);
    if (I.hit('jump') && !C.jetpack) this.wantJump = true;
    if (this.jetpackOn) {
      const upv = I.down('jump') ? 9 : I.down('down') ? -9 : -0.5;
      this.vel.y += (upv - this.vel.y) * Math.min(1, dt * 4);
      if (Math.random() < 0.8) {
        const bx = this.pos.x - Math.sin(this.heading) * 0.3 * this.dude.scale, bz = this.pos.z - Math.cos(this.heading) * 0.3 * this.dude.scale;
        G.fx.fire(bx, this.pos.y + 0.8 * this.dude.scale, bz, 0.5, 0xff8a20); G.fx.fire(bx, this.pos.y + 0.8 * this.dude.scale, bz, 0.35, 0xff2bd6);
      }
      if (Math.random() < dt * 10) audio.jetpack();
    }
    if (I.hit('nextWeapon')) this.cycle(1);
    if (I.hit('prevWeapon')) this.cycle(-1);
    if (I.digit >= 1 && I.digit <= this.owned.length) { this.setWeapon(this.owned[I.digit - 1]); audio.beep(); }
    if (firing && this.fireCd <= 0) this.shoot(def);
    if (I.hit('enter')) {
      const IN = G.interiors; const spot = IN.nearSpot(this.pos.x, this.pos.z);
      const { door, v } = this.interactTargets();
      if (spot) spot.act();
      else if (door) IN.enter(door);
      else if (v) this.carjack(v);
    }
    // giant stomps
    if (C.giant && this.onGround && Math.hypot(this.vel.x, this.vel.z) > 2) {
      this.stepT -= dt;
      if (this.stepT <= 0) { this.stepT = 0.4; G.cam.shake(0.1); for (const a of G.actors) if (a !== this && !a.vehicle && a.pos.distanceTo(this.pos) < 2.5) a.hit(40, (a.pos.x - this.pos.x) * 4, 6, (a.pos.z - this.pos.z) * 4, this, true); }
    }
    this.updateBody(dt);
  }

  private aimDir(muzzle: THREE.Vector3, out: THREE.Vector3, range: number) {
    G.cam.aimRay(O, D);
    // aim assist: closest target to the crosshair
    let best: Actor | null = null, bc = G.input.isTouch ? 0.985 : 0.996;
    for (const a of G.actors) {
      if (a === this || !a.alive || a.vehicle) continue;
      a.chest(A); T.subVectors(A, O); const d = T.length(); if (d > range || d < 1) continue;
      const c = T.dot(D) / d; if (c > bc) { bc = c; best = a; }
    }
    if (best) best.chest(M);
    else { const h = G.combat.hitscan(O, D, 300, this, this.vehicle); M.copy(h.point); if (h.t > 299) M.copy(O).addScaledVector(D, 300); }
    return out.subVectors(M, muzzle).normalize();
  }

  shoot(def = WMAP[this.weapon], fromVehicle: Vehicle | null = null) {
    const C = G.cheats;
    if (def.maxAmmo > 0 && !C.infAmmo && (this.ammo[def.id] ?? 0) <= 0) {
      G.toast('Sin munición: cambia de arma (⟳ / rueda / E)'); this.fireCd = 0.6; return;
    }
    this.fireCd = 1 / def.rate;
    if (def.kind === 'melee') { G.cam.melee(); G.combat.melee(this, def); return; }
    const s = this.dude.scale;
    const muzzle = new THREE.Vector3();
    if (fromVehicle) muzzle.copy(fromVehicle.pos).setY(fromVehicle.pos.y + fromVehicle.def.hei + 0.4);
    else if (G.cam.fp) {
      // muzzle just in front-right-below the eye so tracers come from the viewmodel
      const c = G.camera; const r = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion), f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
      muzzle.copy(c.position).addScaledVector(r, 0.2).addScaledVector(u, -0.18).addScaledVector(f, 0.7);
    } else {
      const f = Math.sin(this.heading), g = Math.cos(this.heading);
      muzzle.set(this.pos.x + f * 0.6 * s - g * 0.3 * s, this.pos.y + 1.4 * s, this.pos.z + g * 0.6 * s + f * 0.3 * s);
    }
    const dir = this.aimDir(muzzle, new THREE.Vector3(), def.range);
    if (def.kind === 'grenade') { this.dude.punch(); }
    G.combat.fire(this, def, muzzle, dir, fromVehicle);
    if (def.maxAmmo > 0 && !C.infAmmo) this.ammo[def.id]--;
    if (def.kind === 'gun') { G.cam.shake(def.id === 'shotgun' || def.id === 'sniper' ? 0.12 : 0.03); G.cam.kick(def.id === 'shotgun' || def.id === 'sniper' || def.id === 'rocket' ? 0.12 : def.id === 'minigun' ? 0.015 : 0.04); }
  }

  private carjack(v: Vehicle) {
    const drv = v.driver as Npc | null;
    if (drv && !drv.isPlayer) {
      v.eject(drv, true);
      if (drv.alive) { if (drv.kind === 'cop') { G.addWanted(1); drv.onHurt(this); } else drv.flee(this.pos, 10); }
    }
    for (const p of [...v.passengers]) { p.vehicle = null; p.dude.root.visible = true; p.pos.set(v.pos.x + 2, v.pos.y, v.pos.z); }
    v.passengers = [];
    v.ai = null; v.siren = false;
    v.enter(this); v.persistent = false;
    G.toast(`${v.def.icon} ${v.def.name}`);
  }

  private drive(dt: number) {
    const I = G.input, C = G.cheats, v = this.vehicle!;
    if (v.dead) { v.eject(this, true); return; }
    v.throttle = I.move.y; v.steer = -I.move.x;
    if (!I.isTouch || Math.abs(I.move.x) > 0.05) void 0;
    v.handbrake = I.down('handbrake') && !v.flies;
    v.up = (I.down('up') ? 1 : 0) - (I.down('down') ? 1 : 0);
    if (v.flies) v.up = (I.down('up') || I.down('handbrake') ? 1 : 0) - (I.down('down') ? 1 : 0);
    // nitro
    const wantBoost = I.down('sprint');
    v.boost = wantBoost && (C.nitro || this.nitro > 0);
    if (v.boost && !C.nitro) this.nitro = Math.max(0, this.nitro - dt * 30); else this.nitro = Math.min(100, this.nitro + dt * 8);
    // flying cars cheat
    if (C.flyingCars && (v.kind === 'car' || v.kind === 'bike')) {
      if (I.down('up') && !v.flyMode) { v.flyMode = true; v.vel.y = 6; }
      if (v.flyMode) { v.up = (I.down('up') ? 1 : 0) - (I.down('down') ? 1 : 0); v.handbrake = false; }
    } else v.flyMode = false;
    if (I.hit('horn')) audio.horn();
    v.turretYaw = G.cam.yaw;
    // weapons from vehicles
    v.fire = I.down('fire');
    if (I.down('fire') && this.fireCd <= 0) {
      if (v.kind === 'tank') {
        this.fireCd = 1.1;
        const o = new THREE.Vector3(v.pos.x + Math.sin(v.turretYaw) * 4.8, v.pos.y + 2.0, v.pos.z + Math.cos(v.turretYaw) * 4.8);
        G.cam.aimRay(O, D);
        const dir = new THREE.Vector3(Math.sin(v.turretYaw), clamp(D.y + 0.05, -0.2, 0.5), Math.cos(v.turretYaw)).normalize();
        G.combat.launch('shell', o, dir.multiplyScalar(70), this); audio.shot('tank'); G.cam.shake(0.3);
        G.fx.smoke(o.x, o.y, o.z, 2, 0.6);
      } else if (v.kind === 'heli') {
        this.fireCd = 0.07;
        const o = new THREE.Vector3(v.pos.x + Math.sin(v.heading) * 3 + rand(-0.8, 0.8), v.pos.y + 0.8, v.pos.z + Math.cos(v.heading) * 3);
        G.combat.fire(this, { ...WMAP.minigun, spread: 0.03 }, o, this.aimDir(o, new THREE.Vector3(), 200), v);
      } else if (v.kind !== 'ufo') {
        const def = WMAP[this.weapon];
        if (def.kind === 'gun' || def.kind === 'rocket' || def.kind === 'grenade') this.shoot(def, v);
      }
    }
    if (I.hit('nextWeapon')) this.cycle(1);
    if (I.hit('enter')) {
      const sp = v.speed;
      v.eject(this, false);
      if (sp > 9) { this.ragdoll(v.vel.x * 0.8, 3, v.vel.z * 0.8); G.toast('¡Salto en marcha!'); }
      v.throttle = 0; v.steer = 0; v.boost = false; v.fire = false; v.flyMode = false; v.handbrake = true;
      return;
    }
    // sounds
    audio.engine(true, clamp(Math.abs(v.fwdSpeed) / v.def.maxSpeed + (v.flies ? 0.3 : 0), 0, 1), v.def.kind === 'heli' ? 'heli' : v.def.kind === 'bike' ? 'bike' : v.def.kind);
    this.pos.copy(v.pos);
    v.driver === this && v.driver.dude.animate(dt, v.def.kind === 'bike' ? 'bike' : 'sit', 0, false);
  }
}
