import * as THREE from 'three';
import { G } from './ctx';
import { WATER_Y } from './world';
import { clamp, wrapAngle, rand } from './util';
import type { Actor } from './actor';
import { audio } from './audio';

export type VKind = 'car' | 'bike' | 'heli' | 'boat' | 'tank' | 'ufo';
export interface VDef {
  id: string; name: string; icon: string; kind: VKind; len: number; wid: number; hei: number; colors: number[];
  maxSpeed: number; accel: number; grip: number; turn: number; mass: number; hp: number; wheelR: number; style: string;
}
const D = (id: string, name: string, icon: string, kind: VKind, len: number, wid: number, hei: number, colors: number[], maxSpeed: number, accel: number, o: Partial<VDef> = {}): VDef =>
  ({ id, name, icon, kind, len, wid, hei, colors, maxSpeed, accel, grip: 7, turn: 2.2, mass: 1, hp: 300, wheelR: 0.36, style: id, ...o });

export const VDEFS: VDef[] = [
  D('compact', 'Pulga', '🚗', 'car', 3.6, 1.75, 1.45, [0xff9ad5, 0x7fe0d0, 0xffe080, 0xffffff, 0xa8d8ff], 34, 10, { turn: 2.6 }),
  D('sedan', 'Brisa', '🚙', 'car', 4.6, 1.9, 1.45, [0xffffff, 0x3060c0, 0xc03030, 0x30a080, 0xd0c0a0, 0x404048], 38, 11),
  D('taxi', 'Taxi Mango', '🚕', 'car', 4.6, 1.9, 1.45, [0xffc81a], 40, 12),
  D('sports', 'Vortex', '🏎️', 'car', 4.4, 2.0, 1.15, [0xff2b6a, 0x00d0ff, 0xffffff, 0xffe600, 0x9d4dff], 60, 19, { grip: 9, turn: 2.5 }),
  D('super', 'Láser GT', '🏁', 'car', 4.6, 2.05, 1.05, [0xff6a00, 0x39ff88, 0xff2bd6, 0x1a1a1a], 74, 24, { grip: 10, turn: 2.4 }),
  D('muscle', 'Toro', '🐂', 'car', 4.8, 2.0, 1.3, [0x202020, 0xd02020, 0x2050d0, 0xff9ad5], 54, 16, { grip: 5.5, turn: 2.3 }),
  D('van', 'Furgo Surf', '🚐', 'car', 5.0, 2.1, 2.2, [0x9ff0e6, 0xffffff, 0xffb3c7], 30, 8, { mass: 1.6, grip: 6 }),
  D('icecream', 'Heladitos', '🍦', 'car', 5.2, 2.2, 2.6, [0xffffff], 28, 7, { mass: 1.8, grip: 6 }),
  D('limo', 'Limusina Rosa', '💗', 'car', 7.2, 2.0, 1.4, [0xff9ad5, 0x111111, 0xffffff], 42, 11, { turn: 1.7, mass: 1.8 }),
  D('police', 'Patrulla', '🚓', 'car', 4.7, 1.95, 1.45, [0xf4f4f4], 52, 17, { hp: 450 }),
  D('monster', 'Monstruo', '🛻', 'car', 5.2, 2.9, 2.6, [0x39ff88, 0xff2bd6, 0xffe600], 42, 16, { wheelR: 1.05, mass: 3, hp: 900, grip: 6 }),
  D('golf', 'Carrito Golf', '⛳', 'car', 2.6, 1.35, 1.8, [0xffffff, 0x9ff0e6], 17, 7, { turn: 3 }),
  D('bike', 'Moto Neón', '🏍️', 'bike', 2.2, 0.7, 1.1, [0xff2bd6, 0x00f0ff, 0xffe600, 0x111111], 58, 22, { grip: 8, turn: 2.6, hp: 150, wheelR: 0.33 }),
  D('tank', 'Tanque', '🪖', 'tank', 7.0, 3.4, 2.5, [0x5a6a3a], 20, 7, { mass: 12, hp: 4000, turn: 1.3, grip: 12 }),
  D('heli', 'Helicóptero', '🚁', 'heli', 8.5, 2.2, 2.6, [0x00c0ff, 0xff2bd6, 0xffffff], 42, 9, { hp: 500 }),
  D('policeheli', 'Heli Policía', '🚁', 'heli', 8.5, 2.2, 2.6, [0x1a2a5a], 45, 10, { hp: 700 }),
  D('boat', 'Lancha', '🚤', 'boat', 6.0, 2.3, 1.4, [0xffffff, 0xff2bd6, 0x00c0ff], 40, 12, { grip: 2.2, turn: 1.6 }),
  D('ufo', 'Platillo', '🛸', 'ufo', 8, 8, 2.2, [0xc0c8d0], 55, 18, { hp: 3000 }),
];
export const VMAP: Record<string, VDef> = Object.fromEntries(VDEFS.map((d) => [d.id, d]));

// ---------- shared materials ----------
const MC = new Map<string, THREE.Material>();
const lam = (c: number) => { const k = 'l' + c; let m = MC.get(k); if (!m) MC.set(k, (m = new THREE.MeshLambertMaterial({ color: c }))); return m; };
const bas = (c: number) => { const k = 'b' + c; let m = MC.get(k); if (!m) MC.set(k, (m = new THREE.MeshBasicMaterial({ color: c }))); return m; };
const glass = new THREE.MeshLambertMaterial({ color: 0x1d2a44, emissive: 0x0a1020 });
const wreckMat = new THREE.MeshLambertMaterial({ color: 0x1e1a1a });
const BOX = new THREE.BoxGeometry(1, 1, 1);
const WHEEL = new THREE.CylinderGeometry(1, 1, 1, 14); WHEEL.rotateZ(Math.PI / 2);
const HUB = new THREE.BoxGeometry(0.2, 1.1, 0.2);

