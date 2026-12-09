import * as THREE from 'three';
import { rand } from './util';

const MAX = 1400;
class PointsSys {
  geo = new THREE.BufferGeometry();
  pos = new Float32Array(MAX * 3); col = new Float32Array(MAX * 3); size = new Float32Array(MAX); alpha = new Float32Array(MAX);
  vel = new Float32Array(MAX * 3); life = new Float32Array(MAX); maxLife = new Float32Array(MAX); grow = new Float32Array(MAX);
  grav = new Float32Array(MAX); drag = new Float32Array(MAX); a0 = new Float32Array(MAX);
  next = 0; points: THREE.Points;
  constructor(scene: THREE.Scene, additive: boolean) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = size*scale/max(0.5,-mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d)*4.0; if(r>1.0) discard; gl_FragColor = vec4(vC, vA*(1.0-r*r)); }`,
    });
    this.points = new THREE.Points(this.geo, mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
    for (let i = 0; i < MAX; i++) this.alpha[i] = 0;
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, color: THREE.Color, a: number, grav: number, drag: number) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life; this.size[i] = size; this.grow[i] = grow; this.a0[i] = a; this.alpha[i] = a;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const t = this.life[i] / this.maxLife[i];
      const dr = 1 - this.drag[i] * dt;
      this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt; this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = Math.max(0, this.a0[i] * Math.min(1, t * 2.5));
    }
    for (const k of ['position', 'color', 'size', 'alpha']) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class Fx {
  add: PointsSys; norm: PointsSys;
  tracerGeo = new THREE.BufferGeometry(); tracerPos = new Float32Array(64 * 6); tracerCol = new Float32Array(64 * 6); tracerLife = new Float32Array(64); tracerBase = new Float32Array(64 * 3); tn = 0;
  flash: THREE.PointLight; flashT = 0;
  private c = new THREE.Color();
  constructor(scene: THREE.Scene) {
    this.add = new PointsSys(scene, true); this.norm = new PointsSys(scene, false);
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerGeo.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    lines.frustumCulled = false; scene.add(lines);
    this.flash = new THREE.PointLight(0xffa040, 0, 40, 1.5); scene.add(this.flash);
  }
  setScale(h: number) { (this.add.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.9; (this.norm.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.9; }
  tracer(a: THREE.Vector3, b: THREE.Vector3, color = 0xffe08a) {
    const i = this.tn; this.tn = (this.tn + 1) % 64;
    this.tracerPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    this.c.setHex(color); this.tracerBase.set([this.c.r, this.c.g, this.c.b], i * 3); this.tracerLife[i] = 0.08;
  }
  fire(x: number, y: number, z: number, s = 1, col = 0xff8a20) {
    this.add.spawn(x, y, z, rand(-1, 1), rand(1.5, 4), rand(-1, 1), rand(0.3, 0.6), 0.8 * s, 1.5 * s, this.c.setHex(col), 0.9, -1, 1);
  }
  smoke(x: number, y: number, z: number, s = 1, a = 0.5, col = 0x333333) {
    this.norm.spawn(x, y, z, rand(-0.5, 0.5), rand(1, 2.5), rand(-0.5, 0.5), rand(1.2, 2.2), 0.8 * s, 1.8 * s, this.c.setHex(col), a, -0.3, 0.6);
  }
  sparks(x: number, y: number, z: number, n: number, col = 0xffd060) {
    for (let i = 0; i < n; i++) this.add.spawn(x, y, z, rand(-6, 6), rand(1, 7), rand(-6, 6), rand(0.2, 0.5), 0.12, 0, this.c.setHex(col), 1, 14, 0.5);
  }
  puff(x: number, y: number, z: number, col = 0xff3050) {
    for (let i = 0; i < 6; i++) this.norm.spawn(x, y, z, rand(-1.5, 1.5), rand(0, 2), rand(-1.5, 1.5), rand(0.25, 0.45), 0.2, 0.5, this.c.setHex(col), 0.9, 6, 2);
  }
  splash(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) this.norm.spawn(x + rand(-0.5, 0.5), y, z + rand(-0.5, 0.5), rand(-2, 2), rand(2, 6), rand(-2, 2), rand(0.4, 0.8), 0.35, 0.6, this.c.setHex(0xe8fbff), 0.8, 12, 0.5);
  }
  dust(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) this.norm.spawn(x + rand(-1, 1), y + 0.2, z + rand(-1, 1), rand(-3, 3), rand(0.5, 2), rand(-3, 3), rand(0.6, 1.2), 0.7, 1.5, this.c.setHex(0xd8c8a8), 0.5, 0, 2);
  }
  muzzle(p: THREE.Vector3) { this.add.spawn(p.x, p.y, p.z, 0, 0, 0, 0.05, 0.6, 0, this.c.setHex(0xffe080), 1, 0, 0); }
  confetti(x: number, y: number, z: number, n = 30) {
    const cols = [0xff2bd6, 0x00f0ff, 0xffe600, 0x39ff88];
    for (let i = 0; i < n; i++) this.add.spawn(x, y, z, rand(-5, 5), rand(4, 10), rand(-5, 5), rand(0.8, 1.5), 0.18, 0, this.c.setHex(cols[i % 4]), 1, 9, 1);
  }
  explosion(p: THREE.Vector3, r: number) {
    for (let i = 0; i < 45; i++) {
      const a = rand(0, Math.PI * 2), e = rand(-0.2, 1), s = rand(2, 9) * r / 7;
      this.add.spawn(p.x, p.y, p.z, Math.cos(a) * s, e * s + 2, Math.sin(a) * s, rand(0.4, 0.9), rand(1, 2.2) * r / 7, 3 * r / 7, this.c.setHex(i % 3 ? 0xff7a1a : 0xffd040), 1, -1, 2.5);
    }
    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2), s = rand(1, 5);
      this.norm.spawn(p.x, p.y + rand(0, 2), p.z, Math.cos(a) * s, rand(2, 6), Math.sin(a) * s, rand(1.5, 3), rand(1.5, 2.5) * r / 7, 2.5, this.c.setHex(0x2a2a2a), 0.6, -0.4, 1);
    }
    this.sparks(p.x, p.y, p.z, 25, 0xffb040);
    this.flash.position.copy(p).setY(p.y + 2); this.flashT = 0.35;
  }
  update(dt: number) {
    this.add.update(dt); this.norm.update(dt);
    for (let i = 0; i < 64; i++) {
      if (this.tracerLife[i] > 0) this.tracerLife[i] -= dt;
      const k = Math.max(0, this.tracerLife[i] / 0.08);
      for (let j = 0; j < 2; j++) for (let c = 0; c < 3; c++) this.tracerCol[i * 6 + j * 3 + c] = this.tracerBase[i * 3 + c] * k * (j ? 1 : 0.3);
    }
    (this.tracerGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.tracerGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.flashT -= dt; this.flash.intensity = Math.max(0, this.flashT) * 300;
  }
}
