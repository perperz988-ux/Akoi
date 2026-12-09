import * as THREE from 'three';
import { Dude, Look, Pose } from './dude';
import { G } from './ctx';
import { WATER_Y } from './world';
import { WMAP, weaponMesh } from './weapons';
import type { Vehicle } from './vehicle';
import { audio } from './audio';

const COL = { x: 0, z: 0, nx: 0, nz: 0 };
const TV = new THREE.Vector3();

export type ActorKind = 'player' | 'ped' | 'cop' | 'gang';

export class Actor {
  dude: Dude;
  pos = new THREE.Vector3(); vel = new THREE.Vector3();
  heading = 0;
  hp = 100; maxHp = 100; armor = 0;
  alive = true;
  vehicle: Vehicle | null = null;
  onGround = true; swimming = false;
  want = { x: 0, z: 0 }; wantJump = false;
  pose: Pose = 'idle';
  aiming = false;
  weapon = 'fists';
  lastAttacker: Actor | null = null;
  ragTime = 0; private acc = 0;
  deadTime = 0;
  fireCd = 0;
  radius = 0.4;
  removed = false;

  constructor(public kind: ActorKind, look: Look, x: number, z: number) {
    this.dude = new Dude(look, G.scene);
    this.pos.set(x, G.world.groundAt(x, z, 50), z);
    this.dude.root.position.copy(this.pos);
    G.actors.push(this);
  }
  get ragdolled() { return this.dude.ragdoll; }
  get isPlayer() { return this.kind === 'player'; }

  setWeapon(id: string) {
    this.weapon = id; const def = WMAP[id];
    this.dude.setWeapon(weaponMesh(id), def?.twoHanded ?? false);
  }

  /** Centre of mass for aiming. */
  chest(out: THREE.Vector3) {
    if (this.dude.ragdoll) return this.dude.pelvis(out).setY(out.y + 0.2);
    return out.copy(this.pos).setY(this.pos.y + 1.25 * this.dude.scale);
  }

  ragdoll(vx: number, vy: number, vz: number) {
    if (this.vehicle) return;
    if (this.dude.ragdoll) { this.dude.impulse(vx, vy, vz); this.ragTime = Math.min(this.ragTime, 0.3); return; }
    this.dude.startRagdoll(vx + this.vel.x, vy + Math.max(0, this.vel.y), vz + this.vel.z);
    this.ragTime = 0;
  }

  hit(dmg: number, ix: number, iy: number, iz: number, attacker: Actor | null, forceRagdoll = false) {
    if (!this.alive) { if (this.dude.ragdoll) this.dude.impulse(ix * 0.6, iy * 0.6, iz * 0.6); return; }
    if (this.isPlayer && G.cheats.god) dmg = 0;
    if (this.armor > 0) { const a = Math.min(this.armor, dmg * 0.7); this.armor -= a; dmg -= a; }
    this.hp -= dmg;
    this.lastAttacker = attacker;
    const mag = Math.hypot(ix, iy, iz);
    if (this.hp <= 0) { this.hp = 0; this.die(attacker); this.ragdoll(ix, iy + 2, iz); return; }
    if (forceRagdoll || mag > 5.5) this.ragdoll(ix, iy, iz);
    this.onHurt(attacker, dmg);
  }
  onHurt(_a: Actor | null, _dmg: number) {}
  die(attacker: Actor | null) {
    this.alive = false; this.deadTime = 0;
    if (this.vehicle) this.vehicle.eject(this, true);
    if (Math.random() < 0.5) audio.scream();
    this.onDeath(attacker);
  }
  onDeath(_a: Actor | null) {}

