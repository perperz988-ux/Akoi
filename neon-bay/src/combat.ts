import * as THREE from 'three';
import { G } from './ctx';
import type { Actor } from './actor';
import type { Vehicle } from './vehicle';
import type { WeaponDef } from './weapons';
import { audio } from './audio';
import { rand } from './util';

interface Proj { kind: 'rocket' | 'grenade' | 'shell'; pos: THREE.Vector3; vel: THREE.Vector3; owner: Actor | null; life: number; mesh: THREE.Mesh }
export interface Hit { t: number; actor: Actor | null; vehicle: Vehicle | null; point: THREE.Vector3 }

const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), T3 = new THREE.Vector3(), T4 = new THREE.Vector3();
const rocketGeo = new THREE.BoxGeometry(0.18, 0.18, 0.7), grenGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2), shellGeo = new THREE.BoxGeometry(0.3, 0.3, 0.8);
const projMat = new THREE.MeshBasicMaterial({ color: 0xffd060 }), grenMat = new THREE.MeshLambertMaterial({ color: 0x3a5a2a });

/** distance from ray (o,d) to segment (a,b); returns [dist, tRay] */
function raySeg(o: THREE.Vector3, d: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): [number, number] {
  const u = T1.subVectors(b, a), w = T2.subVectors(o, a);
  const A = d.dot(d), B = d.dot(u), C = u.dot(u), D = d.dot(w), E = u.dot(w);
  const den = A * C - B * B; let s, t;
  if (den < 1e-6) { s = 0; t = C > 0 ? E / C : 0; } else { s = (B * E - C * D) / den; t = (A * E - B * D) / den; }
  t = Math.max(0, Math.min(1, t)); s = Math.max(0, (t * B - D) / A);
  const pr = T3.copy(o).addScaledVector(d, s); const ps = T4.copy(a).addScaledVector(u, t);
  return [pr.distanceTo(ps), s];
}
const SA = new THREE.Vector3(), SB = new THREE.Vector3();

export class Combat {
  projs: Proj[] = [];
  constructor(private scene: THREE.Scene) {}

  hitscan(o: THREE.Vector3, d: THREE.Vector3, range: number, shooter: Actor | null, ignoreVehicle: Vehicle | null = null): Hit {
    let best = G.world.raycast(o, d, range);
    let actor: Actor | null = null, vehicle: Vehicle | null = null;
    for (const a of G.actors) {
      if (a === shooter || a.vehicle || a.removed) continue;
      const dx = a.pos.x - o.x, dz = a.pos.z - o.z; if (dx * dx + dz * dz > (best + 3) * (best + 3)) continue;
      const sc = a.dude.scale;
      if (a.ragdolled) { a.dude.pelvis(SA); a.dude.headPos(SB); }
      else { SA.copy(a.pos).setY(a.pos.y + 0.2 * sc); SB.copy(a.pos).setY(a.pos.y + (1.6 + (a.dude.headScale - 1) * 0.4) * sc); }
      const [dist, t] = raySeg(o, d, SA, SB);
      if (dist < 0.38 * sc * (a.dude.headScale > 1.5 ? 1.3 : 1) && t < best) { best = t; actor = a; }
    }
    for (const v of G.vehicles) {
      if (v === ignoreVehicle || v.removed) continue;
      const dx = v.pos.x - o.x, dz = v.pos.z - o.z; if (dx * dx + dz * dz > (best + 8) * (best + 8)) continue;
      const t = rayVehicle(o, d, v);
      if (t >= 0 && t < best) { best = t; vehicle = v; actor = null; }
    }
    // a driver can be hit through the windows: treat vehicle hits on occupied cars as partially hitting the driver
    return { t: best, actor, vehicle, point: new THREE.Vector3().copy(o).addScaledVector(d, best) };
  }

