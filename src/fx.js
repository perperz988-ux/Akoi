import * as THREE from 'three';
import * as TX from './textures.js';

/** Pooled billboards (smoke, fire, flashes, splashes) + water foam decals + tracers. */
export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.pool = []; this.live = [];
    const mats = {
      smoke: new THREE.SpriteMaterial({ map: TX.smokeTex(), color: 0x555555, transparent: true, depthWrite: false }),
      fire: new THREE.SpriteMaterial({ map: TX.glowTex(), color: 0xff8a30, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      flash: new THREE.SpriteMaterial({ map: TX.glowTex(), color: 0xffd080, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      splash: new THREE.SpriteMaterial({ map: TX.smokeTex(), color: 0xe8f6ff, transparent: true, depthWrite: false }),
      spark: new THREE.SpriteMaterial({ map: TX.glowTex(), color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      blood: new THREE.SpriteMaterial({ map: TX.smokeTex(), color: 0x7a0a0a, transparent: true, depthWrite: false }),
    };
    this.mats = mats;
    // foam decals on the water (instanced, additive, faded through instance color)
    const N = 500; this.foamN = N; this.foamI = 0;
    const fg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.foam = new THREE.InstancedMesh(fg, new THREE.MeshBasicMaterial({ map: TX.foamTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }), N);
    this.foam.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.foam.frustumCulled = false; this.foam.renderOrder = 6;
    this.foamData = Array.from({ length: N }, () => ({ x: 0, z: 0, t: 99, life: 1, s0: 1, s1: 2, rot: 0 }));
    const m = new THREE.Matrix4(); for (let i = 0; i < N; i++) { this.foam.setMatrixAt(i, m.makeScale(0, 0, 0)); this.foam.setColorAt(i, new THREE.Color(0, 0, 0)); }
    scene.add(this.foam);
    // tracers
    this.tracers = [];
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9, toneMapped: false });
    this.flashLight = new THREE.PointLight(0xffb060, 0, 14, 2); scene.add(this.flashLight); this.flashT = 0;
    this.boomLight = new THREE.PointLight(0xff7030, 0, 60, 1.5); scene.add(this.boomLight); this.boomT = 0;
  }
  spawn(kind, pos, { vel = null, size = 1, grow = 1, life = 1, opacity = 1, gravity = 0 } = {}) {
    let s = this.pool.pop();
    if (!s) { s = new THREE.Sprite(this.mats[kind].clone()); this.scene.add(s); }
    else s.material.copy(this.mats[kind]);
    s.visible = true;
    s.position.copy(pos); s.scale.setScalar(size);
    s.userData = { t: 0, life, size, grow, opacity, vel: vel ? vel.clone() : new THREE.Vector3(), gravity, kind };
    this.live.push(s);
    return s;
  }
  foamAt(x, z, s0 = 1.2, s1 = 4, life = 3) {
    const d = this.foamData[this.foamI]; this.foamI = (this.foamI + 1) % this.foamN;
    d.x = x; d.z = z; d.t = 0; d.life = life; d.s0 = s0; d.s1 = s1; d.rot = Math.random() * 6;
  }
  muzzle(pos) {
    this.spawn('flash', pos, { size: 0.5, grow: 0.5, life: 0.06 });
    this.flashLight.position.copy(pos); this.flashLight.intensity = 25; this.flashT = 0.05;
  }
  tracer(a, b) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, this.tracerMat); this.scene.add(l); this.tracers.push({ l, t: 0.06 });
  }
  impact(pos, kind = 'spark') {
    for (let i = 0; i < 4; i++) this.spawn(kind, pos, { size: kind === 'blood' ? 0.4 : 0.15, grow: 1.5, life: 0.25, vel: new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3), gravity: 9 });
  }
  splash(pos, n = 6, power = 1) {
    for (let i = 0; i < n; i++) this.spawn('splash', pos, { size: 0.6 * power, grow: 2.5, life: 0.9, opacity: 0.8, vel: new THREE.Vector3((Math.random() - 0.5) * 3 * power, (2 + Math.random() * 4) * power, (Math.random() - 0.5) * 3 * power), gravity: 9 });
  }
  explosion(pos) {
    for (let i = 0; i < 18; i++) this.spawn('fire', pos, { size: 2 + Math.random() * 2, grow: 3, life: 0.6 + Math.random() * 0.5, vel: new THREE.Vector3((Math.random() - 0.5) * 10, Math.random() * 9, (Math.random() - 0.5) * 10) });
    for (let i = 0; i < 16; i++) this.spawn('smoke', pos, { size: 3, grow: 4, life: 2.5 + Math.random() * 2, opacity: 0.7, vel: new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 4, (Math.random() - 0.5) * 4) });
    this.boomLight.position.copy(pos).add(new THREE.Vector3(0, 2, 0)); this.boomLight.intensity = 400; this.boomT = 0.6;
  }
  update(dt) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i], u = s.userData; u.t += dt;
      if (u.t >= u.life) { s.visible = false; this.live.splice(i, 1); this.pool.push(s); continue; }
      const k = u.t / u.life;
      u.vel.y -= u.gravity * dt; s.position.addScaledVector(u.vel, dt);
      s.scale.setScalar(u.size * (1 + (u.grow - 1) * k));
      s.material.opacity = u.opacity * (1 - k);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) { const t = this.tracers[i]; t.t -= dt; if (t.t <= 0) { t.l.removeFromParent(); t.l.geometry.dispose(); this.tracers.splice(i, 1); } }
    this.flashT -= dt; if (this.flashT <= 0) this.flashLight.intensity = 0;
    this.boomT -= dt; this.boomLight.intensity = Math.max(0, this.boomT) * 600;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < this.foamN; i++) {
      const d = this.foamData[i]; if (d.t > d.life) continue; d.t += dt;
      const k = Math.min(1, d.t / d.life), s = d.s0 + (d.s1 - d.s0) * Math.sqrt(k);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.rot);
      m.compose(p.set(d.x, 0.12, d.z), q, sc.set(s, 1, s)); this.foam.setMatrixAt(i, m);
      const a = (1 - k) * 0.55; this.foam.setColorAt(i, c.setRGB(a, a, a));
      if (d.t > d.life) { this.foam.setMatrixAt(i, m.makeScale(0, 0, 0)); }
    }
    this.foam.instanceMatrix.needsUpdate = true; this.foam.instanceColor.needsUpdate = true;
  }
}
