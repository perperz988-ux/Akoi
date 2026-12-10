import * as THREE from 'three';
import { G } from './ctx';
import { clamp, damp, wrapAngle } from './util';
import { WMAP, weaponMesh } from './weapons';

export const CAM_MODES = ['Primera persona', 'Tercera persona', 'Tercera lejana'];

export class CameraRig {
  yaw = 0; pitch = 0.05; dist = 4.5;
  /** 0 = first person, 1 = third person, 2 = far third person */
  mode = 0;
  target = new THREE.Vector3(); private shakeA = 0; private lookIdle = 0;
  private cur = new THREE.Vector3(); private curDist = 5;
  // first-person viewmodel
  private vm = new THREE.Group(); private vmArm = new THREE.Group(); private vmLeft = new THREE.Group();
  private vmWeapon = ''; private vmSkin = -1; private vmSleeve = -1;
  private bob = 0; private kickV = 0; private swing = 0;
  private wasFp = false;
  constructor(public camera: THREE.PerspectiveCamera) {
    camera.add(this.vm); this.vm.add(this.vmArm, this.vmLeft); this.vmArm.rotation.order = 'YXZ';
    this.vmArm.position.set(0.2, -0.24, -0.26); this.vmArm.rotation.x = Math.PI / 2;
    this.vmLeft.position.set(-0.26, -0.32, -0.26); this.vmLeft.rotation.set(Math.PI / 2, 0, -0.25);
  }
  get far() { return this.mode === 2; }
  /** true while the view is actually first-person this frame */
  get fp() { const P = G.player; return this.mode === 0 && P.alive && !P.ragdolled; }
  cycle() { this.mode = (this.mode + 1) % 3; if (this.mode !== 0) this.pitch = Math.max(this.pitch, 0.15); G.toast('🎥 ' + CAM_MODES[this.mode]); }
  shake(a: number) { this.shakeA = Math.min(1.2, this.shakeA + a); }
  kick(a: number) { this.kickV = Math.min(0.25, this.kickV + a); }
  melee() { this.swing = 1; }
  /** forward vector of the camera on XZ (heading convention: sin,cos) */
  fwd(out: THREE.Vector3) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  update(dt: number) {
    const I = G.input, P = G.player;
    if (I.lookDX || I.lookDY) this.lookIdle = 0; else this.lookIdle += dt;
    const fp = this.fp;
    this.yaw -= I.lookDX; this.pitch = clamp(this.pitch + I.lookDY, fp ? -1.35 : -0.9, fp ? 1.4 : 1.2);
    // show / hide own body
    if (fp !== this.wasFp || fp) {
      const inCar = !!P.vehicle;
      P.dude.root.visible = !fp || inCar;
      P.dude.neck.visible = !(fp && inCar);
      if (!fp && this.wasFp) { P.dude.root.visible = true; P.dude.neck.visible = true; }
      this.wasFp = fp;
    }
    if (fp) this.updateFp(dt); else this.updateTp(dt);
    this.updateViewmodel(dt, fp && !P.vehicle && !G.phone.open);
    const v = P.vehicle;
    const sp01 = v ? clamp(v.speed / 60, 0, 1) : 0;
    const fov = (fp ? 72 : 62) + sp01 * 14 + (P.aiming && !v ? (fp ? -14 : -8) : 0) + (fp && P.aiming && P.weapon === 'sniper' ? -36 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.1) { this.camera.fov = damp(this.camera.fov, fov, 6, dt); this.camera.updateProjectionMatrix(); }
  }

  private dir(out: THREE.Vector3) { const cp = Math.cos(this.pitch); return out.set(Math.sin(this.yaw) * cp, -Math.sin(this.pitch), Math.cos(this.yaw) * cp); }

