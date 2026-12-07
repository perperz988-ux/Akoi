// Creatures: "Lanudo" (woolly grazer), "Jabalí" (boar) — passive, give meat & fibre — and
// "Sombra" (night stalker with glowing eyes) — hostile, burns away at sunrise.
import * as THREE from 'three';
import { World } from './world';
import { SEA_R, GRAVITY } from './config';

export const enum MobType { WOOLY, BOAR, SHADE }
const NAMES = ['Lanudo', 'Jabalí', 'Sombra'];

export interface Mob {
  type: MobType; obj: THREE.Group; legs: THREE.Object3D[]; pos: THREE.Vector3; vel: THREE.Vector3; fwd: THREE.Vector3;
  hp: number; maxHp: number; t: number; wander: number; hurt: number; flee: number; attackCd: number; grounded: boolean; dead: number;
}

const lam = (c: number, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
const box = (w: number, h: number, d: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

function build(type: MobType): { g: THREE.Group; legs: THREE.Object3D[] } {
  const g = new THREE.Group(); const legs: THREE.Object3D[] = [];
  if (type === MobType.WOOLY) {
    const wool = lam(0xece6da), skin = lam(0x3a3230);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), wool); body.scale.set(1, 0.8, 1.35); body.position.y = 0.85; g.add(body);
    const head = box(0.34, 0.36, 0.4, skin); head.position.set(0, 1.08, 0.72); g.add(head);
    const fluff = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), wool); fluff.position.set(0, 1.28, 0.66); g.add(fluff);
    for (const [x, z] of [[-0.25, 0.4], [0.25, 0.4], [-0.25, -0.4], [0.25, -0.4]]) {
      const p = new THREE.Group(); p.position.set(x, 0.55, z); const l = box(0.14, 0.55, 0.14, skin); l.position.y = -0.27; p.add(l); g.add(p); legs.push(p);
    }
  } else if (type === MobType.BOAR) {
    const hide = lam(0x6a4a34), dark = lam(0x3a2a1e), tusk = lam(0xf0e8d0);
    const body = box(0.7, 0.62, 1.2, hide); body.position.y = 0.72; g.add(body);
    const head = box(0.5, 0.48, 0.5, hide); head.position.set(0, 0.8, 0.8); g.add(head);
    const snout = box(0.26, 0.2, 0.16, dark); snout.position.set(0, 0.7, 1.08); g.add(snout);
    for (const x of [-0.16, 0.16]) { const t = box(0.05, 0.16, 0.05, tusk); t.position.set(x, 0.66, 1.1); g.add(t); }
    const mane = box(0.16, 0.14, 1.0, dark); mane.position.set(0, 1.08, 0.1); g.add(mane);
    for (const [x, z] of [[-0.22, 0.4], [0.22, 0.4], [-0.22, -0.4], [0.22, -0.4]]) {
      const p = new THREE.Group(); p.position.set(x, 0.42, z); const l = box(0.16, 0.42, 0.16, dark); l.position.y = -0.21; p.add(l); g.add(p); legs.push(p);
    }
  } else {
    const shade = lam(0x121018), eye = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 8), shade); body.position.y = 1.1; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), shade); head.position.y = 1.95; g.add(head);
    for (const x of [-0.1, 0.1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), eye); e.position.set(x, 1.98, 0.26); g.add(e); }
    for (const x of [-0.42, 0.42]) { const p = new THREE.Group(); p.position.set(x, 1.5, 0); const a = box(0.12, 0.9, 0.12, shade); a.position.y = -0.45; p.add(a); g.add(p); legs.push(p); }
    for (const x of [-0.15, 0.15]) { const p = new THREE.Group(); p.position.set(x, 0.62, 0); const l = box(0.16, 0.62, 0.16, shade); l.position.y = -0.31; p.add(l); g.add(p); legs.push(p); }
  }
  return { g, legs };
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), nrm = [0, 0, 0], m4 = new THREE.Matrix4();

export class Mobs {
  list: Mob[] = [];
  group = new THREE.Group();
  constructor(private world: World) {}

  name(m: Mob) { return NAMES[m.type]; }

