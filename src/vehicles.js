import * as THREE from 'three';
import { hullGeometry } from './hull.js';
import { waveHeight } from './water.js';
import { heightAt } from './terrain.js';
import { clamp, angDiff } from './noise.js';
import * as TX from './textures.js';

const paint = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04 });
const M = {
  rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.2, metalness: 1 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1218, roughness: 0.05, metalness: 0.3, clearcoat: 1, transparent: true, opacity: 0.88 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 1 }),
  black: new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.5, metalness: 0.3 }),
  white: new THREE.MeshPhysicalMaterial({ color: 0xf5f5f2, roughness: 0.3, clearcoat: 0.7 }),
  seat: new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.7 }),
  head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d8, emissiveIntensity: 0.4, toneMapped: false }),
  burnt: new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 1 }),
};

// ============================================================================ base
class Vehicle {
  constructor(game, kind) {
    this.game = game; this.kind = kind; this.group = new THREE.Group();
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.vel = new THREE.Vector2(); // world xz
    this.speed = 0; this.health = 100; this.maxHealth = 100; this.dead = false; this.driver = null; this.ai = null; this.team = 'civ';
    this.ctl = { throttle: 0, steer: 0, brake: 0 };
    this.sink = 0; this.burnT = 0;
    game.scene.add(this.group);
  }
  get pos() { return new THREE.Vector3(this.x, this.y, this.z); }
  get forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  place(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; this.vel.set(0, 0); this.speed = 0; this.sync(); }
  damage(n, src) {
    if (this.dead) return; this.health -= n;
    if (this.health <= 0) this.explode(src);
  }
  explode(src) {
    if (this.dead) return; this.dead = true; this.health = 0;
    const p = this.pos.add(new THREE.Vector3(0, 1, 0));
    this.game.fx.explosion(p); this.game.audio.boom(p);
    this.group.traverse((o) => { if (o.isMesh && o.material !== M.glass) o.material = M.burnt; });
    this.game.onExplosion(p, 7, 120, src, this);
  }
  sync() {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(0, 0, 0); this.group.rotateY(this.yaw); this.group.rotateX(this.pitch); this.group.rotateZ(this.roll);
  }
  dispose() { this.group.removeFromParent(); }
}

