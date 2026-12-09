import * as THREE from 'three';
import { G } from './ctx';
import { clamp, damp, wrapAngle } from './util';

export class CameraRig {
  yaw = 0; pitch = 0.25; dist = 4.5; far = false;
  target = new THREE.Vector3(); private shakeA = 0; private lookIdle = 0;
  private cur = new THREE.Vector3(); private curDist = 5;
  constructor(public camera: THREE.PerspectiveCamera) {}
  shake(a: number) { this.shakeA = Math.min(1.2, this.shakeA + a); }
  /** forward vector of the camera on XZ (heading convention: sin,cos) */
  fwd(out: THREE.Vector3) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  update(dt: number) {
    const I = G.input, P = G.player;
    if (I.lookDX || I.lookDY) this.lookIdle = 0; else this.lookIdle += dt;
    this.yaw -= I.lookDX; this.pitch = clamp(this.pitch + I.lookDY, -0.9, 1.2);
    const v = P.vehicle;
    let want = 4.6, h = 1.55, side = 0;
    if (v) {
      want = v.def.kind === 'heli' || v.def.kind === 'ufo' ? 17 : v.def.kind === 'tank' ? 12 : v.def.len * 1.25 + 4.5;
      h = v.def.hei + 0.8;
      if (this.lookIdle > 1.2 && v.speed > 3 && !v.flies) {
        const hd = Math.atan2(v.vel.x, v.vel.z);
        this.yaw += wrapAngle(hd - this.yaw) * Math.min(1, dt * 2.5);
        this.pitch = damp(this.pitch, 0.22, 2, dt);
      }
      this.target.copy(v.pos).setY(v.pos.y + h);
    } else {
      const s = P.dude.scale;
      if (P.ragdolled) { P.dude.pelvis(this.target); this.target.y += 0.6; want = 5.5; }
      else this.target.copy(P.pos).setY(P.pos.y + h * s);
      want *= Math.max(1, s * 0.8);
      if (P.aiming && !P.ragdolled) { want = 3.2 * Math.max(1, s * 0.8); side = 0.75 * s; }
      if (P.jetpackOn) want = 7;
    }
    if (this.far) want *= 1.8;
    this.cur.lerp(this.target, 1 - Math.exp(-dt * 18));
    if (this.cur.distanceToSquared(this.target) > 400) this.cur.copy(this.target);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, sp, -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const origin = this.cur.clone().addScaledVector(right, side);
    // collision
    const hit = G.world.raycast(origin, back, want + 0.3);
    const d = Math.max(0.8, Math.min(want, hit - 0.4));
    this.curDist = d < this.curDist ? d : damp(this.curDist, d, 4, dt);
    const pos = origin.clone().addScaledVector(back, this.curDist);
    if (pos.y < -0.9 && G.world.isWater(pos.x, pos.z)) pos.y = -0.9;
    const gy = G.world.groundAt(pos.x, pos.z, pos.y + 2) + 0.3; if (pos.y < gy) pos.y = gy;
    this.camera.position.copy(pos);
    if (this.shakeA > 0) {
      const s = this.shakeA * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * s; this.camera.position.y += (Math.random() - 0.5) * s; this.camera.position.z += (Math.random() - 0.5) * s;
      this.shakeA = Math.max(0, this.shakeA - dt * 2.5);
    }
    this.camera.lookAt(origin.x - back.x * 10, origin.y - back.y * 10 + 0.0, origin.z - back.z * 10);
    const sp01 = v ? clamp(v.speed / 60, 0, 1) : 0;
    const fov = 62 + sp01 * 14 + (P.aiming && !v ? -8 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.1) { this.camera.fov = damp(this.camera.fov, fov, 4, dt); this.camera.updateProjectionMatrix(); }
  }
  /** Ray from camera centre. */
  aimRay(o: THREE.Vector3, d: THREE.Vector3) { this.camera.getWorldDirection(d); o.copy(this.camera.position); }
}