  spawn(type: MobType, p: THREE.Vector3): Mob {
    const { g, legs } = build(type);
    const hp = type === MobType.SHADE ? 20 : type === MobType.BOAR ? 12 : 8;
    const up = p.clone().normalize();
    const fwd = new THREE.Vector3(0, 1, 0).cross(up).normalize();
    const m: Mob = { type, obj: g, legs, pos: p.clone(), vel: new THREE.Vector3(), fwd, hp, maxHp: hp, t: Math.random() * 10, wander: 0, hurt: 0, flee: 0, attackCd: 0, grounded: false, dead: 0 };
    this.group.add(g); this.list.push(m);
    return m;
  }

  remove(m: Mob) { this.group.remove(m.obj); this.list.splice(this.list.indexOf(m), 1); }

  clear() { for (const m of [...this.list]) this.remove(m); }

  /** Finds a dry, flat-ish spot on the surface in a ring around p. */
  findSpot(p: THREE.Vector3, minD: number, maxD: number): THREE.Vector3 | null {
    const up = p.clone().normalize();
    const t1 = new THREE.Vector3(0, 1, 0).cross(up); if (t1.lengthSq() < 0.01) t1.set(1, 0, 0).cross(up); t1.normalize();
    const t2 = up.clone().cross(t1);
    const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
    const dir = p.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
    const h = this.world.terrain.height(dir.x, dir.y, dir.z);
    if (h < 0.8) return null;
    // ray down from above the natural surface to find the real ground (could be dug)
    const top = dir.clone().multiplyScalar(SEA_R + h + 6);
    const dist = this.world.raycast(top.x, top.y, top.z, -dir.x, -dir.y, -dir.z, 20);
    if (dist < 0) return null;
    return top.addScaledVector(dir, -dist + 0.05);
  }

  update(dt: number, player: THREE.Vector3, dayAtPlayer: number, hostileOn: boolean, survival: boolean, hurtPlayer: (dmg: number, from: THREE.Vector3) => void, spawnOk: boolean) {
    // population control
    const passive = this.list.filter(m => m.type !== MobType.SHADE).length;
    const hostile = this.list.length - passive;
    if (spawnOk && Math.random() < dt * 0.6) {
      if (passive < 7) { const s = this.findSpot(player, 25, 60); if (s) this.spawn(Math.random() < 0.6 ? MobType.WOOLY : MobType.BOAR, s); }
      if (hostileOn && dayAtPlayer < 0.25 && hostile < 5) { const s = this.findSpot(player, 22, 45); if (s) this.spawn(MobType.SHADE, s); }
    }
    for (const m of [...this.list]) {
      const dist = m.pos.distanceTo(player);
      if (dist > 140) { this.remove(m); continue; }
      if (m.dead > 0) { m.dead -= dt; m.obj.scale.setScalar(Math.max(0.01, m.dead / 0.6)); if (m.dead <= 0) this.remove(m); continue; }
      m.t += dt; m.hurt = Math.max(0, m.hurt - dt); m.flee = Math.max(0, m.flee - dt); m.attackCd -= dt;
      const up = tmp.copy(m.pos).normalize();
      m.fwd.addScaledVector(up, -m.fwd.dot(up)).normalize();
      // AI → desired heading
      let speed = 0;
      if (m.type === MobType.SHADE) {
        if (dayAtPlayer > 0.45) { m.hp -= dt * 6; m.hurt = 0.2; if (m.hp <= 0) { m.dead = 0.6; continue; } }
        if (dist < 28 && survival) {
          tmp2.copy(player).sub(m.pos); tmp2.addScaledVector(up, -tmp2.dot(up)).normalize();
          m.fwd.lerp(tmp2, Math.min(1, dt * 5)).normalize(); speed = 3.6;
          if (dist < 1.6 && m.attackCd <= 0) { m.attackCd = 1.1; hurtPlayer(3, m.pos); }
        } else { speed = 1.0; this.wanderTurn(m, dt, up); }
      } else if (m.flee > 0) {
        tmp2.copy(m.pos).sub(player); tmp2.addScaledVector(up, -tmp2.dot(up)).normalize();
        m.fwd.lerp(tmp2, Math.min(1, dt * 6)).normalize(); speed = 5.5;
      } else {
        m.wander -= dt;
        if (m.wander < 0) m.wander = 2 + Math.random() * 5;
        speed = m.wander > 2.5 ? 1.4 : 0;
        this.wanderTurn(m, dt, up);
      }
      // physics: tangential velocity toward heading, gravity, single sphere collision
      const vr = m.vel.dot(up);
      const vt = tmp2.copy(m.vel).addScaledVector(up, -vr);
      vt.lerp(m.fwd.clone().multiplyScalar(speed), 1 - Math.exp(-dt * 6));
      m.vel.copy(vt).addScaledVector(up, vr - GRAVITY * dt);
      m.pos.addScaledVector(m.vel, dt);
      m.grounded = false;
      for (let it = 0; it < 2; it++) {
        const c = tmp2.copy(m.pos).addScaledVector(up, 0.5);
        const d = this.world.density(c.x, c.y, c.z);
        if (d + 0.5 > 0) {
          this.world.normal(c.x, c.y, c.z, nrm);
          const n = new THREE.Vector3(nrm[0], nrm[1], nrm[2]);
          if (n.dot(up) > 0.5) { n.copy(up); m.grounded = true; }
          m.pos.addScaledVector(n, Math.min(0.5, d + 0.5));
          const vn = m.vel.dot(n); if (vn < 0) m.vel.addScaledVector(n, -vn);
        }
      }
      // hop over small bumps when blocked
      if (m.grounded && speed > 0 && vt.length() < speed * 0.3) m.vel.addScaledVector(up, 5);
      if (this.world.inWater(m.pos.x, m.pos.y, m.pos.z)) m.vel.addScaledVector(up, GRAVITY * 1.15 * dt);
      // orient & animate
      const right = new THREE.Vector3().crossVectors(m.fwd, up).normalize();
      m4.makeBasis(right, up, m.fwd.clone().negate().negate());
      m4.makeBasis(right.clone().negate(), up, m.fwd);
      m.obj.quaternion.setFromRotationMatrix(m4);
      m.obj.position.copy(m.pos);
      const sw = Math.sin(m.t * 9) * Math.min(1, vt.length() / 2) * 0.7;
      m.legs.forEach((l, i) => { l.rotation.x = (i % 2 ? sw : -sw); });
      m.obj.children.forEach(ch => { const mm = (ch as THREE.Mesh).material as THREE.MeshLambertMaterial; if (mm && mm.emissive && m.type !== MobType.SHADE) mm.emissive.setRGB(m.hurt > 0 ? 0.6 : 0, 0, 0); });
    }
  }