  private updateFp(dt: number) {
    const P = G.player, v = P.vehicle, s = P.dude.scale;
    const eye = this.cur;
    if (v) {
      // follow the vehicle's heading when the player is not looking around
      if (this.lookIdle > 0.8 && !v.flies) {
        const hd = v.speed > 3 ? Math.atan2(v.vel.x, v.vel.z) : v.heading;
        this.yaw += wrapAngle(hd - this.yaw) * Math.min(1, dt * 3);
        this.pitch = damp(this.pitch, 0.06, 2, dt);
      }
      const n = P.dude.neck; n.updateWorldMatrix(true, false);
      n.getWorldPosition(eye); eye.y += 0.34 * s;
      if (v.def.id === 'bike' || v.def.id === 'golf') eye.y += 0.05;
      if (v.def.kind === 'heli' || v.def.kind === 'ufo' || v.def.kind === 'tank') { eye.set(v.pos.x, v.pos.y + v.def.hei * 0.85, v.pos.z).addScaledVector(this.fwd(this.target), v.def.len * 0.25); }
    } else {
      const sp = Math.hypot(P.vel.x, P.vel.z);
      this.bob += dt * (P.onGround ? sp * 1.7 : 0);
      const bobY = P.onGround ? Math.sin(this.bob * 2) * Math.min(1, sp / 6) * 0.05 : 0;
      eye.set(P.pos.x + Math.sin(this.yaw) * 0.12 * s, P.pos.y + 1.62 * s + bobY, P.pos.z + Math.cos(this.yaw) * 0.12 * s);
      if (P.swimming) eye.y = Math.max(eye.y, -0.75);
    }
    this.camera.position.copy(eye);
    if (this.shakeA > 0) {
      const k = this.shakeA * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k; this.camera.position.z += (Math.random() - 0.5) * k;
      this.shakeA = Math.max(0, this.shakeA - dt * 2.5);
    }
    this.kickV = Math.max(0, this.kickV - dt * 1.2);
    const pitch = this.pitch - this.kickV * 0.5;
    const cp = Math.cos(pitch);
    this.target.set(eye.x + Math.sin(this.yaw) * cp * 10, eye.y - Math.sin(pitch) * 10, eye.z + Math.cos(this.yaw) * cp * 10);
    this.camera.lookAt(this.target);
    this.curDist = 0.8;
  }

  private updateTp(dt: number) {
    const P = G.player;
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
    this.camera.lookAt(origin.x - back.x * 10, origin.y - back.y * 10, origin.z - back.z * 10);
  }

  private rebuildViewmodel() {
    const P = G.player; const look = P.dude.look;
    const skin = new THREE.MeshLambertMaterial({ color: look.skin });
    const sleeveCol = look.pattern === 'suit' || look.pattern === 'cop' ? look.shirt : look.skin;
    const sleeve = new THREE.MeshLambertMaterial({ color: sleeveCol });
    for (const g of [this.vmArm, this.vmLeft]) {
      for (const c of [...g.children]) g.remove(c);
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.4, 0.085), sleeve); fore.position.y = 0.02; g.add(fore);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.09), new THREE.MeshLambertMaterial({ color: look.shirt })); cuff.position.y = 0.22; g.add(cuff);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.1), skin); hand.position.y = -0.23; g.add(hand);
    }
    const wm = weaponMesh(P.weapon);
    if (wm) { wm.position.y = -0.26; this.vmArm.add(wm); }
    const two = WMAP[P.weapon]?.twoHanded;
    this.vmLeft.visible = P.weapon === 'fists' || !!two;
    if (two) { this.vmLeft.position.set(0.02, -0.3, -0.42); this.vmLeft.rotation.set(Math.PI / 2 + 0.25, 0, -0.9); }
    else { this.vmLeft.position.set(-0.22, -0.26, -0.28); this.vmLeft.rotation.set(Math.PI / 2 + 0.12, 0, -0.15); }
    this.vm.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.renderOrder = 10; } });
    this.vmWeapon = P.weapon; this.vmSkin = look.skin; this.vmSleeve = look.shirt;
  }

  private updateViewmodel(dt: number, show: boolean) {
    this.vm.visible = show;
    if (!show) return;
    const P = G.player;
    if (P.weapon !== this.vmWeapon || P.dude.look.skin !== this.vmSkin || P.dude.look.shirt !== this.vmSleeve) this.rebuildViewmodel();
    const sp = Math.hypot(P.vel.x, P.vel.z) / 7;
    const by = Math.abs(Math.sin(this.bob)) * 0.025 * Math.min(1, sp), bx = Math.cos(this.bob) * 0.02 * Math.min(1, sp);
    this.swing = Math.max(0, this.swing - dt * 4);
    const sw = Math.sin(this.swing * Math.PI);
    const melee = WMAP[P.weapon]?.kind === 'melee';
    const aim = P.aiming && !melee;
    const ax = aim ? 0.08 : 0.2, ay = aim ? -0.19 : -0.24;
    this.vmArm.position.set(ax + bx - (melee ? sw * 0.25 : 0), ay - by + (melee ? sw * 0.12 : 0), -0.2 + this.kickV * 0.6 - (melee ? sw * 0.25 : 0));
    this.vmArm.rotation.set(Math.PI / 2 + 0.14 + this.kickV * 2.2 - (melee ? sw * 0.9 : 0), aim ? 0.04 : 0.16, melee ? sw * 0.8 : 0);
    if (P.weapon === 'fists') { this.vmLeft.position.z = -0.28 - (this.swing > 0 && Math.floor(G.time * 4) % 2 ? sw * 0.25 : 0); }
  }

  /** Ray from camera centre. */
  aimRay(o: THREE.Vector3, d: THREE.Vector3) {
    if (this.fp) { this.dir(d); o.copy(this.camera.position); return; }
    this.camera.getWorldDirection(d); o.copy(this.camera.position);
  }
}
