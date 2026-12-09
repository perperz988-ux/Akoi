import * as THREE from 'three';
import { canvasTex } from './geo';
import type { World } from './world';
import { WATER_Y } from './world';

export interface Look { skin: number; shirt: number; pants: number; hair: number; pattern: 'plain' | 'hawaii' | 'stripes' | 'suit' | 'cop'; glasses: boolean; hat?: number; shoes?: number; hairStyle?: 'short' | 'tall' | 'bald' | 'cap' | 'mohawk' }

const matCache = new Map<string, THREE.Material>();
function lam(color: number) {
  const k = 'c' + color; let m = matCache.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(k, m); }
  return m;
}
function patternMat(pattern: string, color: number) {
  if (pattern === 'plain') return lam(color);
  const k = pattern + color; let m = matCache.get(k);
  if (m) return m;
  const base = '#' + color.toString(16).padStart(6, '0');
  const tex = canvasTex(64, 64, (c) => {
    c.fillStyle = base; c.fillRect(0, 0, 64, 64);
    if (pattern === 'hawaii') {
      const cols = ['#ffffff', '#ffe14a', '#ff4fa0', '#3dbf5a'];
      for (let i = 0; i < 14; i++) {
        const x = (i * 37) % 64, y = (i * 23) % 64; c.fillStyle = cols[i % 4];
        for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2; c.beginPath(); c.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.4, 0, 7); c.fill(); }
      }
    } else if (pattern === 'stripes') {
      c.fillStyle = 'rgba(255,255,255,0.75)'; for (let i = 0; i < 64; i += 12) c.fillRect(0, i, 64, 5);
    } else if (pattern === 'suit') {
      c.fillStyle = '#ffffff'; c.fillRect(26, 0, 12, 64); c.fillStyle = '#ff2bd6'; c.fillRect(30, 4, 4, 30);
    } else if (pattern === 'cop') {
      c.fillStyle = '#ffd34a'; c.fillRect(8, 10, 8, 8); c.fillStyle = '#1a2a5a'; c.fillRect(0, 54, 64, 10);
    }
  });
  tex.magFilter = THREE.NearestFilter;
  m = new THREE.MeshLambertMaterial({ map: tex }); matCache.set(k, m); return m;
}
let faceTex: THREE.Texture | null = null;
function faceMat(skin: number) {
  const k = 'face' + skin; let m = matCache.get(k);
  if (m) return m;
  if (!faceTex) faceTex = canvasTex(64, 64, (c) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#1a1020'; c.fillRect(14, 22, 9, 11); c.fillRect(41, 22, 9, 11);
    c.fillStyle = '#ffffff'; c.fillRect(16, 23, 3, 3); c.fillRect(43, 23, 3, 3);
    c.fillStyle = '#7a2030'; c.fillRect(20, 44, 24, 5); c.fillStyle = '#c04050'; c.fillRect(22, 47, 20, 3);
    c.fillStyle = 'rgba(0,0,0,0.15)'; c.fillRect(29, 30, 6, 10);
  });
  faceTex.magFilter = THREE.NearestFilter;
  m = new THREE.MeshLambertMaterial({ color: skin, map: faceTex }); matCache.set(k, m); return m;
}

const G = {
  head: new THREE.BoxGeometry(0.4, 0.4, 0.4), torso: new THREE.BoxGeometry(0.54, 0.62, 0.3),
  uarm: new THREE.BoxGeometry(0.15, 0.34, 0.15), farm: new THREE.BoxGeometry(0.13, 0.32, 0.13),
  thigh: new THREE.BoxGeometry(0.2, 0.46, 0.2), shin: new THREE.BoxGeometry(0.18, 0.46, 0.18),
  hair: new THREE.BoxGeometry(0.43, 0.14, 0.43), hairTall: new THREE.BoxGeometry(0.42, 0.34, 0.42), glasses: new THREE.BoxGeometry(0.42, 0.08, 0.04),
  cap: new THREE.BoxGeometry(0.44, 0.12, 0.44), visor: new THREE.BoxGeometry(0.4, 0.04, 0.2), mohawk: new THREE.BoxGeometry(0.08, 0.2, 0.4),
  shoe: new THREE.BoxGeometry(0.2, 0.1, 0.28), hand: new THREE.BoxGeometry(0.12, 0.12, 0.12),
};

