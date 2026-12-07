// First-person controller on a sphere: gravity toward the core, orientation parallel-transported as you
// walk around the planet, smooth collision against the density field, swimming, flight and noclip.
import * as THREE from 'three';
import { World } from './world';
import { SEA_R, GRAVITY } from './config';
import { TREE_INFO } from './flora';
import { MOON_C, MOON_G, MOON_R, moonHeight, nearMoon, upAt } from './moon';

export interface Controls {
  mx: number; mz: number;        // move axes (-1..1)
  look: [number, number];        // accumulated look delta (radians)
  jump: boolean; down: boolean; sprint: boolean;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), nrm = [0, 0, 0];

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  fwd = new THREE.Vector3(1, 0, 0);
  up = new THREE.Vector3(0, 1, 0);
  right = new THREE.Vector3();
  pitch = 0;
  grounded = false;
  inWater = false;
  headInWater = false;
  flying = false;
  noclip = false;
  flyMult = 1;          // mod menu speed multiplier
  walkMult = 1;
  jumpMult = 1;
  gravityMult = 1;
  eye = 1.62;
  bob = 0;
  lastLandSpeed = 0;
  onLand: ((speed: number) => void) | null = null;
  onStep: (() => void) | null = null;
  /** Extra solids (wooden blocks): pushes pos/vel out, returns true when standing on one. */
  extraCollide: ((pos: THREE.Vector3, vel: THREE.Vector3) => boolean) | null = null;
  private stepAcc = 0;

  constructor(private world: World) {}

  spawnAt(p: THREE.Vector3) {
    this.pos.copy(p); this.vel.set(0, 0, 0);
    this.up.copy(p).normalize();
    // any tangent heading
    this.fwd.set(0, 1, 0).cross(this.up); if (this.fwd.lengthSq() < 0.01) this.fwd.set(1, 0, 0).cross(this.up);
    this.fwd.normalize(); this.pitch = 0;
  }

  altitude(): number { return this.pos.length() - SEA_R; }
  /** On (or near) the Moon? */
  onMoon = false;
  /** Height above whichever body you are closest to (planet sea level or the Moon's surface). */
  bodyAltitude(): number { return this.onMoon ? this.pos.distanceTo(MOON_C) - moonSurfaceR(this.pos) : this.altitude(); }

  lookDir(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.fwd).multiplyScalar(Math.cos(this.pitch)).addScaledVector(this.up, Math.sin(this.pitch));
  }

  eyePos(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.pos).addScaledVector(this.up, this.eye); }

  update(dt: number, c: Controls, trees: { x: number; y: number; z: number; ux: number; uy: number; uz: number; type: number; scale: number }[]) {
    const w = this.world;
    // --- orientation frame (parallel transport heading onto the new tangent plane)
    this.onMoon = nearMoon(this.pos);
    const tgt = upAt(this.pos, v2);
    // blend "up" when switching between the planet's and the Moon's gravity, snap otherwise
    if (this.up.dot(tgt) < 0.9995) this.up.lerp(tgt, 1 - Math.exp(-dt * 3)).normalize(); else this.up.copy(tgt);
    this.fwd.addScaledVector(this.up, -this.fwd.dot(this.up));
    if (this.fwd.lengthSq() < 1e-6) this.fwd.set(1, 0, 0).cross(this.up);
    this.fwd.normalize();
    this.right.crossVectors(this.fwd, this.up).normalize();
    // look
    const [dx, dy] = c.look; c.look[0] = 0; c.look[1] = 0;
    if (dx) { const cs = Math.cos(dx), sn = Math.sin(dx); v1.copy(this.fwd).multiplyScalar(cs).addScaledVector(this.right, sn); this.fwd.copy(v1).normalize(); this.right.crossVectors(this.fwd, this.up).normalize(); }
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy));

    const feet = this.pos;
    v2.copy(feet).addScaledVector(this.up, 0.7); this.inWater = !this.onMoon && !this.flying && w.inWater(v2.x, v2.y, v2.z);
    v2.copy(feet).addScaledVector(this.up, this.eye); this.headInWater = !this.onMoon && w.inWater(v2.x, v2.y, v2.z);
    const gMul = this.gravityMult * (this.onMoon ? MOON_G : 1);

    const mlen = Math.min(1, Math.hypot(c.mx, c.mz));
    const wish = v1.set(0, 0, 0).addScaledVector(this.fwd, c.mz).addScaledVector(this.right, c.mx);
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(mlen);

    if (this.flying) {
      const alt = Math.max(0, this.bodyAltitude());
      // base 11 m/s; the multiplier comes from the mod menu ("ultra")
      let sp = 11 * this.flyMult * (c.sprint ? 2.2 : 1);
      if (this.flyMult > 4) sp *= 1 + Math.min(alt, 4000) / 300;  // accelerate with altitude so leaving orbit feels instant
      const look = this.lookDir(v2);
      const target = new THREE.Vector3().addScaledVector(look, c.mz * sp).addScaledVector(this.right, c.mx * sp)
        .addScaledVector(this.up, ((c.jump ? 1 : 0) - (c.down ? 1 : 0)) * sp);
      const k = 1 - Math.exp(-dt * (this.flyMult > 4 ? 3 : 8));
      this.vel.lerp(target, k);
    } else if (this.inWater) {
      const sp = 3.2 * this.walkMult;
      const tang = new THREE.Vector3().addScaledVector(wish, sp);
      const vr = this.vel.dot(this.up);
      const vt = this.vel.clone().addScaledVector(this.up, -vr);
      vt.lerp(tang, 1 - Math.exp(-dt * 4));
      let nvr = vr - GRAVITY * 0.18 * this.gravityMult * dt;
      if (c.jump) nvr += 22 * dt;
      if (c.down) nvr -= 14 * dt;
      nvr *= Math.exp(-dt * 2.2);
      this.vel.copy(vt).addScaledVector(this.up, nvr);
    } else {
      const sp = (c.sprint ? 6.2 : 4.4) * this.walkMult;
      const vr = this.vel.dot(this.up);
      const vt = v2.copy(this.vel).addScaledVector(this.up, -vr);
      const acc = this.grounded ? 14 : 2.5;
      vt.lerp(wish.clone().multiplyScalar(sp), 1 - Math.exp(-dt * acc));
      let nvr = vr - GRAVITY * gMul * dt;
      if (c.jump && this.grounded) { nvr = 8.2 * Math.sqrt(this.jumpMult) * Math.sqrt(this.gravityMult); this.grounded = false; }
      nvr = Math.max(nvr, -55);
      this.vel.copy(vt).addScaledVector(this.up, nvr);
    }

    // --- integrate with collision
    const move = this.vel.length() * dt;
    const fast = this.flying && this.vel.length() > 60;
    if (this.noclip || fast) { this.pos.addScaledVector(this.vel, dt); this.grounded = false; if (!this.noclip && this.onMoon) this.moonCollide(false); }
    else if (this.onMoon) {
      const wasGrounded = this.grounded;
      const vrBefore = this.vel.dot(this.up);
      this.pos.addScaledVector(this.vel, dt);
      this.grounded = false;
      this.moonCollide(wasGrounded && !c.jump && !this.flying);
      if (this.grounded && !wasGrounded && vrBefore < -1) this.onLand?.(-vrBefore);
    } else {
      const steps = Math.min(16, Math.max(1, Math.ceil(move / 0.3)));
      const sdt = dt / steps;
      const wasGrounded = this.grounded;
      this.grounded = false;
      let landSpeed = 0;
      for (let s = 0; s < steps; s++) {
        const vrBefore = this.vel.dot(this.up);
        this.pos.addScaledVector(this.vel, sdt);
        if (this.resolve()) { if (vrBefore < landSpeed) landSpeed = vrBefore; }
        if (this.extraCollide?.(this.pos, this.vel)) { this.grounded = true; if (vrBefore < landSpeed) landSpeed = vrBefore; }
        this.collideTrees(trees);
      }
      // stick to ground when walking downhill
      if (!this.grounded && wasGrounded && !c.jump && !this.flying && !this.inWater) {
        v2.copy(this.pos).addScaledVector(this.up, -0.45);
        if (w.density(v2.x, v2.y, v2.z) > -0.05) { this.pos.addScaledVector(this.up, -0.25); this.resolve(); }
      }
      if (this.grounded && landSpeed < -1 && !wasGrounded) this.onLand?.(-landSpeed);
    }
    // never fall into the core / never get lost
    const r = this.pos.length();
    if (r < 100) this.pos.setLength(SEA_R + 50);
    if (r > SEA_R + 9000) { this.pos.setLength(SEA_R + 9000); const vr = this.vel.dot(this.up); if (vr > 0) this.vel.addScaledVector(this.up, -vr); }

    // head bob & footsteps
    const hs = this.vel.clone().addScaledVector(this.up, -this.vel.dot(this.up)).length();
    if (this.grounded && hs > 0.5) {
      this.bob += dt * hs * 1.9;
      this.stepAcc += hs * dt;
      if (this.stepAcc > 2.1) { this.stepAcc = 0; this.onStep?.(); }
    } else this.bob *= 0.9;
  }

  /** Moon surface: keep the feet on the cratered sphere (and stick to it when walking downhill). */
  private moonCollide(stick: boolean) {
    const d = v2.copy(this.pos).sub(MOON_C); const dist = d.length(); d.divideScalar(dist);
    const ground = MOON_R_PLUS(d);
    if (dist < ground || (stick && dist < ground + 0.5)) {
      this.pos.copy(MOON_C).addScaledVector(d, ground);
      const vn = this.vel.dot(d); if (vn < 0) this.vel.addScaledVector(d, -vn);
      this.grounded = true;
    }
  }

  /** Push the body (three spheres) out of solid ground. Returns true if touching ground below. */
  private resolve(): boolean {
    const w = this.world;
    let ground = false;
    const spheres: [number, number][] = [[0.42, 0.42], [1.0, 0.38], [1.5, 0.32]];
    for (let it = 0; it < 3; it++) {
      let any = false;
      for (let si = 0; si < spheres.length; si++) {
        const [h, rad] = spheres[si];
        v2.copy(this.pos).addScaledVector(this.up, h);
        const d = w.density(v2.x, v2.y, v2.z);
        const pen = d + rad;
        if (pen > 0) {
          w.normal(v2.x, v2.y, v2.z, nrm);
          const n = new THREE.Vector3(nrm[0], nrm[1], nrm[2]);
          let ndu = n.dot(this.up);
          // walkable slope: push straight up so we don't slide
          if (si === 0 && ndu > 0.55) { n.copy(this.up); ndu = 1; }
          this.pos.addScaledVector(n, Math.min(pen, 0.6) * (ndu > 0.9 ? 1 : 0.8));
          const vn = this.vel.dot(n);
          if (vn < 0) this.vel.addScaledVector(n, -vn);
          if (si === 0 && ndu > 0.5) { ground = true; this.grounded = true; }
          any = true;
        }
      }
      if (!any) break;
    }
    return ground;
  }

  private collideTrees(trees: { x: number; y: number; z: number; ux: number; uy: number; uz: number; type: number; scale: number }[]) {
    for (const t of trees) {
      const info = TREE_INFO[t.type];
      if (info.r < 0.25) continue;
      const rx = this.pos.x - t.x, ry = this.pos.y - t.y, rz = this.pos.z - t.z;
      const along = rx * t.ux + ry * t.uy + rz * t.uz;
      if (along < -1 || along > info.h * t.scale * 0.7) continue;
      const px = rx - t.ux * along, py = ry - t.uy * along, pz = rz - t.uz * along;
      const d = Math.hypot(px, py, pz);
      const min = info.r * t.scale + 0.32;
      if (d < min && d > 1e-4) {
        const k = (min - d) / d;
        this.pos.x += px * k; this.pos.y += py * k; this.pos.z += pz * k;
        const vn = (this.vel.x * px + this.vel.y * py + this.vel.z * pz) / d;
        if (vn < 0) { this.vel.x -= px / d * vn; this.vel.y -= py / d * vn; this.vel.z -= pz / d * vn; }
      }
    }
  }
}

const tmpD = new THREE.Vector3();
function MOON_R_PLUS(d: THREE.Vector3) { return MOON_R + moonHeight(d); }
function moonSurfaceR(p: THREE.Vector3) { return MOON_R_PLUS(tmpD.copy(p).sub(MOON_C).normalize()); }
