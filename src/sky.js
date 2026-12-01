import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { clamp, smoothstep } from './noise.js';

/** Physically based sky (Preetham), sun/moon lights, stars, day-night cycle and IBL bake. */
export class Atmosphere {
  constructor(scene, renderer, q) {
    this.scene = scene; this.renderer = renderer; this.q = q;
    this.hour = 17.2; this.timeScale = 1 / 60; // 1 game hour per real minute
    this.sky = new Sky(); this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    scene.add(this.sky);
    // stars
    const sg = new THREE.BufferGeometry(); const sp = [];
    for (let i = 0; i < 1800; i++) { const v = new THREE.Vector3().randomDirection(); if (v.y < 0.02) v.y = Math.abs(v.y) + 0.02; v.multiplyScalar(4000); sp.push(v.x, v.y, v.z); }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat); this.stars.frustumCulled = false; scene.add(this.stars);
    // moon disc
    this.moonMesh = new THREE.Mesh(new THREE.CircleGeometry(70, 32), new THREE.MeshBasicMaterial({ color: 0xe8eeff, fog: false, transparent: true }));
    scene.add(this.moonMesh);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    const c = this.sun.shadow.camera; const D = 70; c.left = -D; c.right = D; c.top = D; c.bottom = -D; c.near = 1; c.far = 600;
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7a5a, 0.8); scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xbfd5e6, 0.00055);

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.skyTop = new THREE.Color(); this.skyHorizon = new THREE.Color(); this.sunColor = new THREE.Color();
    this.night = 0; this.pmrem = new THREE.PMREMGenerator(renderer); this.envTimer = 999; this.envScene = new THREE.Scene();
    this.envSky = new Sky(); this.envSky.scale.setScalar(100); this.envScene.add(this.envSky);
  }

  update(dt, focus) {
    this.hour = (this.hour + dt * this.timeScale) % 24;
    const t = (this.hour - 6) / 24 * Math.PI * 2;  // sunrise 6h, sunset 18h
    const elev = Math.sin(t);
    this.sunDir.set(Math.cos(t) * 0.8, elev, -0.45).normalize();
    const day = smoothstep(-0.12, 0.18, elev); this.day = day;
    this.night = 1 - smoothstep(-0.18, 0.02, elev);
    const dusk = clamp(1 - Math.abs(elev) / 0.32, 0, 1);
    const su = this.sky.material.uniforms;
    su.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    su.rayleigh.value = 1.2 + dusk * 1.6;
    // sky gets very dark at night: Preetham isn't designed for that, so we fade with exposure-like scale
    this.sky.material.uniforms.up.value.set(0, 1, 0);
    this.renderer.toneMappingExposure = 0.5 - 0.08 * day;

    this.sunColor.setRGB(1, 0.93 - dusk * 0.35, 0.82 - dusk * 0.55);
    this.sun.color.copy(this.sunColor);
    this.sun.intensity = day * 2.9;
    this.hemi.intensity = 0.55 + day * 0.45 + this.night * 0.35;
    this.hemi.color.setRGB(0.62 + dusk * 0.3, 0.75 + dusk * 0.05, 1.0 - dusk * 0.25).lerp(new THREE.Color(0.22, 0.3, 0.55), this.night);
    this.hemi.groundColor.setRGB(0.55, 0.48, 0.36).multiplyScalar(0.3 + 0.7 * day);

    this.skyTop.setRGB(0.18, 0.42, 0.85).lerp(new THREE.Color(0.01, 0.02, 0.06), this.night);
    this.skyHorizon.setRGB(0.72, 0.84, 0.95).lerp(new THREE.Color(1.0, 0.6, 0.35), dusk * 0.8).lerp(new THREE.Color(0.03, 0.05, 0.1), this.night);
    this.scene.fog.color.copy(this.skyHorizon).multiplyScalar(0.92);

    this.starMat.opacity = this.night;
    this.stars.position.copy(focus);
    const md = this.sunDir.clone().negate(); md.y = Math.abs(md.y) * 0.8 + 0.15; md.normalize();
    this.moonMesh.position.copy(focus).addScaledVector(md, 3800); this.moonMesh.lookAt(focus);
    this.moonMesh.material.opacity = this.night;
    this.sky.position.copy(focus);

    // shadow camera follows the focus, snapped to texels to avoid shimmering
    const dir = elev > 0 ? this.sunDir : md;
    const snap = 140 / this.q.shadowMap;
    const fx = Math.round(focus.x / snap) * snap, fz = Math.round(focus.z / snap) * snap;
    this.sun.position.set(fx + dir.x * 250, focus.y + dir.y * 250, fz + dir.z * 250);
    this.sun.target.position.set(fx, focus.y, fz);
    if (elev <= 0) { this.sun.intensity = 0.7 * this.night; this.sun.color.setRGB(0.55, 0.65, 1.0); }

    this.envTimer += dt;
    if (this.q.envMap && this.envTimer > 12) { this.envTimer = 0; this.bakeEnv(); }
  }

  bakeEnv() {
    const u = this.envSky.material.uniforms, s = this.sky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) u[k].value = s[k].value;
    u.sunPosition.value.copy(s.sunPosition.value);
    const rt = this.pmrem.fromScene(this.envScene, 0.02);
    this.envRT?.dispose(); this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.25 + this.day * 0.45;
  }
}