// joint indices for ragdoll particles
const HEAD = 0, LSH = 1, RSH = 2, LEL = 3, REL = 4, LHA = 5, RHA = 6, LHI = 7, RHI = 8, LKN = 9, RKN = 10, LFT = 11, RFT = 12;
const NP = 13;

export type Pose = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'sit' | 'bike' | 'dance' | 'jetpack' | 'swim' | 'surrender' | 'getup';

export class Dude {
  root = new THREE.Group();
  hips = new THREE.Group(); chest = new THREE.Group(); neck = new THREE.Group();
  lSh = new THREE.Group(); rSh = new THREE.Group(); lEl = new THREE.Group(); rEl = new THREE.Group();
  lHip = new THREE.Group(); rHip = new THREE.Group(); lKn = new THREE.Group(); rKn = new THREE.Group();
  markers: THREE.Object3D[] = [];
  parts: THREE.Mesh[] = [];
  rag = new THREE.Group(); ragParts: THREE.Mesh[] = [];
  ragdoll = false;
  p = new Float32Array(NP * 3); o = new Float32Array(NP * 3);
  private rest: [number, number, number][] = [];
  phase = 0; punchT = 0; aimT = 0; twoHanded = false;
  weaponMesh: THREE.Object3D | null = null;
  scale = 1; headScale = 1;
  settle = 0;
  inWater = false;