  /** Physics & animation for on-foot/ragdoll state. */
  updateBody(dt: number) {
    const d = this.dude;
    if (this.vehicle) return;
    const world = G.world;
    if (d.ragdoll) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= 1 / 60 && steps < 3) { d.stepRagdoll(1 / 60, world, -G.gravity); this.acc -= 1 / 60; steps++; }
      if (steps === 3) this.acc = 0;
      this.ragTime += dt;
      d.pelvis(this.pos);
      if (this.alive && this.ragTime > 1.0 && (d.settle > 0.6 || this.ragTime > 7)) this.getUp();
      return;
    }
    // locomotion
    const accel = this.onGround ? 22 : this.swimming ? 6 : 5;
    const k = Math.min(1, accel * dt);
    this.vel.x += (this.want.x - this.vel.x) * k; this.vel.z += (this.want.z - this.vel.z) * k;
    if (!this.flying()) this.vel.y -= G.gravity * dt;
    if (this.wantJump && (this.onGround || this.swimming)) { this.vel.y = this.jumpSpeed(); this.onGround = false; this.swimming = false; }
    this.wantJump = false;
    this.pos.addScaledVector(this.vel, dt);
    const g = world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    const water = world.isWater(this.pos.x, this.pos.z);
    this.swimming = false;
    if (water && this.pos.y < WATER_Y - 0.75) {
      this.pos.y = WATER_Y - 0.75; if (this.vel.y < 0) this.vel.y = 0; this.swimming = true; this.onGround = false;
      this.vel.x *= 1 - dt * 2; this.vel.z *= 1 - dt * 2;
    } else if (this.pos.y <= g) {
      if (this.vel.y < -19 && !this.isPlayer) this.hit(-this.vel.y * 3, 0, 0, 0, null);
      else if (this.vel.y < -21 && !(G.cheats.god || G.cheats.superJump || G.cheats.moon)) { this.hit((-this.vel.y - 18) * 6, this.vel.x, 2, this.vel.z, null, true); }
      this.pos.y = g; this.vel.y = Math.max(0, this.vel.y); this.onGround = true;
    } else if (this.onGround && this.pos.y - g < 0.45 && this.vel.y <= 0) { this.pos.y = g; this.vel.y = 0; }
    else this.onGround = false;
    if (world.collide(this.pos.x, this.pos.z, this.radius * d.scale, this.pos.y, 1.8 * d.scale, COL)) {
      this.pos.x += COL.x; this.pos.z += COL.z;
      const vn = this.vel.x * COL.nx + this.vel.z * COL.nz; if (vn < 0) { this.vel.x -= COL.nx * vn; this.vel.z -= COL.nz * vn; }
    }
    // keep inside the map
    this.pos.x = Math.max(-900, Math.min(1000, this.pos.x)); this.pos.z = Math.max(-900, Math.min(900, this.pos.z));
    d.root.position.copy(this.pos);
    d.root.rotation.y = this.heading;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    let pose: Pose = this.pose;
    if (this.swimming) pose = 'swim';
    else if (!this.onGround && !this.flying()) pose = this.vel.y < -8 ? 'fall' : 'jump';
    else if (this.flying()) pose = 'jetpack';
    else if (this.pose !== 'dance' && this.pose !== 'surrender') pose = sp > 5.2 ? 'run' : sp > 0.4 ? 'walk' : 'idle';
    d.animate(dt, pose, sp, this.aiming);
  }
  flying() { return false; }
  jumpSpeed() { return 6.5; }

  getUp() {
    const d = this.dude;
    d.pelvis(TV);
    const yaw = d.ragYaw();
    d.endRagdoll();
    this.pos.set(TV.x, G.world.groundAt(TV.x, TV.z, TV.y + 0.5), TV.z);
    if (G.world.isWater(TV.x, TV.z) && this.pos.y < WATER_Y - 0.75) this.pos.y = WATER_Y - 0.75;
    this.heading = yaw; this.vel.set(0, 0, 0);
    d.root.position.copy(this.pos); d.root.rotation.y = yaw;
    d.hips.position.y = 0.4; // crouched start, animates up
  }

  remove() {
    if (this.removed) return;
    this.removed = true;
    if (this.vehicle) this.vehicle.eject(this, false);
    this.dude.dispose();
    const i = G.actors.indexOf(this); if (i >= 0) G.actors.splice(i, 1);
  }
}
