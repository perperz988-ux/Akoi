import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { angDiff, clamp } from './noise.js';

/** Third-person orbit camera with collision, aiming shoulder view, vehicle chase and shake. */
export class CameraRig {
  constructor(game) {
    this.game = game;
    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.15, 6000);
    this.yaw = 0; this.pitch = 0.18; this.dist = 4.2; this.lookIdle = 0;
    this.shakeA = 0; this.kickP = 0; this.target = new THREE.Vector3(); this.cine = null;
  }
  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }
  shake(a) { this.shakeA = Math.max(this.shakeA, a); }
  kick(a) { this.kickP += a; }
  aimDirection() { const d = new THREE.Vector3(); this.camera.getWorldDirection(d); return d; }
  /** Cinematic: {from, to, t} — fixed camera looking at a point. */
  setCinematic(pos, look) { this.cine = pos ? { pos, look } : null; }
  snapBehind(yaw) { this.yaw = yaw; this.pitch = 0.18; }

  update(dt) {
    const g = this.game, p = g.player, inp = g.input;
    const look = inp.takeLook();
    if (this.cine) {
      this.camera.position.lerp(this.cine.pos, Math.min(1, dt * 2)); this.camera.lookAt(this.cine.look);
      return;
    }
    const v = p.vehicle;
    const aiming = (inp.aiming || (inp.held.fire && p.weapon !== 'fists')) && !v && !p.swimming && p.alive;
    this.yaw -= look.x; this.pitch = clamp(this.pitch + look.y, -0.9, 1.2);
    this.pitch -= this.kickP; this.kickP *= Math.max(0, 1 - dt * 20);
    if (look.x || look.y) this.lookIdle = 0; else this.lookIdle += dt;
    let dist = 4.3, height = 1.55, side = 0, fov = 62;
    if (v) {
      const sp = Math.abs(v.speed);
      dist = v.kind === 'boat' ? 10 + v.L * 0.25 + sp * 0.08 : 6.5 + sp * 0.06; height = v.kind === 'boat' ? 2.2 : 1.6; fov = 64 + Math.min(14, sp * 0.35);
      if (this.lookIdle > 1.2 && sp > 2) { // swing behind the direction of travel
        const travel = v.speed >= 0 ? v.yaw : v.yaw + Math.PI;
        this.yaw += angDiff(this.yaw, travel) * Math.min(1, dt * 2.2);
        this.pitch += (0.16 - this.pitch) * Math.min(1, dt * 1.5);
      }
      this.target.lerp(new THREE.Vector3(v.x, v.y + height, v.z), Math.min(1, dt * 12));
    } else {
      if (aiming) { dist = 2.1; side = 0.62; height = 1.55; fov = 50; }
      if (p.swimming) height = 0.6;
      if (!p.alive) { dist = 6; height = 2; this.yaw += dt * 0.2; }
      this.target.lerp(new THREE.Vector3(p.x, p.y + height, p.z), Math.min(1, dt * 14));
    }
    this.dist += (dist - this.dist) * Math.min(1, dt * 6);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 6); this.camera.updateProjectionMatrix();
    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, sp2, -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const pivot = this.target.clone().addScaledVector(right, side);
    // collision: walls and terrain
    let d = this.dist;
    const wt = g.col.raycast(pivot, back, d); if (wt < d) d = Math.max(0.6, wt - 0.3);
    const pos = pivot.clone().addScaledVector(back, d);
    const gh = Math.max(heightAt(pos.x, pos.z), -0.5) + 0.4; if (pos.y < gh) pos.y = gh;
    if (this.shakeA > 0) { pos.x += (Math.random() - 0.5) * this.shakeA * 0.5; pos.y += (Math.random() - 0.5) * this.shakeA * 0.5; this.shakeA = Math.max(0, this.shakeA - dt * 2); }
    this.camera.position.copy(pos);
    const lookAt = pivot.clone().addScaledVector(back, -10);
    this.camera.lookAt(lookAt);
  }
}