  constructor(public look: Look, private scene: THREE.Scene) {
    const r = this.root;
    const skin = lam(look.skin), shirt = patternMat(look.pattern, look.shirt), pants = lam(look.pants);
    const shoes = lam(look.shoes ?? 0x222222);
    r.add(this.hips); this.hips.position.y = 0.92;
    const torso = this.mk(G.torso, shirt, this.hips, 0, 0.31, 0);
    this.hips.add(this.chest); this.chest.position.y = 0.6;
    this.chest.add(this.neck); this.neck.position.y = 0.02;
    const headMats = [skin, skin, skin, skin, faceMat(look.skin), skin];
    const head = this.mk(G.head, headMats as any, this.neck, 0, 0.21, 0);
    const hs = look.hairStyle ?? 'short';
    if (hs === 'short') this.mk(G.hair, lam(look.hair), head, 0, 0.17, -0.01, true);
    else if (hs === 'tall') this.mk(G.hairTall, lam(look.hair), head, 0, 0.25, -0.02, true);
    else if (hs === 'mohawk') this.mk(G.mohawk, lam(look.hair), head, 0, 0.28, 0, true);
    else if (hs === 'cap') { this.mk(G.cap, lam(look.hat ?? 0xff2bd6), head, 0, 0.24, 0, true); this.mk(G.visor, lam(look.hat ?? 0xff2bd6), head, 0, 0.2, 0.24, true); }
    if (look.glasses) this.mk(G.glasses, lam(0x111111), head, 0, 0.04, 0.21, true);
    for (const [sh, el, sx] of [[this.lSh, this.lEl, 1], [this.rSh, this.rEl, -1]] as [THREE.Group, THREE.Group, number][]) {
      this.chest.add(sh); sh.position.set(sx * 0.35, -0.06, 0);
      this.mk(G.uarm, shirt, sh, 0, -0.15, 0);
      sh.add(el); el.position.y = -0.32;
      this.mk(G.farm, look.pattern === 'suit' || look.pattern === 'cop' ? shirt : skin, el, 0, -0.15, 0);
      this.mk(G.hand, skin, el, 0, -0.33, 0, true);
    }
    for (const [hp, kn, sx] of [[this.lHip, this.lKn, 1], [this.rHip, this.rKn, -1]] as [THREE.Group, THREE.Group, number][]) {
      this.hips.add(hp); hp.position.set(sx * 0.13, 0, 0);
      this.mk(G.thigh, pants, hp, 0, -0.22, 0);
      hp.add(kn); kn.position.y = -0.45;
      this.mk(G.shin, pants, kn, 0, -0.22, 0);
      this.mk(G.shoe, shoes, kn, 0, -0.43, 0.04, true);
    }
    void torso;
    // joint markers (world positions for ragdoll init)
    const mark = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); this.markers.push(o); };
    mark(this.neck, 0, 0.21, 0); mark(this.lSh, 0, 0, 0); mark(this.rSh, 0, 0, 0); mark(this.lEl, 0, 0, 0); mark(this.rEl, 0, 0, 0);
    mark(this.lEl, 0, -0.32, 0); mark(this.rEl, 0, -0.32, 0); mark(this.lHip, 0, 0, 0); mark(this.rHip, 0, 0, 0);
    mark(this.lKn, 0, 0, 0); mark(this.rKn, 0, 0, 0); mark(this.lKn, 0, -0.45, 0); mark(this.rKn, 0, -0.45, 0);
    this.rest = [[0, 1.75, 0], [0.35, 1.46, 0], [-0.35, 1.46, 0], [0.35, 1.14, 0], [-0.35, 1.14, 0], [0.35, 0.82, 0], [-0.35, 0.82, 0],
      [0.13, 0.92, 0], [-0.13, 0.92, 0], [0.13, 0.47, 0], [-0.13, 0.47, 0], [0.13, 0.02, 0], [-0.13, 0.02, 0]];
    // ragdoll copies: torso, head(with children), uarmL, uarmR, farmL, farmR, thighL, thighR, shinL, shinR
    const src = [torso, head, this.lSh.children[0], this.rSh.children[0], this.lEl.children[0], this.rEl.children[0], this.lHip.children[0], this.rHip.children[0], this.lKn.children[0], this.rKn.children[0]] as THREE.Mesh[];
    for (const m of src) {
      const c = m.clone(true) as THREE.Mesh; c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); this.rag.add(c); this.ragParts.push(c);
      c.castShadow = true;
    }
    // hands & shoes for ragdoll limbs
    this.ragParts[4].add(this.handClone()); this.ragParts[5].add(this.handClone());
    this.ragParts[8].add(this.shoeClone(shoes)); this.ragParts[9].add(this.shoeClone(shoes));
    this.rag.visible = false;
    scene.add(this.root); scene.add(this.rag);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  }
  private handClone() { const h = new THREE.Mesh(G.hand, lam(this.look.skin)); h.position.y = -0.18; return h; }
  private shoeClone(m: THREE.Material) { const h = new THREE.Mesh(G.shoe, m); h.position.set(0, -0.21, 0.04); return h; }
  private mk(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number, extra = false) {
    const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); parent.add(mesh); if (!extra) this.parts.push(mesh); return mesh;
  }

  setWeapon(obj: THREE.Object3D | null, twoHanded: boolean) {
    if (this.weaponMesh) this.weaponMesh.parent?.remove(this.weaponMesh);
    this.weaponMesh = obj; this.twoHanded = twoHanded;
    if (obj) { this.rEl.add(obj); obj.position.set(0, -0.34, 0.06); }
  }
  setScale(s: number, head: number) {
    this.scale = s; this.headScale = head;
    this.root.scale.setScalar(s); this.rag.scale.setScalar(1);
    this.neck.scale.setScalar(head); this.ragParts[1].scale.setScalar(head * s);
    for (let i = 0; i < this.ragParts.length; i++) if (i !== 1) this.ragParts[i].scale.setScalar(s);
  }

  /** Procedural animation. speed in m/s. */
  animate(dt: number, pose: Pose, speed: number, aiming: boolean) {
    const t = (this.phase += dt * (pose === 'run' ? 11 : pose === 'swim' ? 4 : pose === 'dance' ? 9 : 7.5) * (pose === 'walk' ? Math.min(1.3, 0.5 + speed / 3) : 1));
    const s = Math.sin(t), c = Math.cos(t);
    let lh = 0, rh = 0, lk = 0, rk = 0, ls = 0, rs = 0, le = 0, re = 0, lsz = 0, rsz = 0, lean = 0, hipsY = 0.92, hipRotY = 0, headX = 0, hipRotZ = 0;
    if (pose === 'walk' || pose === 'run') {
      const a = pose === 'run' ? 0.9 : 0.55;
      lh = -s * a; rh = s * a; lk = Math.max(0, -c) * a * 1.4; rk = Math.max(0, c) * a * 1.4;
      ls = s * a * 0.9; rs = -s * a * 0.9; le = -0.3 - (pose === 'run' ? 0.9 : 0.1); re = le;
      lean = pose === 'run' ? 0.25 : 0.05; hipsY = 0.92 - Math.abs(c) * 0.04 * (pose === 'run' ? 2 : 1) + (pose === 'run' ? -0.04 : 0);
    } else if (pose === 'idle') {
      const b = Math.sin(t * 0.25) * 0.03; ls = b; rs = -b; le = -0.12; re = -0.12; lsz = 0.08; rsz = -0.08; hipsY = 0.92 + b * 0.3;
    } else if (pose === 'jump' || pose === 'fall') {
      lh = -0.6; rh = 0.2; lk = 1.0; rk = 0.5; ls = -0.3; rs = -0.3; lsz = 1.0; rsz = -1.0; le = -0.4; re = -0.4;
      if (pose === 'fall') { ls = Math.sin(t * 2.5) * 1.2; rs = -ls; lsz = 1.6; rsz = -1.6; lh = s * 0.5; rh = -s * 0.5; }
    } else if (pose === 'sit') {
      lh = -1.5; rh = -1.5; lk = 1.4; rk = 1.4; ls = -1.1; rs = -1.1; le = -0.3; re = -0.3; hipsY = 0.5; lsz = 0.15; rsz = -0.15;
    } else if (pose === 'bike') {
      lh = -1.2; rh = -1.2; lk = 1.6; rk = 1.6; ls = -1.2; rs = -1.2; le = -0.2; re = -0.2; hipsY = 0.75; lean = 0.4; lsz = 0.25; rsz = -0.25;
    } else if (pose === 'dance') {
      hipRotY = Math.sin(t * 0.5) * 0.6; hipRotZ = s * 0.12; lsz = 2.4 + s * 0.4; rsz = -2.4 + s * 0.4; le = -0.6 + c * 0.5; re = -0.6 - c * 0.5;
      lh = Math.max(0, s) * -0.5; rh = Math.max(0, -s) * -0.5; lk = -lh * 1.5; rk = -rh * 1.5; hipsY = 0.9 - Math.abs(s) * 0.06; headX = c * 0.2;
    } else if (pose === 'jetpack') {
      lh = 0.15 + s * 0.05; rh = 0.15 - s * 0.05; lk = 0.4; rk = 0.4; lsz = 0.5; rsz = -0.5; lean = 0.25;
    } else if (pose === 'swim') {
      lean = 1.25; ls = s * 2.5; rs = -s * 2.5 + Math.PI * 0; lh = s * 0.4; rh = -s * 0.4; hipsY = 0.35; ls = -1.4 + s * 1.3; rs = -1.4 - s * 1.3;
    } else if (pose === 'surrender') {
      lsz = 2.6; rsz = -2.6; le = -0.2; re = -0.2; ls = -0.3; rs = -0.3;
    }
    // punch / aim overlays on the right arm
    if (this.punchT > 0) {
      this.punchT -= dt; const k = Math.sin(Math.min(1, this.punchT / 0.25) * Math.PI);
      rs = -1.6 * k + rs * (1 - k); re = -0.1 * k + re * (1 - k); rsz = 0; lean += 0.15 * k;
    } else if (aiming && this.weaponMesh) {
      rs = -1.5; re = 0; rsz = 0;
      if (this.twoHanded) { ls = -1.35; le = -0.5; lsz = -0.45; }
    }
    const k = 1 - Math.exp(-dt * 18);
    const L = (g: THREE.Group, x: number, z = 0) => { g.rotation.x += (x - g.rotation.x) * k; g.rotation.z += (z - g.rotation.z) * k; };
    L(this.lHip, lh); L(this.rHip, rh); L(this.lKn, lk); L(this.rKn, rk);
    L(this.lSh, ls, lsz * 0.5); L(this.rSh, rs, rsz * 0.5); L(this.lEl, le); L(this.rEl, re);
    this.hips.position.y += (hipsY - this.hips.position.y) * k;
    this.hips.rotation.y += (hipRotY - this.hips.rotation.y) * k; this.hips.rotation.z += (hipRotZ - this.hips.rotation.z) * k;
    this.chest.rotation.x += (lean - this.chest.rotation.x) * k;
    this.neck.rotation.x += (headX - this.neck.rotation.x) * k;
  }
  punch() { this.punchT = 0.25; }

  // ---------- ragdoll (verlet) ----------
  startRagdoll(vx: number, vy: number, vz: number, spin = 1) {
    this.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (let i = 0; i < NP; i++) {
      this.markers[i].getWorldPosition(v);
      this.p[i * 3] = v.x; this.p[i * 3 + 1] = v.y; this.p[i * 3 + 2] = v.z;
      const up = (v.y - this.root.position.y) * spin; // upper body gets extra velocity -> tumble
      const dt = 1 / 60;
      this.o[i * 3] = v.x - (vx * (1 + up * 0.25)) * dt; this.o[i * 3 + 1] = v.y - vy * dt; this.o[i * 3 + 2] = v.z - (vz * (1 + up * 0.25)) * dt;
    }
    this.ragdoll = true; this.settle = 0;
    this.root.visible = false; this.rag.visible = true;
    this.buildConstraints();
    this.syncRag();
  }
  impulse(vx: number, vy: number, vz: number) {
    if (!this.ragdoll) return; const dt = 1 / 60;
    for (let i = 0; i < NP; i++) { this.o[i * 3] -= vx * dt; this.o[i * 3 + 1] -= vy * dt; this.o[i * 3 + 2] -= vz * dt; }
    this.settle = 0;
  }
  private cons: [number, number, number][] = [];
  private buildConstraints() {
    if (this.cons.length) return;
    const pairs = [[LSH, RSH], [LHI, RHI], [LSH, LHI], [RSH, RHI], [LSH, RHI], [RSH, LHI], [HEAD, LSH], [HEAD, RSH], [HEAD, LHI], [HEAD, RHI],
      [LSH, LEL], [LEL, LHA], [RSH, REL], [REL, RHA], [LHI, LKN], [LKN, LFT], [RHI, RKN], [RKN, RFT]];
    const s = this.scale;
    for (const [a, b] of pairs) {
      let ra = this.rest[a], rb = this.rest[b];
      let hsA = a === HEAD ? this.headScale : 1; void hsA;
      let d = Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2]) * s;
      if (a === HEAD) d += (this.headScale - 1) * 0.2 * s;
      this.cons.push([a, b, d]);
    }
  }
  resetConstraints() { this.cons = []; }
  stepRagdoll(dt: number, world: World, gravity: number) {
    const p = this.p, o = this.o; const g = gravity * dt * dt;
    const damp = 0.995; let energy = 0;
    this.inWater = false;
    for (let i = 0; i < NP; i++) {
      const ix = i * 3;
      const vx = (p[ix] - o[ix]) * damp, vy = (p[ix + 1] - o[ix + 1]) * damp, vz = (p[ix + 2] - o[ix + 2]) * damp;
      o[ix] = p[ix]; o[ix + 1] = p[ix + 1]; o[ix + 2] = p[ix + 2];
      p[ix] += vx; p[ix + 1] += vy + g; p[ix + 2] += vz;
      energy += vx * vx + vy * vy + vz * vz;
    }
    for (let it = 0; it < 5; it++) {
      for (const [a, b, d] of this.cons) {
        const ax = a * 3, bx = b * 3;
        const dx = p[bx] - p[ax], dy = p[bx + 1] - p[ax + 1], dz = p[bx + 2] - p[ax + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4; const f = ((l - d) / l) * 0.5;
        p[ax] += dx * f; p[ax + 1] += dy * f; p[ax + 2] += dz * f; p[bx] -= dx * f; p[bx + 1] -= dy * f; p[bx + 2] -= dz * f;
      }
      for (let i = 0; i < NP; i++) {
        const ix = i * 3; const r = 0.09 * this.scale;
        const gy = world.groundAt(p[ix], p[ix + 2], p[ix + 1]) + r;
        if (p[ix + 1] < gy) {
          p[ix + 1] = gy;
          // ground friction
          o[ix] = p[ix] - (p[ix] - o[ix]) * 0.6; o[ix + 2] = p[ix + 2] - (p[ix + 2] - o[ix + 2]) * 0.6;
          if (o[ix + 1] < p[ix + 1]) o[ix + 1] = p[ix + 1] + (p[ix + 1] - o[ix + 1]) * 0.15 * 0; // kill bounce
        }
        if (p[ix + 1] < WATER_Y && world.isWater(p[ix], p[ix + 2])) {
          this.inWater = true;
          p[ix + 1] += (WATER_Y - p[ix + 1]) * 0.08; o[ix] = p[ix] - (p[ix] - o[ix]) * 0.9; o[ix + 2] = p[ix + 2] - (p[ix + 2] - o[ix + 2]) * 0.9;
        }
      }
    }
    // building collision (cheap: per point push)
    for (let i = 0; i < NP; i += 2) {
      const ix = i * 3;
      if (world.collide(p[ix], p[ix + 2], 0.12, p[ix + 1], 0.1, COL)) { p[ix] += COL.x; p[ix + 2] += COL.z; }
    }
    if (energy < 0.0001 * NP) this.settle += dt; else this.settle = Math.max(0, this.settle - dt * 0.5);
    this.syncRag();
  }
  /** Pelvis centre (world). */
  pelvis(out: THREE.Vector3) { const p = this.p; return out.set((p[LHI * 3] + p[RHI * 3]) / 2, (p[LHI * 3 + 1] + p[RHI * 3 + 1]) / 2, (p[LHI * 3 + 2] + p[RHI * 3 + 2]) / 2); }
  headPos(out: THREE.Vector3) { return out.set(this.p[0], this.p[1], this.p[2]); }
  /** Yaw facing derived from the shoulders. */
  ragYaw() { const p = this.p; const sx = p[LSH * 3] - p[RSH * 3], sz = p[LSH * 3 + 2] - p[RSH * 3 + 2]; return Math.atan2(sx, sz) - Math.PI / 2; }
  faceUp() { const p = this.p; const sx = p[LSH * 3] - p[RSH * 3], sz = p[LSH * 3 + 2] - p[RSH * 3 + 2]; void sx; void sz; return true; }

  private syncRag() {
    const p = this.p; const P = (i: number) => V[i].set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    for (let i = 0; i < NP; i++) P(i);
    const side = S1.subVectors(V[LSH], V[RSH]).add(S2.subVectors(V[LHI], V[RHI])).normalize();
    const chest = C1.addVectors(V[LSH], V[RSH]).multiplyScalar(0.5);
    const pelvis = C2.addVectors(V[LHI], V[RHI]).multiplyScalar(0.5);
    const seg = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len?: number) => {
      const y = Y.subVectors(a, b); const l = y.length() || 1; y.divideScalar(l);
      const x = X.copy(side).addScaledVector(y, -side.dot(y)); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize();
      const z = Z.crossVectors(x, y);
      M.makeBasis(x, y, z); mesh.quaternion.setFromRotationMatrix(M);
      mesh.position.addVectors(a, b).multiplyScalar(0.5);
      void len;
    };
    const rp = this.ragParts;
    // torso: centre between chest and pelvis, slightly raised
    seg(rp[0], chest, pelvis); rp[0].position.addScaledVector(Y.subVectors(chest, pelvis).normalize(), 0.0);
    // head sits above chest along torso up
    seg(rp[1], V[HEAD], chest); rp[1].position.copy(V[HEAD]);
    seg(rp[2], V[LSH], V[LEL]); seg(rp[3], V[RSH], V[REL]); seg(rp[4], V[LEL], V[LHA]); seg(rp[5], V[REL], V[RHA]);
    seg(rp[6], V[LHI], V[LKN]); seg(rp[7], V[RHI], V[RKN]); seg(rp[8], V[LKN], V[LFT]); seg(rp[9], V[RKN], V[RFT]);
  }

  endRagdoll() {
    this.ragdoll = false; this.root.visible = true; this.rag.visible = false;
  }
  setVisible(v: boolean) { if (this.ragdoll) this.rag.visible = v; else this.root.visible = v; }
  dispose() { this.scene.remove(this.root); this.scene.remove(this.rag); }
}