function bx(p: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) {
  const m = new THREE.Mesh(BOX, mat); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; p.add(m); return m;
}

const TMPV = new THREE.Vector3();
const COL = { x: 0, z: 0, nx: 0, nz: 0 };

export interface VAI { update(v: Vehicle, dt: number): void; kind: string }

export class Vehicle {
  group = new THREE.Group(); body = new THREE.Group();
  wheels: THREE.Object3D[] = []; frontWheels: THREE.Object3D[] = [];
  color: number;
  pos = new THREE.Vector3(); vel = new THREE.Vector3();
  heading = 0; steerA = 0; pitch = 0; roll = 0; tumble = 0; tumbleV = 0;
  hp: number; dead = false; burning = 0; sinking = 0;
  driver: Actor | null = null; passengers: Actor[] = [];
  ai: VAI | null = null;
  throttle = 0; steer = 0; handbrake = false; up = 0; fire = false; boost = false;
  airborne = false; airTime = 0; airMaxY = 0;
  rotor: THREE.Object3D | null = null; tailRotor: THREE.Object3D | null = null;
  turret: THREE.Object3D | null = null; turretYaw = 0;
  sirenLights: THREE.Mesh[] = []; siren = false;
  beam: THREE.Mesh | null = null; beamOn = false;
  headlights: THREE.Mesh[] = [];
  wheelSpin = 0; wreckTime = 0; idleTime = 0;
  persistent = false;
  lastHitBy: Actor | null = null;
  removed = false;
  flyMode = false;
  nitro = 100;