// ============================================================================ car
export class Car extends Vehicle {
  constructor(game, { color = 0xc81e2a, police = false } = {}) {
    super(game, 'car');
    this.police = police; this.maxHealth = this.health = police ? 160 : 110;
    this.L = 4.6; this.W = 1.86; this.wheelBase = 2.7;
    this.build(police ? 0xf2f2f2 : color);
    this.steerA = 0; this.wheelSpin = 0; this.vy = 0; this.siren = false;
  }
  build(color) {
    const g = this.group, body = paint(color); this.bodyMat = body;
    const prof = new THREE.Shape();
    const pts = [[-2.3, 0.32], [-2.38, 0.62], [-2.32, 0.86], [-2.05, 0.98], [1.05, 1.0], [1.9, 0.86], [2.3, 0.72], [2.38, 0.5], [2.3, 0.32]];
    prof.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) prof.lineTo(p[0], p[1]); prof.closePath();
    const bw = this.W - 0.16;
    const bg = new THREE.ExtrudeGeometry(prof, { depth: bw, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 4, curveSegments: 4 });
    bg.translate(0, 0, -bw / 2); bg.rotateY(-Math.PI / 2);
    const bm = new THREE.Mesh(bg, body); bm.castShadow = true; bm.receiveShadow = true; g.add(bm);
    // greenhouse
    const cab = new THREE.Shape(); const cp = [[-1.75, 0.98], [-0.85, 1.4], [0.35, 1.43], [1.12, 0.99]];
    cab.moveTo(cp[0][0], cp[0][1]); for (const p of cp.slice(1)) cab.lineTo(p[0], p[1]); cab.closePath();
    const cw = this.W - 0.42;
    const cg = new THREE.ExtrudeGeometry(cab, { depth: cw, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3 });
    cg.translate(0, 0, -cw / 2); cg.rotateY(-Math.PI / 2);
    const cm = new THREE.Mesh(cg, M.glass); cm.castShadow = true; g.add(cm);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.02, 0.06, 1.05), body); roof.position.set(0, 1.45, 0.25); roof.castShadow = true; g.add(roof);
    // lights & grille
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), M.head); hl.position.set(s * 0.62, 0.72, 2.37); g.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.05), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 0.4, toneMapped: false }));
      tl.position.set(s * 0.6, 0.82, -2.38); g.add(tl); (this.tails ||= []).push(tl.material);
    }
    const gr = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.05), M.black); gr.position.set(0, 0.5, 2.4); g.add(gr);
    // wheels
    this.wheels = [];
    const tg = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 20).rotateZ(Math.PI / 2), rg = new THREE.CylinderGeometry(0.23, 0.23, 0.27, 12).rotateZ(Math.PI / 2);
    for (const [x, z] of [[-0.84, 1.42], [0.84, 1.42], [-0.84, -1.3], [0.84, -1.3]]) {
      const w = new THREE.Group(); w.position.set(x, 0.35, z);
      const spin = new THREE.Group(); w.add(spin);
      const t = new THREE.Mesh(tg, M.rubber); t.castShadow = true; spin.add(t); spin.add(new THREE.Mesh(rg, M.rim));
      for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.03), M.rim); sp.rotation.x = k * Math.PI / 2.5; sp.position.x = x > 0 ? 0.1 : -0.1; spin.add(sp); }
      g.add(w); this.wheels.push({ w, spin, front: z > 0 });
    }
    if (this.police) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(this.W + 0.02, 0.38, 2.2), new THREE.MeshPhysicalMaterial({ color: 0x0c1a3a, metalness: 0.5, roughness: 0.3, clearcoat: 1 }));
      door.position.set(0, 0.62, 0); g.add(door);
      const bar = new THREE.Group(); bar.position.set(0, 1.52, 0.2); g.add(bar);
      this.lbR = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff0000, emissiveIntensity: 0, toneMapped: false });
      this.lbB = new THREE.MeshStandardMaterial({ color: 0x000030, emissive: 0x2050ff, emissiveIntensity: 0, toneMapped: false });
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.25), this.lbR); a.position.x = -0.3; bar.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.25), this.lbB); b.position.x = 0.3; bar.add(b);
    }
  }
  seatOffset() { return new THREE.Vector3(-0.4, 0.4, 0.1); }
  update(dt) {
    const c = this.ctl, game = this.game;
    if (this.dead) { this.burnT += dt; if (Math.random() < dt * 6) game.fx.spawn('smoke', this.pos.add(new THREE.Vector3(0, 1.2, 0)), { size: 1.5, grow: 4, life: 3, opacity: 0.5, vel: new THREE.Vector3(0, 2.5, 0) }); c.throttle = 0; }
    const fwd = this.forward, right = new THREE.Vector3(fwd.z, 0, -fwd.x);
    let vF = this.vel.x * fwd.x + this.vel.y * fwd.z, vR = this.vel.x * right.x + this.vel.y * right.z;
    const onGround = this.y <= this.groundY + 0.05;
    const inWater = this.groundY < -0.9 && this.y < 0.2;
    if (onGround && !inWater && !this.dead) {
      const max = this.police ? 46 : 44;
      if (c.throttle > 0) vF += c.throttle * (vF < 0 ? 22 : 11 * (1 - Math.max(0, vF) / max)) * dt;
      if (c.throttle < 0) vF += c.throttle * (vF > 0.5 ? 20 : 7) * dt;
      if (vF < -9) vF = -9;
      const hb = c.brake > 0.5;
      if (hb) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt);
      vF -= vF * (0.12 + (c.throttle === 0 ? 0.25 : 0)) * dt;
      const grip = hb ? 2.0 : 9;
      vR -= vR * Math.min(1, grip * dt);
      // steering
      const maxSteer = 0.55 * (1 - Math.min(0.65, Math.abs(vF) / 60));
      this.steerA += (c.steer * maxSteer - this.steerA) * Math.min(1, dt * 8);
      this.yaw -= (vF / this.wheelBase) * Math.tan(this.steerA) * dt * (hb ? 1.4 : 1);
    } else if (inWater) { vF *= 1 - dt * 2; vR *= 1 - dt * 2; if (!this.dead) { this.drownT = (this.drownT || 0) + dt; if (this.drownT > 2.5) { this.health = 0; this.dead = true; game.onVehicleDrowned(this); } } }
    this.vel.set(fwd.x * vF + right.x * vR, fwd.z * vF + right.z * vR);
    this.speed = vF;
    let nx = this.x + this.vel.x * dt, nz = this.z + this.vel.y * dt;
    // collisions at two circles (front / back)
    const col = game.col; let hit = false;
    for (const off of [1.35, -1.35]) {
      const cx = nx + fwd.x * off, cz = nz + fwd.z * off;
      const r = col.resolve(cx, cz, 1.0, this.y + 0.3, 1.2);
      if (r.hit) { nx += r.x - cx; nz += r.z - cz; hit = true; }
    }
    if (hit) {
      const imp = Math.abs(this.speed);
      if (imp > 6) { this.damage(imp * 0.9); game.audio.crash(this.pos, imp); game.cam.shake(Math.min(1, imp / 25)); }
      this.vel.multiplyScalar(0.35);
    }
    this.x = nx; this.z = nz;
    // ground follow
    const gy = col.ground(this.x, this.z, this.y + 0.6, 0.9); this.groundY = gy;
    if (this.y > gy + 0.05) { this.vy -= 22 * dt; this.y += this.vy * dt; if (this.y <= gy) { if (this.vy < -8) { this.damage(-this.vy * 2); game.cam.shake(0.4); } this.y = gy; this.vy = 0; } }
    else { this.y = gy; this.vy = 0; }
    if (inWater) { this.sink = Math.min(1.6, this.sink + dt * 0.5); this.y = Math.max(gy, -this.sink); }
    // body orientation from terrain
    const hf = col.ground(this.x + fwd.x * 1.4, this.z + fwd.z * 1.4, this.y + 0.8, 1.0), hb2 = col.ground(this.x - fwd.x * 1.4, this.z - fwd.z * 1.4, this.y + 0.8, 1.0);
    const hl = col.ground(this.x - right.x * 0.9, this.z - right.z * 0.9, this.y + 0.8, 1.0), hr = col.ground(this.x + right.x * 0.9, this.z + right.z * 0.9, this.y + 0.8, 1.0);
    const tp = -Math.atan2(hf - hb2, 2.8), tr = Math.atan2(hr - hl, 1.8);
    this.pitch += (clamp(tp, -0.5, 0.5) - this.pitch) * Math.min(1, dt * 10);
    this.roll += (clamp(tr, -0.4, 0.4) + clamp(-vR * 0.01, -0.05, 0.05) - this.roll) * Math.min(1, dt * 10);
    this.sync();
    // wheels
    this.wheelSpin += vF * dt / 0.35;
    for (const w of this.wheels) { w.spin.rotation.x = this.wheelSpin; if (w.front) w.w.rotation.y = -this.steerA; }
    const braking = c.throttle < 0 && vF > 0.5 || c.brake > 0.5;
    for (const m of this.tails) m.emissiveIntensity = braking ? 3 : 0.5 + this.game.atm.night;
    if (this.police) { const on = this.siren; const ph = Math.floor(game.time * 8) % 2; this.lbR.emissiveIntensity = on && ph ? 6 : 0; this.lbB.emissiveIntensity = on && !ph ? 6 : 0; }
    M.head.emissiveIntensity = 0.3 + this.game.atm.night * 4;
  }
}

