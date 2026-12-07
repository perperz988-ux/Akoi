// Cars you craft (stone, wood and sticks), put down on the ground, get into and drive around the planet.
// They follow the ground (and the city streets), stop against walls, cliffs, buildings and water, and are
// kept in the world save.
import * as THREE from 'three';
import { World } from './world';
import { SEA_R } from './config';
import { carGeometry, vcolMaterial } from './modern';
import { caster } from './shadows';

export interface Vehicle { pos: THREE.Vector3; fwd: THREE.Vector3; speed: number; vy: number; color: number; mesh: THREE.Mesh; }
export interface DriveInput { throttle: number; steer: number; }

const COLORS = [0xd32f2f, 0x1e88e5, 0xfbc02d, 0x43a047, 0xf57c00, 0x8e24aa, 0xeeeeee, 0x263238];
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

export class Vehicles {
  list: Vehicle[] = [];
  group = new THREE.Group();
  /** Extra collision (city buildings, wooden panels): pushes pos out, returns true when on a floor. */
  collide: ((pos: THREE.Vector3, vel: THREE.Vector3) => boolean) | null = null;

  constructor(private world: World) { }

  add(pos: THREE.Vector3, fwd: THREE.Vector3, color?: number): Vehicle {
    const up = pos.clone().normalize();
    const f = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize();
    const col = color ?? COLORS[Math.floor(Math.random() * COLORS.length)];
    const mesh = new THREE.Mesh(carGeometry(col, 'convertible'), vcolMaterial());
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; caster(mesh);
    this.group.add(mesh);
    const v: Vehicle = { pos: pos.clone(), fwd: f, speed: 0, vy: 0, color: col, mesh };
    this.list.push(v); this.place(v);
    return v;
  }
  remove(v: Vehicle) { this.group.remove(v.mesh); v.mesh.geometry.dispose(); this.list = this.list.filter(x => x !== v); }
  clear() { for (const v of [...this.list]) this.remove(v); }

  private place(v: Vehicle) {
    const up = v1.copy(v.pos).normalize();
    const x = v2.crossVectors(up, v.fwd).normalize();
    v.mesh.matrix.makeBasis(x, up, v.fwd).setPosition(v.pos); v.mesh.matrixWorldNeedsUpdate = true;
  }
  /** Ground radius under a point (terrain), or -1. */
  private ground(p: THREE.Vector3): number {
    const up = v1.copy(p).normalize();
    const top = p.clone().addScaledVector(up, 3);
    const d = this.world.raycast(top.x, top.y, top.z, -up.x, -up.y, -up.z, 14);
    return d >= 0 ? top.length() - d : -1;
  }

  /** Drives one car. Returns how much it turned (radians) so the camera can follow. */
  drive(v: Vehicle, dt: number, inp: DriveInput): number {
    // speed: accelerate, brake, roll to a stop
    const max = 20, rev = -6;
    if (inp.throttle > 0.05) v.speed += (v.speed < 0 ? 16 : 8) * inp.throttle * dt;
    else if (inp.throttle < -0.05) v.speed += (v.speed > 0 ? 16 : 6) * inp.throttle * dt;
    else v.speed *= Math.max(0, 1 - 1.2 * dt);
    v.speed = Math.max(rev, Math.min(max, v.speed));
    if (Math.abs(v.speed) < 0.05 && Math.abs(inp.throttle) < 0.05) v.speed = 0;
    // steering (turns more slowly when almost stopped)
    const up = v.pos.clone().normalize();
    const right = new THREE.Vector3().crossVectors(v.fwd, up).normalize();
    const turn = inp.steer * 1.7 * dt * Math.max(-1, Math.min(1, v.speed / 5));
    if (turn) v.fwd.multiplyScalar(Math.cos(turn)).addScaledVector(right, Math.sin(turn)).normalize();
    // move along the ground
    const prev = v.pos.clone();
    const prevG = this.ground(prev);
    v.pos.addScaledVector(v.fwd, v.speed * dt);
    let g = this.ground(v.pos);
    const blocked = g < 0 || g < SEA_R - 0.3 || (prevG > 0 && g - Math.max(prevG, prev.length()) > 1.1);
    if (blocked) { v.pos.copy(prev); v.speed = 0; g = prevG; }
    // fall onto the ground, climb gentle slopes
    let r = v.pos.length();
    if (g > 0) {
      if (r > g + 0.05) { v.vy -= 18 * dt; r = Math.max(g, r + v.vy * dt); if (r === g) v.vy = 0; }
      else { r = g; v.vy = 0; }
    }
    v.pos.setLength(r);
    // buildings, city floor, wooden panels
    if (this.collide) {
      const vel = v.fwd.clone().multiplyScalar(v.speed);
      if (this.collide(v.pos, vel)) v.vy = 0;
      const ns = vel.dot(v.fwd);
      if (Math.abs(ns) < Math.abs(v.speed) - 0.5) v.speed = ns * 0.5; // bumped into something
    }
    // keep heading on the tangent plane
    const nu = v.pos.clone().normalize();
    v.fwd.addScaledVector(nu, -v.fwd.dot(nu)).normalize();
    this.place(v);
    return turn;
  }

  /** Cars that are not being driven just settle on the ground. */
  idle(dt: number, except: Vehicle | null) {
    for (const v of this.list) if (v !== except && (v.vy !== 0 || v.speed !== 0)) this.drive(v, dt, { throttle: 0, steer: 0 });
  }

  /** The car a ray points at (within max), with the distance. */
  pick(o: THREE.Vector3, d: THREE.Vector3, max: number): { v: Vehicle; t: number } | null {
    let best: { v: Vehicle; t: number } | null = null;
    for (const v of this.list) {
      const c = v.pos.clone().addScaledVector(v.pos.clone().normalize(), 0.7).sub(o);
      const t = c.dot(d); if (t < 0 || t > max) continue;
      if (c.lengthSq() - t * t < 1.5 * 1.5 && (!best || t < best.t)) best = { v, t: Math.max(0, t - 1) };
    }
    return best;
  }

  serialize() { return this.list.map(v => [...v.pos.toArray().map(x => +x.toFixed(3)), ...v.fwd.toArray().map(x => +x.toFixed(4)), v.color]); }
  load(a: any) {
    this.clear();
    if (!Array.isArray(a)) return;
    for (const r of a) if (Array.isArray(r) && r.length >= 7) this.add(new THREE.Vector3(r[0], r[1], r[2]), new THREE.Vector3(r[3], r[4], r[5]), r[6]);
  }
}