  /** Fire a weapon. Caller handles cooldown and ammo. */
  fire(a: Actor, w: WeaponDef, origin: THREE.Vector3, dir: THREE.Vector3, ignoreVehicle: Vehicle | null = null) {
    const loud = a.isPlayer ? 1 : Math.max(0.05, 1 - origin.distanceTo(G.player.pos) / 90);
    if (w.kind === 'melee') return this.melee(a, w);
    if (w.kind === 'blaster') return this.blaster(a, w, origin, dir);
    audio.shot(w.sound, loud);
    G.fx.muzzle(origin);
    if (w.kind === 'rocket') { this.launch('rocket', origin, dir.clone().multiplyScalar(55), a); G.peds?.panic(origin, 40, a); return; }
    if (w.kind === 'grenade') { this.launch('grenade', origin, dir.clone().multiplyScalar(17).add(new THREE.Vector3(0, 5, 0)), a); return; }
    for (let p = 0; p < w.pellets; p++) {
      const d = dir.clone();
      if (w.spread > 0) { d.x += rand(-w.spread, w.spread); d.y += rand(-w.spread, w.spread) * 0.7; d.z += rand(-w.spread, w.spread); d.normalize(); }
      const h = this.hitscan(origin, d, w.range, a, ignoreVehicle);
      G.fx.tracer(origin, h.point, a.isPlayer ? 0xffe08a : 0xff8a8a);
      if (h.actor) {
        h.actor.hit(w.dmg, d.x * w.force, 1 + w.force * 0.2, d.z * w.force, a, w.id === 'sniper' || w.id === 'shotgun' && h.t < 8);
        G.fx.puff(h.point.x, h.point.y, h.point.z, 0xff3050);
      } else if (h.vehicle) {
        h.vehicle.damage(w.dmg * 0.9, a); G.fx.sparks(h.point.x, h.point.y, h.point.z, 4);
        if (h.vehicle.driver && !h.vehicle.driver.isPlayer && Math.random() < 0.25) h.vehicle.driver.hit(w.dmg * 0.6, 0, 0, 0, a);
        if (a.isPlayer && h.vehicle.driver) h.vehicle.lastHitBy = a;
      } else if (h.t < w.range) G.fx.sparks(h.point.x, h.point.y, h.point.z, 3, 0xffffff);
    }
    G.peds?.panic(origin, 35, a);
  }