  constructor(public def: VDef, x: number, z: number, heading: number, color?: number) {
    this.color = color ?? def.colors[Math.floor(Math.random() * def.colors.length)];
    this.hp = def.hp;
    this.pos.set(x, G.world.groundAt(x, z, 60), z);
    if (def.kind === 'boat') this.pos.y = WATER_Y - 0.15;
    this.heading = heading; this.turretYaw = heading;
    this.group.add(this.body);
    this.buildMesh();
    G.scene.add(this.group);
    this.syncMesh(0);
    G.vehicles.push(this);
  }
  get kind() { return this.def.kind; }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get fwdSpeed() { return this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading); }
  get flies() { return this.def.kind === 'heli' || this.def.kind === 'ufo'; }

  private buildMesh() {
    const d = this.def, b = this.body, c = lam(this.color), L = d.len, W = d.wid, H = d.hei, R = d.wheelR;
    const wheel = (x: number, z: number, r = R, w = 0.3, front = false) => {
      const piv = new THREE.Group(); piv.position.set(x, r, z); b.add(piv);
      const wm = new THREE.Mesh(WHEEL, lam(0x161616)); wm.scale.set(w, r, r); wm.castShadow = true; piv.add(wm);
      const hub = new THREE.Mesh(HUB, lam(0xd0d0d0)); hub.scale.set(w * 1.05, r * 0.9, r * 0.9 * 0.6); wm.add(hub); hub.scale.set(1.05, 0.9, 0.5);
      this.wheels.push(wm); if (front) this.frontWheels.push(piv);
    };
    const lights = (zf: number, zb: number, y: number, hw: number) => {
      for (const s of [-1, 1]) {
        this.headlights.push(bx(b, 0.35, 0.16, 0.06, s * hw, y, zf, bas(0xfff6d0)));
        bx(b, 0.35, 0.14, 0.06, s * hw, y, zb, bas(0xff2030));
      }
    };
    const st = d.style;
    if (d.kind === 'car') {
      const y0 = st === 'monster' ? 1.5 : R * 0.65;
      const lowH = st === 'van' || st === 'icecream' ? H * 0.55 : H * 0.42;
      bx(b, W, lowH, L, 0, y0 + lowH / 2, 0, c);
      // bumpers
      bx(b, W * 1.02, 0.18, 0.2, 0, y0 + 0.12, L / 2, lam(0x2a2a2a)); bx(b, W * 1.02, 0.18, 0.2, 0, y0 + 0.12, -L / 2, lam(0x2a2a2a));
      const topY = y0 + lowH;
      if (st === 'van' || st === 'icecream') {
        const ch = H - lowH - y0 + 0.2;
        bx(b, W * 0.98, ch, L * 0.75, 0, topY + ch / 2, -L * 0.12, c);
        bx(b, W * 0.9, ch * 0.55, 0.1, 0, topY + ch * 0.55, L * 0.26, glass);
        bx(b, W * 0.96, ch * 0.7, L * 0.22, 0, topY + ch * 0.35, L * 0.36, c);
        bx(b, W * 1.0, ch * 0.4, L * 0.5, 0, topY + ch * 0.5, -L * 0.1, glass).scale.x = W * 1.005;
        if (st === 'icecream') {
          bx(b, W * 1.01, 0.4, L * 0.7, 0, topY - 0.1, -L * 0.1, lam(0xff9ad5));
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 8), lam(0xe0a050)); cone.rotation.x = Math.PI; cone.position.set(0, topY + ch + 0.6, -L * 0.15); b.add(cone);
          const sc = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), lam(0xffb3c7)); sc.position.set(0, topY + ch + 1.3, -L * 0.15); b.add(sc);
        } else bx(b, W * 1.01, 0.25, L * 0.75, 0, topY + 0.3, -L * 0.12, lam(0xffffff));
      } else if (st === 'golf') {
        bx(b, W * 0.9, 0.5, 0.6, 0, topY + 0.25, -0.3, lam(0x404040));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(b, 0.06, 1.0, 0.06, sx * W * 0.42, topY + 0.5, sz * L * 0.35, lam(0xdddddd));
        bx(b, W, 0.08, L * 0.85, 0, topY + 1.02, 0, lam(0x30c0a0));
      } else {
        const cabL = st === 'sports' || st === 'super' ? 0.38 : st === 'limo' ? 0.62 : 0.5;
        const cabH = H - topY;
        const cz = st === 'sports' || st === 'super' ? -L * 0.06 : -L * 0.05;
        bx(b, W * 0.86, cabH * 0.85, L * cabL, 0, topY + cabH * 0.42, cz, glass);
        bx(b, W * 0.84, 0.1, L * cabL * 0.85, 0, topY + cabH * 0.85, cz, c);
        if (st === 'super' || st === 'sports') bx(b, W * 0.9, 0.08, 0.4, 0, topY + 0.35, -L / 2 + 0.2, c); // spoiler
        if (st === 'super') for (const s of [-1, 1]) bx(b, 0.1, 0.3, 0.1, s * W * 0.35, topY + 0.18, -L / 2 + 0.2, lam(0x222222));
        if (st === 'taxi') { bx(b, 0.7, 0.25, 0.35, 0, topY + cabH * 0.85 + 0.15, cz, bas(0xfff0a0)); bx(b, W * 1.005, 0.1, L * 0.98, 0, topY - 0.15, 0, lam(0x111111)); }
        if (st === 'police') {
          bx(b, W * 1.01, lowH * 0.6, L * 0.4, 0, y0 + lowH * 0.45, 0, lam(0x111a3a));
          bx(b, 1.2, 0.14, 0.32, 0, topY + cabH * 0.85 + 0.1, cz, lam(0x222222));
          this.sirenLights.push(bx(b, 0.5, 0.16, 0.3, -0.32, topY + cabH * 0.85 + 0.15, cz, bas(0xff1030)), bx(b, 0.5, 0.16, 0.3, 0.32, topY + cabH * 0.85 + 0.15, cz, bas(0x1040ff)));
        }
        if (st === 'muscle') { bx(b, 0.5, 0.15, 0.8, 0, topY + 0.05, L * 0.25, lam(0x333333)); bx(b, 0.3, lowH * 1.01, L * 1.001, 0.25, y0 + lowH / 2, 0, lam(0xffffff)); }
        if (st === 'monster') {
          for (const s of [-1, 1]) bx(b, 0.2, 1.0, 0.2, s * W * 0.3, 1.1, 0, lam(0x888888));
          bx(b, W * 0.5, 0.3, L * 0.8, 0, 1.0, 0, lam(0x333333));
        }
      }
      lights(L / 2 + 0.01, -L / 2 - 0.01, y0 + lowH * 0.65, W * 0.33);
      const wz = L / 2 - R - (st === 'monster' ? 0.2 : 0.35), wx = W / 2 - (st === 'monster' ? -0.15 : 0.12);
      const wr = R, ww = st === 'monster' ? 0.8 : 0.3;
      wheel(wx, wz, wr, ww, true); wheel(-wx, wz, wr, ww, true); wheel(wx, -wz, wr, ww); wheel(-wx, -wz, wr, ww);
      if (st === 'limo') { wheel(wx, 0, wr, ww); wheel(-wx, 0, wr, ww); }
    } else if (d.kind === 'bike') {
      bx(b, 0.25, 0.35, 1.3, 0, 0.75, 0, c); bx(b, 0.3, 0.25, 0.6, 0, 0.95, -0.25, lam(0x111111));
      bx(b, 0.06, 0.6, 0.06, 0, 0.9, 0.75, lam(0xcccccc)); bx(b, 0.7, 0.05, 0.05, 0, 1.2, 0.72, lam(0x222222));
      this.headlights.push(bx(b, 0.18, 0.14, 0.05, 0, 1.0, 0.85, bas(0xfff6d0)));
      bx(b, 0.3, 0.06, 0.4, 0, 0.92, 0.55, bas(this.color)); // neon trim
      wheel(0, 0.85, R, 0.16, true); wheel(0, -0.8, R, 0.2);
    } else if (d.kind === 'tank') {
      bx(b, W * 0.75, 0.9, L, 0, 0.95, 0, c);
      bx(b, W * 0.7, 0.4, L * 0.25, 0, 1.0, L * 0.5, c).rotation.x = -0.5;
      for (const s of [-1, 1]) { bx(b, 0.7, 1.0, L, s * (W / 2 - 0.35), 0.5, 0, lam(0x2a2a22)); for (let i = 0; i < 5; i++) wheel(s * (W / 2 - 0.35), -L / 2 + 0.8 + i * (L - 1.6) / 4, 0.42, 0.72); }
      const t = new THREE.Group(); t.position.y = 1.6; b.add(t); this.turret = t;
      bx(t, 2.2, 0.8, 2.8, 0, 0.3, -0.2, c); const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.6, 10), lam(0x3a4a2a));
      barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.35, 2.8); t.add(barrel);
      bx(t, 0.6, 0.3, 0.6, 0.5, 0.85, -0.6, lam(0x3a4a2a));
    } else if (d.kind === 'heli') {
      bx(b, W, 1.7, 4.2, 0, 1.5, 0.4, c); bx(b, W * 0.9, 1.2, 1.4, 0, 1.7, 2.6, glass);
      bx(b, 0.5, 0.5, 4.6, 0, 2.0, -3.8, c); bx(b, 0.12, 1.3, 0.9, 0, 2.6, -6.0, c);
      for (const s of [-1, 1]) { bx(b, 0.1, 0.1, 4.2, s * 1.0, 0.1, 0.4, lam(0x333333)); bx(b, 0.08, 0.5, 0.08, s * 1.0, 0.35, 1.5, lam(0x333333)); bx(b, 0.08, 0.5, 0.08, s * 1.0, 0.35, -0.8, lam(0x333333)); }
      if (d.style === 'policeheli') { bx(b, W * 1.01, 0.4, 4.0, 0, 1.2, 0.4, lam(0xffffff)); this.sirenLights.push(bx(b, 0.3, 0.2, 0.3, 0, 2.45, 0, bas(0xff1030))); }
      const r = new THREE.Group(); r.position.set(0, 2.55, 0.4); b.add(r); this.rotor = r;
      bx(r, 0.25, 0.25, 0.25, 0, 0, 0, lam(0x222222)); bx(r, 10, 0.06, 0.35, 0, 0.1, 0, lam(0x222222)); bx(r, 0.35, 0.06, 10, 0, 0.1, 0, lam(0x222222));
      const tr = new THREE.Group(); tr.position.set(0.15, 2.6, -6.1); b.add(tr); this.tailRotor = tr;
      bx(tr, 0.05, 1.6, 0.15, 0, 0, 0, lam(0x222222));
    } else if (d.kind === 'boat') {
      bx(b, W, 0.8, L * 0.75, 0, 0.3, -L * 0.12, c);
      const bow = bx(b, W * 0.72, 0.8, L * 0.38, 0, 0.3, L * 0.33, c); bow.rotation.y = Math.PI / 4; bow.scale.set(W * 0.72, 0.8, W * 0.72);
      bx(b, W * 0.9, 0.1, L * 0.6, 0, 0.72, -L * 0.1, lam(0xe8d8c0));
      bx(b, W * 0.8, 0.5, 0.08, 0, 1.0, L * 0.12, glass).rotation.x = -0.5;
      bx(b, 0.5, 0.9, 0.5, 0, 0.6, -L / 2, lam(0x222222));
      bx(b, W * 1.01, 0.12, L * 0.75, 0, 0.45, -L * 0.12, bas(0xff2bd6));
    } else if (d.kind === 'ufo') {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 4, 0.9, 24), lam(0xb8c0c8)); disc.position.y = 1.4; b.add(disc);
      const under = new THREE.Mesh(new THREE.CylinderGeometry(4, 2.2, 0.6, 24), lam(0x8890a0)); under.position.y = 0.65; b.add(under);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x80ffd0, emissive: 0x206050, transparent: true, opacity: 0.8 }));
      dome.position.y = 1.85; b.add(dome);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const l = bx(b, 0.35, 0.2, 0.35, Math.cos(a) * 3.6, 1.0, Math.sin(a) * 3.6, bas(i % 2 ? 0x39ff88 : 0xff2bd6)); this.sirenLights.push(l); }
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 6, 40, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x9dff60, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      beam.position.y = -19.5; beam.visible = false; b.add(beam); this.beam = beam;
    }
  }

  /** Seat transform for a driver (local to body). */
  seat(): { x: number; y: number; z: number; pose: 'sit' | 'bike'; visible: boolean } {
    const d = this.def;
    switch (d.kind) {
      case 'bike': return { x: 0, y: 0.25, z: -0.25, pose: 'bike', visible: true };
      case 'tank': return { x: 0, y: 1.4, z: -0.4, pose: 'sit', visible: false };
      case 'ufo': return { x: 0, y: 1.3, z: 0, pose: 'sit', visible: true };
      case 'heli': return { x: 0.45, y: 0.9, z: 2.2, pose: 'sit', visible: true };
      case 'boat': return { x: 0.4, y: 0.25, z: -0.2, pose: 'sit', visible: true };
      default: {
        const y0 = d.style === 'monster' ? 1.5 : d.wheelR * 0.65;
        const z = d.style === 'van' || d.style === 'icecream' ? d.len * 0.22 : d.style === 'golf' ? -0.1 : d.style === 'limo' ? d.len * 0.18 : -0.15;
        return { x: d.wid * 0.22, y: y0 - 0.15, z, pose: 'sit', visible: true };
      }
    }
  }

  enter(a: Actor) {
    if (this.driver && this.driver !== a) this.eject(this.driver, false);
    this.driver = a; a.vehicle = this;
    const s = this.seat();
    const d = a.dude; if (d.ragdoll) d.endRagdoll();
    this.body.add(d.root); d.root.position.set(s.x, s.y, s.z); d.root.rotation.set(0, 0, 0);
    d.root.visible = s.visible; a.pose = s.pose; a.vel.set(0, 0, 0);
    d.hips.position.y = s.pose === 'bike' ? 0.75 : 0.5;
    this.idleTime = 0;
  }
  /** Remove actor from vehicle, placing it beside. */
  eject(a: Actor, thrown: boolean) {
    if (a.vehicle !== this) return;
    if (this.driver === a) this.driver = null;
    a.vehicle = null;
    const d = a.dude; G.scene.add(d.root); d.root.visible = true;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = fz, lz = -fx; // visual left
    let px = this.pos.x + lx * (this.def.wid / 2 + 0.9), pz = this.pos.z + lz * (this.def.wid / 2 + 0.9);
    if (this.flies && this.pos.y - G.world.groundAt(this.pos.x, this.pos.z, this.pos.y) > 3) { px = this.pos.x + lx * 2; pz = this.pos.z + lz * 2; }
    if (G.world.collide(px, pz, 0.45, this.pos.y, 1.8, COL)) { px = this.pos.x - lx * (this.def.wid / 2 + 0.9); pz = this.pos.z - lz * (this.def.wid / 2 + 0.9); }
    a.pos.set(px, Math.max(this.pos.y + (this.flies ? 0 : 0.1), G.world.groundAt(px, pz, this.pos.y + 1)), pz);
    a.heading = this.heading; a.pose = 'idle'; a.vel.copy(this.vel);
    d.root.position.copy(a.pos); d.root.rotation.set(0, a.heading, 0);
    if (thrown || this.speed > 9) a.ragdoll(lx * 4, 3, lz * 4);
  }

  damage(dmg: number, by: Actor | null) {
    if (this.dead) return;
    if (this.driver?.isPlayer && G.cheats.strongCar) return;
    this.hp -= dmg; if (by) this.lastHitBy = by;
    if (this.hp <= 0 && this.burning <= 0) { this.burning = this.def.kind === 'tank' || this.def.kind === 'ufo' ? 0.4 : 3.5; }
  }

  explode() {
    if (this.dead) return;
    this.dead = true; this.burning = 0; this.wreckTime = 0;
    const occupants = [this.driver, ...this.passengers].filter(Boolean) as Actor[];
    for (const o of occupants) this.eject(o, true);
    G.combat.explode(this.pos.clone().setY(this.pos.y + 1), 8, 140, this.lastHitBy);
    if (this.lastHitBy?.isPlayer) G.stats.carsBlown++;
    this.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material !== glass) m.material = wreckMat; });
    this.vel.y += 9; this.tumbleV = rand(-4, 4);
    this.siren = false; if (this.beam) this.beam.visible = false;
    this.ai = null;
  }

  update(dt: number) {
    if (this.burning > 0) {
      this.burning -= dt;
      if (Math.random() < dt * 30) G.fx.fire(this.pos.x + rand(-0.6, 0.6), this.pos.y + this.def.hei, this.pos.z + rand(-0.6, 0.6), 1.2);
      if (this.burning <= 0) this.explode();
    } else if (!this.dead && this.hp < this.def.hp * 0.3 && Math.random() < dt * 8) {
      G.fx.smoke(this.pos.x, this.pos.y + this.def.hei, this.pos.z, 1.5, 0.35);
    }
    if (this.dead) {
      this.wreckTime += dt; this.throttle = 0; this.steer = 0; this.fire = false; this.up = 0;
      if (Math.random() < dt * 6 && this.wreckTime < 12) G.fx.smoke(this.pos.x, this.pos.y + 1, this.pos.z, 2, 0.5);
    }
    if (this.ai && !this.dead) this.ai.update(this, dt);
    const k = this.def.kind;
    if (k === 'heli' || k === 'ufo') this.updateAir(dt);
    else this.updateGround(dt);
    // siren lights
    if (this.sirenLights.length) {
      const t = G.time * (k === 'ufo' ? 3 : 8);
      this.sirenLights.forEach((l, i) => { l.visible = k === 'ufo' ? ((Math.floor(t) + i) % 2 === 0) : (this.siren && (Math.floor(t) + i) % 2 === 0); });
    }
    this.syncMesh(dt);
  }

  private updateGround(dt: number) {
    const d = this.def, W = G.world;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = fz, rz = -fx;
    let vF = this.vel.x * fx + this.vel.z * fz, vS = this.vel.x * rx + this.vel.z * rz;
    const ground0 = W.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.3);
    const isBoat = d.kind === 'boat';
    let onGround = this.pos.y <= ground0 + 0.12;
    const inWater = W.isWater(this.pos.x, this.pos.z) && this.pos.y < WATER_Y + 0.4;
    if (isBoat) onGround = inWater || onGround;
    const playerDriven = this.driver?.isPlayer;
    let maxS = d.maxSpeed, acc = d.accel;
    if (this.boost && playerDriven) { maxS *= 1.5; acc *= 2.2; if (Math.random() < 0.6) G.fx.fire(this.pos.x - fx * d.len / 2, this.pos.y + 0.5, this.pos.z - fz * d.len / 2, 0.6, 0xff2bd6); }
    if (this.flyMode) onGround = false;
    if (onGround && !this.dead && this.sinking === 0) {
      const th = this.throttle;
      if (th > 0) { if (vF < -0.5) vF += 25 * th * dt; else if (vF < maxS) vF += acc * th * (1 - (vF / maxS) * 0.6) * dt; }
      else if (th < 0) { if (vF > 0.5) vF += 28 * th * dt; else if (vF > -maxS * 0.35) vF += acc * 0.7 * th * dt; }
      else vF -= Math.sign(vF) * Math.min(Math.abs(vF), (isBoat ? 2 : 3.5) * dt);
      if (vF > maxS) vF -= (vF - maxS) * 2 * dt;
      vF *= 1 - 0.04 * dt;
      const grip = this.handbrake ? 1.2 : d.grip * (isBoat ? 1 : 1);
      vS *= Math.exp(-grip * dt);
      if (this.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 6 * dt);
      const sp01 = clamp(Math.abs(vF) / maxS, 0, 1);
      const yaw = this.steer * d.turn * clamp(vF / 5, -1, 1) * (1 - 0.45 * sp01) * (this.handbrake ? 1.5 : 1);
      this.heading += yaw * dt;
      // skid marks / dust
      if (Math.abs(vS) > 6 && !isBoat && Math.random() < 0.5) G.fx.smoke(this.pos.x - fx * d.len * 0.4, this.pos.y + 0.2, this.pos.z - fz * d.len * 0.4, 1.2, 0.25, 0xdddddd);
      if (isBoat && Math.abs(vF) > 5 && Math.random() < 0.7) G.fx.splash(this.pos.x - fx * d.len * 0.5, WATER_Y + 0.2, this.pos.z - fz * d.len * 0.5, 1);
    } else if (!this.dead) {
      this.heading += this.steer * 0.8 * dt; // air control
      if (this.flyMode) {
        vF += this.throttle * acc * dt; vF *= 1 - 0.3 * dt; vS *= 1 - 2 * dt; this.heading += this.steer * 1.2 * dt;
      }
    }
    if (isBoat && !inWater) { vF *= Math.exp(-5 * dt); vS *= Math.exp(-5 * dt); }
    this.vel.x = fx * vF + rx * vS; this.vel.z = fz * vF + rz * vS;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    // vertical
    const g = W.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.3);
    if (isBoat && W.isWater(this.pos.x, this.pos.z)) {
      const target = WATER_Y - 0.15 + Math.sin(G.time * 2 + this.pos.x * 0.1) * 0.08;
      if (this.pos.y > target + 0.3) { this.vel.y -= G.gravity * dt; this.pos.y += this.vel.y * dt; if (this.pos.y < target) { if (this.vel.y < -6) G.fx.splash(this.pos.x, WATER_Y, this.pos.z, 8); this.pos.y = target; this.vel.y = 0; } this.airborne = this.pos.y > target + 0.3; }
      else { this.pos.y = target; this.vel.y = 0; this.airborne = false; }
    } else if (this.flyMode) {
      this.vel.y += this.up * 14 * dt; this.vel.y *= 1 - 1.5 * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y < g) { this.pos.y = g; this.vel.y = 0; this.flyMode = false; }
      this.airborne = true;
    } else if (!this.airborne && g >= this.pos.y - 0.6 && g <= this.pos.y + 0.8) {
      const vyG = (g - this.pos.y) / Math.max(dt, 1e-3);
      this.pos.y = g; this.vel.y = clamp(vyG, -4, 25);
    } else {
      if (!this.airborne) { this.airborne = true; this.airTime = 0; this.airMaxY = this.pos.y; }
      this.vel.y -= G.gravity * dt; this.pos.y += this.vel.y * dt;
      this.airMaxY = Math.max(this.airMaxY, this.pos.y);
      if (this.pos.y <= g) {
        if (this.vel.y < -14) { this.damage((-this.vel.y - 14) * 8, null); audio.crash(0.6); G.cam?.shake(0.3); }
        if (this.vel.y < -5) G.fx.dust(this.pos.x, g, this.pos.z, 6);
        this.pos.y = g; this.vel.y = 0; this.airborne = false;
        this.onLand();
      }
      this.airTime += dt;
    }
    if (!this.airborne) { this.airTime = 0; }
    // sinking non-boats
    if (!isBoat && W.isWater(this.pos.x, this.pos.z) && this.pos.y < WATER_Y + 0.2) {
      if (this.sinking === 0) G.fx.splash(this.pos.x, WATER_Y, this.pos.z, 12);
      this.sinking += dt; this.vel.multiplyScalar(1 - 3 * dt); this.pos.y = Math.max(-3.5, this.pos.y - dt * 0.6);
      if (this.sinking > 2.5 && this.driver) { const a = this.driver; this.eject(a, false); a.pos.y = WATER_Y - 0.75; }
    } else this.sinking = 0;
    this.collideWorld(dt);
  }
  /** Stunt bonus on landing. */
  private onLand() {
    if (!this.driver?.isPlayer) return;
    const t = this.airTime;
    if (t > 1.1) {
      const reward = Math.floor(t * t * 120 + (this.airMaxY - this.pos.y) * 40) * 5;
      G.player.money += reward; G.stats.stunts++; G.stats.bestAir = Math.max(G.stats.bestAir, t);
      const label = t > 3.5 ? '¡¡SALTO INSANO!!' : t > 2.2 ? '¡SÚPER SALTO!' : '¡SALTO!';
      G.big(`${label}<small>${t.toFixed(1)} s en el aire · +$${reward}</small>`, '#ffe600', 2200);
      audio.stunt();
    }
  }

  private collideWorld(dt: number) {
    const d = this.def, W = G.world;
    if (this.pos.y > 400) this.pos.y = 400;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const r = d.wid / 2 + 0.05;
    const off = Math.max(0, d.len / 2 - r);
    const n = this.flies ? 1 : off > 0.3 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const o = n === 1 ? 0 : (i - (n - 1) / 2) * (2 * off / (n - 1));
      const cx = this.pos.x + fx * o, cz = this.pos.z + fz * o;
      if (W.collide(cx, cz, this.flies ? d.len * 0.45 : r, this.pos.y, d.hei, COL)) {
        this.pos.x += COL.x; this.pos.z += COL.z;
        const vn = this.vel.x * COL.nx + this.vel.z * COL.nz;
        if (vn < 0) {
          this.vel.x -= COL.nx * vn * 1.35; this.vel.z -= COL.nz * vn * 1.35;
          const imp = -vn;
          if (imp > 7) {
            this.damage(imp * imp * 0.25 * (d.kind === 'tank' ? 0.1 : 1), null);
            audio.crash(Math.min(1, imp / 25) * (this.driver?.isPlayer ? 1 : 0.4));
            if (this.driver?.isPlayer) G.cam.shake(Math.min(0.6, imp / 40));
            G.fx.sparks(cx - COL.nx * r, this.pos.y + 0.6, cz - COL.nz * r, 8);
            if (d.kind === 'bike' && imp > 11 && this.driver) {
              const a = this.driver; this.eject(a, false);
              a.ragdoll(this.vel.x * 0.5 - COL.nx * imp * 0.9, 6, this.vel.z * 0.5 - COL.nz * imp * 0.9); a.hit(imp, 0, 0, 0, null);
            }
          }
        }
      }
    }
    void dt;
  }

  private updateAir(dt: number) {
    const d = this.def, W = G.world;
    const g = W.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.2);
    const alive = !this.dead && !!this.driver;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    if (alive) {
      const maxS = d.maxSpeed * (this.boost ? 1.6 : 1);
      const tx = fx * this.throttle * maxS, tz = fz * this.throttle * maxS;
      const k = Math.min(1, (d.kind === 'ufo' ? 2.5 : 1.2) * dt);
      this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
      this.vel.y += (this.up * (d.kind === 'ufo' ? 16 : 11) - this.vel.y) * Math.min(1, 2.5 * dt);
      this.heading += this.steer * (d.kind === 'ufo' ? 2.4 : 1.6) * dt;
    } else {
      this.vel.y -= G.gravity * dt * (this.dead ? 1 : 0.6);
      this.vel.x *= 1 - 0.5 * dt; this.vel.z *= 1 - 0.5 * dt;
      if (this.dead) this.heading += 3 * dt;
    }
    this.pos.addScaledVector(this.vel, dt);
    if (this.pos.y <= g) {
      if (this.vel.y < -12) { this.damage(-this.vel.y * 20, null); audio.crash(); }
      this.pos.y = g; this.vel.y = Math.max(0, this.vel.y); this.vel.x *= 1 - 4 * dt; this.vel.z *= 1 - 4 * dt;
      this.airborne = false;
    } else this.airborne = this.pos.y > g + 0.5;
    if (W.isWater(this.pos.x, this.pos.z) && this.pos.y < WATER_Y + 0.5) { this.pos.y = WATER_Y + 0.5; this.vel.y = Math.max(0, this.vel.y); if (!alive) { this.sinking += dt; } }
    if (this.rotor) this.rotor.rotation.y += dt * (alive ? 28 : 6);
    if (this.tailRotor) this.tailRotor.rotation.x += dt * (alive ? 40 : 6);
    // tractor beam
    if (this.beam) {
      this.beamOn = this.fire && alive; this.beam.visible = this.beamOn;
      if (this.beamOn) {
        for (const a of G.actors) {
          if (a === this.driver || a.vehicle) continue;
          const dx = a.pos.x - this.pos.x, dz = a.pos.z - this.pos.z;
          if (dx * dx + dz * dz < 36 && a.pos.y < this.pos.y && a.pos.y > this.pos.y - 42) {
            if (!a.ragdolled) a.ragdoll(0, 4, 0); else a.dude.impulse(-dx * 0.08, 0.5 + (this.pos.y - a.pos.y < 3 ? -0.45 : 0), -dz * 0.08);
          }
        }
        for (const v of G.vehicles) {
          if (v === this || v.flies) continue;
          const dx = v.pos.x - this.pos.x, dz = v.pos.z - this.pos.z;
          if (dx * dx + dz * dz < 40 && v.pos.y < this.pos.y - 3 && v.pos.y > this.pos.y - 42) {
            v.vel.y = Math.min(v.vel.y + 30 * dt, 8); v.vel.x -= dx * dt; v.vel.z -= dz * dt; v.airborne = true; v.tumbleV += dt * 2;
          }
        }
      }
    }
    this.collideWorld(dt);
  }

  private syncMesh(dt: number) {
    const d = this.def, W = G.world;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.heading;
    const fwd = this.fwdSpeed;
    // pitch/roll visuals
    let tp = 0, tr = 0;
    if (this.flies) { tp = this.def.kind === 'ufo' ? 0 : this.throttle * 0.22 * (this.dead ? 0 : 1); tr = -this.steer * 0.15; }
    else if (this.airborne) { tp = clamp(-this.vel.y * 0.03, -0.6, 0.6); }
    else if (d.kind !== 'boat') {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading), hl = d.len * 0.4;
      const hf = W.groundAt(this.pos.x + fx * hl, this.pos.z + fz * hl, this.pos.y + 0.6), hb = W.groundAt(this.pos.x - fx * hl, this.pos.z - fz * hl, this.pos.y + 0.6);
      tp = Math.atan2(hb - hf, hl * 2);
      const lat = this.vel.x * Math.cos(this.heading) - this.vel.z * Math.sin(this.heading);
      tr = clamp(lat * 0.01, -0.08, 0.08) + (d.kind === 'bike' ? clamp(this.steer * fwd * 0.02, -0.5, 0.5) : 0);
    } else { tp = clamp(-fwd * 0.006, -0.2, 0) + Math.sin(G.time * 2) * 0.02; tr = -this.steer * 0.1 * clamp(fwd / 10, 0, 1); }
    const k = Math.min(1, dt * 8);
    this.pitch += (tp - this.pitch) * k; this.roll += (tr - this.roll) * k;
    // tumble (explosions / beam)
    this.tumble += this.tumbleV * dt;
    if (!this.airborne) { this.tumbleV *= 0.8; this.tumble *= 1 - Math.min(1, dt * 6); }
    this.body.rotation.set(this.pitch, 0, this.roll + this.tumble);
    this.wheelSpin += (fwd / Math.max(0.2, d.wheelR)) * dt;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;
    for (const fw of this.frontWheels) fw.rotation.y = this.steer * 0.45;
    if (this.turret) this.turret.rotation.y = wrapAngle(this.turretYaw - this.heading);
    for (const h of this.headlights) h.visible = !this.dead;
    void TMPV;
  }

  remove() {
    if (this.removed) return;
    this.removed = true;
    if (this.driver) this.driver.remove();
    for (const p of this.passengers) p.remove();
    G.scene.remove(this.group);
    const i = G.vehicles.indexOf(this); if (i >= 0) G.vehicles.splice(i, 1);
  }
}