// ============================================================================ boat
export class Boat extends Vehicle {
  constructor(game, { color = 0x0e4a7a, police = false, length = 9.5 } = {}) {
    super(game, 'boat');
    this.police = police; this.L = length; this.Bm = length * 0.31; this.D = 1.15;
    this.maxHealth = this.health = police ? 180 : 140;
    this.build(color);
    this.heave = 0; this.wakeT = 0; this.siren = false;
  }
  build(color) {
    const g = this.group; const L = this.L, B = this.Bm, D = this.D;
    const { hull, deck } = hullGeometry(L, B, D, { top: this.police ? 0x15233a : 0xf5f5f3, stripe: this.police ? 0xf2f2f2 : color, bottom: this.police ? 0x0b1220 : 0x1c2730, stripeY: [-0.42, -0.26] });
    const hm = new THREE.Mesh(hull, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide }));
    hm.castShadow = hm.receiveShadow = true; g.add(hm);
    const dm = new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ map: TX.woodTex(), roughness: 0.6 })); dm.receiveShadow = true; g.add(dm);
    this.hullMesh = hm;
    const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
    // center console + windshield
    const consoleZ = this.police ? 0.2 : -0.2;
    add(new THREE.BoxGeometry(1.2, 1.0, 1.2), M.white, 0, 0.55, consoleZ);
    add(new THREE.BoxGeometry(1.3, 0.55, 0.04), M.glass, 0, 1.3, consoleZ + 0.55, -0.45);
    add(new THREE.TorusGeometry(0.18, 0.025, 6, 16), M.black, 0, 1.15, consoleZ - 0.55, -0.6);
    // seats
    add(new THREE.BoxGeometry(1.6, 0.45, 0.7), M.seat, 0, 0.3, consoleZ - 1.5);
    add(new THREE.BoxGeometry(1.6, 0.5, 0.15), M.seat, 0, 0.6, consoleZ - 1.85);
    add(new THREE.BoxGeometry(B * 0.7, 0.4, 1.0), M.seat, 0, 0.25, L * 0.3);
    // rails
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.04, L * 0.55), M.chrome, s * B * 0.42, 0.55, L * 0.12);
    // twin outboards
    for (const s of [-0.45, 0.45]) {
      const o = add(new THREE.BoxGeometry(0.45, 1.1, 0.6), M.black, s * B * 0.5, 0.1, -L / 2 - 0.25);
      add(new THREE.BoxGeometry(0.12, 0.8, 0.3), M.black, s * B * 0.5, -0.75, -L / 2 - 0.25);
      void o;
    }
    if (this.police) {
      add(new THREE.BoxGeometry(1.6, 0.08, 1.6), M.white, 0, 2.0, consoleZ); // T-top
      for (const s of [-0.7, 0.7]) add(new THREE.BoxGeometry(0.06, 1.0, 0.06), M.chrome, s, 1.5, consoleZ);
      this.lbR = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff0000, emissiveIntensity: 0, toneMapped: false });
      this.lbB = new THREE.MeshStandardMaterial({ color: 0x000030, emissive: 0x2050ff, emissiveIntensity: 0, toneMapped: false });
      add(new THREE.BoxGeometry(0.5, 0.14, 0.25), this.lbR, -0.3, 2.12, consoleZ); add(new THREE.BoxGeometry(0.5, 0.14, 0.25), this.lbB, 0.3, 2.12, consoleZ);
      const txt = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), new THREE.MeshBasicMaterial({ map: TX.signTex('POLICÍA', '#ffffff', 'rgba(0,0,0,0)', 'bold 80px Arial'), transparent: true }));
      txt.position.set(B * 0.5 + 0.01, -0.25, 0.8); txt.rotation.y = Math.PI / 2; g.add(txt);
      const t2 = txt.clone(); t2.position.x = -B * 0.5 - 0.01; t2.rotation.y = -Math.PI / 2; g.add(t2);
    }
    this.consoleZ = consoleZ;
    // nav lights
    const nl = (c, x) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), new THREE.MeshBasicMaterial({ color: c, toneMapped: false })); m.position.set(x, 0.6, L * 0.38); g.add(m); };
    nl(0xff2020, -B * 0.38); nl(0x20ff40, B * 0.38);
  }
  seatOffset() { return new THREE.Vector3(0, 0.25, this.consoleZ - 0.95); }
  passengerOffset() { return new THREE.Vector3(0.5, 0.3, this.consoleZ - 1.5); }
  update(dt) {
    const c = this.ctl, game = this.game, t = game.ocean.time;
    const fwd = this.forward, right = new THREE.Vector3(fwd.z, 0, -fwd.x);
    let vF = this.vel.x * fwd.x + this.vel.y * fwd.z, vR = this.vel.x * right.x + this.vel.y * right.z;
    if (this.dead) {
      c.throttle = 0; c.steer = 0; this.sink += dt * 0.35;
      if (Math.random() < dt * 5 && this.sink < 2) game.fx.spawn('smoke', this.pos.add(new THREE.Vector3(0, 1, 0)), { size: 1.5, grow: 4, life: 3, opacity: 0.5, vel: new THREE.Vector3(0, 2.5, 0) });
    }
    const max = this.police ? 25 : 27;
    if (c.throttle > 0) vF += c.throttle * 9 * (1 - Math.max(0, vF) / max) * dt;
    if (c.throttle < 0) vF += c.throttle * (vF > 0 ? 7 : 3.5) * dt;
    if (vF < -6) vF = -6;
    if (c.brake > 0.5) vF -= vF * 1.2 * dt;
    vF -= vF * (0.18 + (c.throttle === 0 ? 0.25 : 0)) * dt;
    vR -= vR * Math.min(1, 2.6 * dt);
    const turn = c.steer * (0.25 + 0.75 * Math.min(1, Math.abs(vF) / 7)) * 0.85 * Math.sign(vF || 1);
    this.yaw -= turn * dt;
    vR += turn * vF * 0.08 * dt * 10;
    // grounding: shallow water / beach
    const ahead = heightAt(this.x + fwd.x * this.L * 0.45, this.z + fwd.z * this.L * 0.45), here = heightAt(this.x, this.z);
    if (here > -0.6 || ahead > -0.4) {
      if (Math.abs(vF) > 7 && !this.dead) { this.damage(Math.abs(vF) * 1.2); game.cam.shake(0.5); game.audio.crash(this.pos, Math.abs(vF)); }
      if (ahead > -0.4 && vF > 0) vF *= Math.max(0, 1 - dt * 6);
      if (here > -0.6) { vF *= 1 - dt * 3; const n = new THREE.Vector3(heightAt(this.x - 2, this.z) - heightAt(this.x + 2, this.z), 0, heightAt(this.x, this.z - 2) - heightAt(this.x, this.z + 2)).normalize(); vF += 0; this.x += n.x * dt * 2; this.z += n.z * dt * 2; }
    }
    this.vel.set(fwd.x * vF + right.x * vR, fwd.z * vF + right.z * vR);
    this.speed = vF;
    let nx = this.x + this.vel.x * dt, nz = this.z + this.vel.y * dt;
    let hit = false;
    for (const off of [this.L * 0.32, 0, -this.L * 0.32]) {
      const cx = nx + fwd.x * off, cz = nz + fwd.z * off;
      const r = game.col.resolve(cx, cz, this.Bm * 0.45, -0.5, 1.6);
      if (r.hit) { nx += r.x - cx; nz += r.z - cz; hit = true; }
    }
    if (hit) { const imp = Math.abs(vF); if (imp > 6) { this.damage(imp * 0.8); game.audio.crash(this.pos, imp); game.cam.shake(0.4); } this.vel.multiplyScalar(0.4); }
    this.x = nx; this.z = nz;
    // buoyancy on the swell
    const hc = waveHeight(this.x, this.z, t), hf = waveHeight(this.x + fwd.x * this.L * 0.4, this.z + fwd.z * this.L * 0.4, t), hb = waveHeight(this.x - fwd.x * this.L * 0.4, this.z - fwd.z * this.L * 0.4, t);
    const hl = waveHeight(this.x - right.x * this.Bm * 0.5, this.z - right.z * this.Bm * 0.5, t), hr = waveHeight(this.x + right.x * this.Bm * 0.5, this.z + right.z * this.Bm * 0.5, t);
    const plane = clamp(Math.abs(vF) / 14, 0, 1);
    const targetY = hc + 0.42 + plane * 0.25 - this.sink;
    if (!isFinite(this.y) || Math.abs(this.y - targetY) > 3) this.y = targetY;
    this.y += (targetY - this.y) * Math.min(1, dt * 7);
    const bowUp = vF > 0 ? Math.sin(Math.min(1, vF / 10) * Math.PI) * 0.09 + plane * 0.03 : 0;
    const tp = -Math.atan2(hf - hb, this.L * 0.8) * 0.9 - bowUp;
    const tr = Math.atan2(hr - hl, this.Bm) * 0.8 + c.steer * plane * 0.12 * Math.sign(vF);
    this.pitch += (tp - this.pitch) * Math.min(1, dt * 4); this.roll += (tr - this.roll) * Math.min(1, dt * 4);
    if (this.dead) { this.pitch += dt * 0.05; }
    this.sync();
    // wake & spray
    this.wakeT -= dt;
    if (Math.abs(vF) > 2 && this.wakeT <= 0 && this.sink < 0.5) {
      this.wakeT = 0.045;
      const st = this.pos.addScaledVector(fwd, -this.L * 0.5);
      game.fx.foamAt(st.x + (Math.random() - 0.5) * 0.8, st.z + (Math.random() - 0.5) * 0.8, 1.6, 5 + Math.abs(vF) * 0.3, 4.5);
      for (const s of [-1, 1]) { const p = this.pos.addScaledVector(fwd, this.L * 0.1).addScaledVector(right, s * this.Bm * 0.55); game.fx.foamAt(p.x, p.z, 0.8, 3.5, 3); }
      if (Math.abs(vF) > 12 && Math.random() < 0.5) { const bp = this.pos.addScaledVector(fwd, this.L * 0.2).addScaledVector(right, (Math.random() < 0.5 ? -1 : 1) * this.Bm * 0.5); bp.y = 0.3; game.fx.spawn('splash', bp, { size: 0.6, grow: 3, life: 0.7, opacity: 0.6, vel: right.clone().multiplyScalar((bp.x - this.x) * right.x + (bp.z - this.z) * right.z > 0 ? 3 : -3).add(new THREE.Vector3(0, 2.5, 0)), gravity: 9 }); }
    }
    if (this.police) { const ph = Math.floor(game.time * 8) % 2; this.lbR.emissiveIntensity = this.siren && ph ? 6 : 0; this.lbB.emissiveIntensity = this.siren && !ph ? 6 : 0; }
    if (this.sink > 3.5) this.gone = true;
  }
}

// ============================================================================ simple AI pilot
export function steerTo(v, tx, tz, speedWanted, dt, avoidLand = true) {
  const dx = tx - v.x, dz = tz - v.z; let want = Math.atan2(dx, dz);
  if (avoidLand && v.kind === 'boat') {
    // probe ahead for land and bend the course
    for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      const a = want + off; let clear = true;
      for (const d of [12, 25, 40]) if (heightAt(v.x + Math.sin(a) * d, v.z + Math.cos(a) * d) > -1.2) { clear = false; break; }
      if (clear) { want = a; break; }
    }
  }
  const da = angDiff(v.yaw, want);
  v.ctl.steer = clamp(-da * 2, -1, 1);
  const dist = Math.hypot(dx, dz);
  const sw = Math.min(speedWanted, dist * 0.6 + 2);
  v.ctl.throttle = v.speed < sw ? 1 : v.speed > sw + 3 ? -0.5 : 0.2;
  if (Math.abs(da) > 2.2 && dist < 30) v.ctl.throttle = -0.6;
  void dt;
  return dist;
}