const V = Array.from({ length: NP }, () => new THREE.Vector3());
const S1 = new THREE.Vector3(), S2 = new THREE.Vector3(), C1 = new THREE.Vector3(), C2 = new THREE.Vector3();
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
const COL = { x: 0, z: 0, nx: 0, nz: 0 };

export const SKINS = [0xffd9b8, 0xf1c27d, 0xc68642, 0x8d5524, 0x5c3a21, 0xffe0c4];
export function randomLook(rnd = Math.random): Look {
  const P = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  return {
    skin: P(SKINS), shirt: P([0xff4fa0, 0x30e0ff, 0xffe030, 0xffffff, 0x9d4dff, 0xff7a30, 0x3dbf5a, 0x2050ff, 0xff3030, 0x88ffcc, 0xffb3c7]),
    pants: P([0x2a3a6a, 0xf0f0f0, 0x222222, 0xc8b080, 0x6a4a3a, 0xff9ad5, 0x50a0ff]),
    hair: P([0x1a1010, 0x3a2010, 0xe8c060, 0x8a4a20, 0xff4fa0, 0xdddddd]),
    pattern: P(['plain', 'plain', 'hawaii', 'stripes', 'plain', 'hawaii']), glasses: rnd() < 0.35,
    hairStyle: P(['short', 'short', 'tall', 'bald', 'cap', 'mohawk']), hat: P([0xff2bd6, 0x00c0ff, 0xffffff, 0xff3030]),
    shoes: P([0x222222, 0xffffff, 0xff2bd6, 0x8a5a30]),
  };
}