/** Resolve vehicle-vehicle and vehicle-actor contacts. */
export function resolveContacts(dt: number) {
  const V = G.vehicles;
  for (let i = 0; i < V.length; i++) {
    const a = V[i];
    for (let j = i + 1; j < V.length; j++) {
      const b = V[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const reach = (a.def.len + b.def.len) / 2 + 0.5;
      if (dx * dx + dz * dz > reach * reach) continue;
      if (Math.abs(a.pos.y - b.pos.y) > Math.max(a.def.hei, b.def.hei)) continue;
      pairCircles(a, b);
    }
    // actors
    if (a.removed) continue;
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    const hw = a.def.wid / 2 + 0.3, hl = a.def.len / 2 + 0.3;
    for (const p of G.actors) {
      if (p.vehicle || p.removed) continue;
      const dx = p.pos.x - a.pos.x, dz = p.pos.z - a.pos.z;
      if (dx * dx + dz * dz > (hl + 1) * (hl + 1)) continue;
      if (p.pos.y > a.pos.y + a.def.hei + (a.flies ? 1.5 : 0) || p.pos.y + 1.7 < a.pos.y) continue;
      const lz = dx * fx + dz * fz, lx = dx * fz - dz * fx;
      if (Math.abs(lx) > hw || Math.abs(lz) > hl) continue;
      const rel = Math.hypot(a.vel.x - p.vel.x, a.vel.z - p.vel.z, Math.min(0, a.vel.y) * 1.5);
      if (rel > 4.5 && !a.flies) {
        if (!p.ragdolled || rel > 8) {
          const dmg = (rel - 3) * 3.2 * (a.def.mass > 2 ? 2 : 1);
          p.hit(dmg, a.vel.x * 1.1, 3 + rel * 0.25, a.vel.z * 1.1, a.driver, true);
          if (a.driver?.isPlayer) audio.punch();
          if (a.driver?.isPlayer && G.cheats.superPunch) p.dude.impulse(a.vel.x * 2, 15, a.vel.z * 2);
        }
      } else if (!p.ragdolled) {
        // push out along smallest penetration
        const px = hw - Math.abs(lx), pz = hl - Math.abs(lz);
        if (px < pz) { const s = Math.sign(lx) * px; p.pos.x += fz * s; p.pos.z += -fx * s; }
        else { const s = Math.sign(lz) * pz; p.pos.x += fx * s; p.pos.z += fz * s; }
      }
    }
  }
  void dt;
}

function circles(v: Vehicle, out: number[]) {
  const r = v.def.wid / 2; const off = Math.max(0, v.def.len / 2 - r);
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  out.length = 0;
  if (off < 0.3 || v.flies) { out.push(v.pos.x, v.pos.z, v.flies ? v.def.len * 0.45 : r); return; }
  out.push(v.pos.x + fx * off, v.pos.z + fz * off, r, v.pos.x, v.pos.z, r, v.pos.x - fx * off, v.pos.z - fz * off, r);
}
const CA: number[] = [], CB: number[] = [];
function pairCircles(a: Vehicle, b: Vehicle) {
  circles(a, CA); circles(b, CB);
  for (let i = 0; i < CA.length; i += 3) for (let j = 0; j < CB.length; j += 3) {
    const dx = CB[j] - CA[i], dz = CB[j + 1] - CA[i + 1], rr = CA[i + 2] + CB[j + 2];
    const d2 = dx * dx + dz * dz; if (d2 >= rr * rr || d2 < 1e-6) continue;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = rr - d;
    const ma = a.dead ? a.def.mass * 0.7 : a.def.mass, mb = b.def.mass;
    const ta = mb / (ma + mb), tb = ma / (ma + mb);
    a.pos.x -= nx * pen * ta; a.pos.z -= nz * pen * ta; b.pos.x += nx * pen * tb; b.pos.z += nz * pen * tb;
    const rvx = b.vel.x - a.vel.x, rvz = b.vel.z - a.vel.z; const vn = rvx * nx + rvz * nz;
    if (vn < 0) {
      const j2 = -(1.3) * vn / (1 / ma + 1 / mb);
      a.vel.x -= (j2 / ma) * nx; a.vel.z -= (j2 / ma) * nz; b.vel.x += (j2 / mb) * nx; b.vel.z += (j2 / mb) * nz;
      const imp = -vn;
      if (imp > 6) {
        const crushA = b.def.mass > 2.5 && a.def.mass < 2.5, crushB = a.def.mass > 2.5 && b.def.mass < 2.5;
        a.damage(imp * imp * 0.18 * (crushA ? 8 : 1) * (mb / ma) ** 0.5, b.driver); b.damage(imp * imp * 0.18 * (crushB ? 8 : 1) * (ma / mb) ** 0.5, a.driver);
        if (crushA) { a.vel.y += 6; a.tumbleV += 3; } if (crushB) { b.vel.y += 6; b.tumbleV += 3; }
        if (a.driver?.isPlayer || b.driver?.isPlayer) { audio.crash(Math.min(1, imp / 25)); G.cam.shake(Math.min(0.5, imp / 40)); }
        G.fx.sparks((CA[i] + CB[j]) / 2, a.pos.y + 0.7, (CA[i + 1] + CB[j + 1]) / 2, 10);
        if (a.driver?.isPlayer && b.driver && !b.driver.isPlayer) b.lastHitBy = a.driver;
        if (b.driver?.isPlayer && a.driver && !a.driver.isPlayer) a.lastHitBy = b.driver;
      }
    }
    return;
  }
}