  private wanderTurn(m: Mob, dt: number, up: THREE.Vector3) {
    const a = Math.sin(m.t * 0.7 + m.maxHp) * dt * 0.8;
    const right = new THREE.Vector3().crossVectors(m.fwd, up);
    m.fwd.multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a)).normalize();
  }

  /** Ray vs mob bodies. */
  pick(o: THREE.Vector3, d: THREE.Vector3, maxD: number): { m: Mob; t: number } | null {
    let best: { m: Mob; t: number } | null = null;
    for (const m of this.list) {
      if (m.dead > 0) continue;
      const up = tmp.copy(m.pos).normalize();
      const c = tmp2.copy(m.pos).addScaledVector(up, m.type === MobType.SHADE ? 1.1 : 0.8);
      const r = m.type === MobType.SHADE ? 0.6 : 0.75;
      const oc = c.sub(o); const b = oc.dot(d); const cc = oc.lengthSq() - b * b;
      if (cc > r * r) continue;
      const t = b - Math.sqrt(r * r - cc);
      if (t > 0 && t < maxD && (!best || t < best.t)) best = { m, t };
    }
    return best;
  }

  /** Returns drops when killed. */
  hit(m: Mob, dmg: number, from: THREE.Vector3): [number, number][] | null {
    m.hp -= dmg; m.hurt = 0.3; m.flee = 4;
    const push = m.pos.clone().sub(from).normalize().multiplyScalar(5);
    m.vel.add(push).addScaledVector(m.pos.clone().normalize(), 4);
    if (m.hp <= 0) {
      m.dead = 0.6;
      if (m.type === MobType.WOOLY) return [[131, 1 + (Math.random() * 2 | 0)], [109, 2]];
      if (m.type === MobType.BOAR) return [[131, 2 + (Math.random() * 2 | 0)]];
      return [[101, 1 + (Math.random() * 2 | 0)]];
    }
    return null;
  }
}