  melee(a: Actor, w: WeaponDef) {
    a.dude.punch(); audio.swish();
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    const reach = w.range * a.dude.scale;
    const power = a.isPlayer && G.cheats.superPunch ? 6 : 1;
    let hitAny = false;
    for (const t of G.actors) {
      if (t === a || t.vehicle || t.removed) continue;
      const dx = t.pos.x - a.pos.x, dz = t.pos.z - a.pos.z, dy = t.pos.y - a.pos.y;
      const d = Math.hypot(dx, dz); if (d > reach + 0.4 || Math.abs(dy) > 1.6 * a.dude.scale) continue;
      if ((dx * fx + dz * fz) / (d || 1) < 0.35) continue;
      const big = w.force * power;
      t.hit(w.dmg * (power > 1 ? 4 : 1), fx * big, 2 + big * 0.35, fz * big, a, power > 1 || w.id !== 'fists' && Math.random() < 0.6);
      audio.punch(); hitAny = true; G.fx.puff(t.pos.x, t.pos.y + 1.3, t.pos.z, 0xffffff);
      if (a.isPlayer && G.cheats.explosivePunch) this.explode(T1.set(t.pos.x, t.pos.y + 1, t.pos.z).clone(), 4, 50, a, true);
    }
    for (const v of G.vehicles) {
      const dx = v.pos.x - a.pos.x, dz = v.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > v.def.len / 2 + reach || (dx * fx + dz * fz) / (d || 1) < 0.3) continue;
      v.damage(w.dmg * power * 0.5, a); hitAny = true;
      if (power > 1 || (a.isPlayer && G.cheats.explosivePunch)) { v.vel.x += fx * 25 / v.def.mass; v.vel.z += fz * 25 / v.def.mass; v.vel.y += 10 / v.def.mass; v.airborne = true; v.tumbleV += 4; }
      if (a.isPlayer && G.cheats.explosivePunch) this.explode(v.pos.clone().setY(v.pos.y + 1), 5, 60, a, true);
      break;
    }
    if (hitAny && a.isPlayer) G.cam.shake(0.08 * power);
  }

  blaster(a: Actor, w: WeaponDef, origin: THREE.Vector3, dir: THREE.Vector3) {
    audio.shot('blaster');
    for (let i = 0; i < 20; i++) G.fx.add.spawn(origin.x, origin.y, origin.z, dir.x * 30 + rand(-4, 4), dir.y * 30 + rand(-4, 4), dir.z * 30 + rand(-4, 4), 0.5, 0.5, 2, new THREE.Color(i % 2 ? 0x00f0ff : 0xff2bd6), 0.8, 0, 3);
    for (const t of G.actors) {
      if (t === a || t.vehicle || t.removed) continue;
      T2.subVectors(t.pos, origin); T2.y += 1; const d = T2.length();
      if (d > w.range || T2.dot(dir) / d < 0.75) continue;
      const f = w.force * (1 - d / w.range * 0.5);
      t.hit(w.dmg, dir.x * f, 6 + f * 0.4, dir.z * f, a, true);
    }
    for (const v of G.vehicles) {
      if (v === a.vehicle) continue;
      T2.subVectors(v.pos, origin); const d = T2.length();
      if (d > w.range || T2.dot(dir) / d < 0.7) continue;
      const f = 28 / Math.sqrt(v.def.mass);
      v.vel.x += dir.x * f; v.vel.z += dir.z * f; v.vel.y += 8 / Math.sqrt(v.def.mass); v.airborne = true; v.tumbleV += rand(-4, 4); v.damage(20, a);
    }
    G.peds?.panic(origin, 25, a);
  }

  launch(kind: Proj['kind'], pos: THREE.Vector3, vel: THREE.Vector3, owner: Actor | null) {
    const mesh = new THREE.Mesh(kind === 'grenade' ? grenGeo : kind === 'shell' ? shellGeo : rocketGeo, kind === 'grenade' ? grenMat : projMat);
    mesh.position.copy(pos); this.scene.add(mesh);
    this.projs.push({ kind, pos: pos.clone(), vel, owner, life: kind === 'grenade' ? 2.6 : 6, mesh });
  }

  explode(p: THREE.Vector3, r: number, dmg: number, owner: Actor | null, small = false) {
    G.fx.explosion(p, r);
    const dist = p.distanceTo(G.cam.camera.position);
    audio.explosion(Math.max(0.1, 1 - dist / 200) * (small ? 0.6 : 1));
    G.cam.shake(Math.max(0, 1 - dist / 60) * (small ? 0.4 : 1));
    for (const a of [...G.actors]) {
      T1.subVectors(a.pos, p); T1.y += 1; const d = T1.length();
      if (d > r * 1.4) continue;
      const k = 1 - d / (r * 1.4); T1.normalize();
      if (a.vehicle) { if (!a.vehicle.def.kind.match(/tank|ufo/)) a.hit(dmg * k * 0.4, 0, 0, 0, owner); continue; }
      a.hit(dmg * k, T1.x * 22 * k, 7 + 10 * k, T1.z * 22 * k, owner, true);
    }
    for (const v of G.vehicles) {
      T1.subVectors(v.pos, p); const d = T1.length();
      if (d > r * 1.5 || d < 0.01 && v.dead) continue;
      const k = 1 - d / (r * 1.5); T1.normalize();
      v.damage(dmg * k * 2.2, owner);
      if (!v.flies) { v.vel.x += T1.x * 14 * k / Math.sqrt(v.def.mass); v.vel.z += T1.z * 14 * k / Math.sqrt(v.def.mass); v.vel.y += 9 * k / Math.sqrt(v.def.mass); v.airborne = true; v.tumbleV += rand(-3, 3) * k; }
    }
    G.peds?.panic(p, 60, owner);
    if (owner?.isPlayer) G.addWanted(small ? 0.15 : 0.35);
  }

  update(dt: number) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i]; pr.life -= dt;
      const prev = T1.copy(pr.pos);
      if (pr.kind === 'grenade') pr.vel.y -= G.gravity * dt;
      else if (pr.kind === 'shell') pr.vel.y -= 2 * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos); pr.mesh.lookAt(T2.copy(pr.pos).add(pr.vel));
      if (pr.kind !== 'grenade' && Math.random() < 0.9) G.fx.smoke(pr.pos.x, pr.pos.y, pr.pos.z, 0.5, 0.5, 0xbbbbbb);
      let boom = pr.life <= 0;
      const g = G.world.groundAt(pr.pos.x, pr.pos.z, pr.pos.y + 0.5);
      if (pr.kind === 'grenade') {
        if (pr.pos.y < g + 0.1) { pr.pos.y = g + 0.1; pr.vel.y = Math.abs(pr.vel.y) * 0.4; pr.vel.x *= 0.7; pr.vel.z *= 0.7; }
        const col = { x: 0, z: 0, nx: 0, nz: 0 };
        if (G.world.collide(pr.pos.x, pr.pos.z, 0.15, pr.pos.y, 0.2, col)) { pr.pos.x += col.x; pr.pos.z += col.z; if (col.nx) pr.vel.x *= -0.5; if (col.nz) pr.vel.z *= -0.5; }
      } else {
        const step = T3.subVectors(pr.pos, prev); const len = step.length();
        if (len > 0) { step.divideScalar(len); if (G.world.raycast(prev, step, len) < len) boom = true; }
        if (pr.pos.y < g) boom = true;
        for (const a of G.actors) { if (a !== pr.owner && !a.vehicle && a.pos.distanceToSquared(pr.pos) < 2.2 && Math.abs(a.pos.y + 1 - pr.pos.y) < 1.5) boom = true; }
        for (const v of G.vehicles) { if (v.driver !== pr.owner && Math.hypot(v.pos.x - pr.pos.x, v.pos.z - pr.pos.z) < v.def.wid * 0.7 + 0.4 && pr.pos.y > v.pos.y - 0.5 && pr.pos.y < v.pos.y + v.def.hei + 0.5) boom = true; }
      }
      if (boom) {
        this.explode(pr.pos.clone(), pr.kind === 'shell' ? 9 : 7, pr.kind === 'shell' ? 220 : 160, pr.owner);
        this.scene.remove(pr.mesh); this.projs.splice(i, 1);
      }
    }
  }
}

function rayVehicle(o: THREE.Vector3, d: THREE.Vector3, v: Vehicle) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  // to local (x = lateral, z = forward)
  const ox = o.x - v.pos.x, oz = o.z - v.pos.z, oy = o.y - v.pos.y;
  const lox = ox * c - oz * s, loz = ox * s + oz * c;
  const ldx = d.x * c - d.z * s, ldz = d.x * s + d.z * c;
  const hw = v.def.wid / 2, hl = v.def.len / 2, top = v.def.hei + (v.def.style === 'monster' ? 1 : 0);
  const mins = [-hw, 0, -hl], maxs = [hw, top, hl], os = [lox, oy, loz], ds = [ldx, d.y, ldz];
  let tmin = 0, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-8) { if (os[i] < mins[i] || os[i] > maxs[i]) return -1; continue; }
    let t1 = (mins[i] - os[i]) / ds[i], t2 = (maxs[i] - os[i]) / ds[i];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return -1;
  }
  return tmin;
}
