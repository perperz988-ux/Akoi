import * as THREE from 'three';
import { G } from './ctx';

/** Instanced grass blades that follow the player over lawns, swaying in the wind. */
export class Grass {
  mesh: THREE.InstancedMesh;
  private cx = 1e9; private cz = 1e9;
  private uTime = { value: 0 };
  private max: number; private radius: number; private step: number;
  constructor(scene: THREE.Scene, mobile: boolean) {
    this.max = mobile ? 14000 : 32000; this.radius = mobile ? 24 : 36; this.step = mobile ? 0.42 : 0.33;
    // a tapered blade of 3 segments (7 verts)
    const H = 0.55, Wd = 0.07;
    const pos: number[] = [], col: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
    const segs = 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = Wd * (1 - t) * 0.5, y = H * t, bend = t * t * 0.08;
      const c0 = new THREE.Color(0x2c5e1e).lerp(new THREE.Color(0x8fd060), t);
      if (i < segs) { pos.push(-w, y, bend, w, y, bend); for (let k = 0; k < 2; k++) { col.push(c0.r, c0.g, c0.b); uv.push(k, t); nor.push(0, 1, 0); } }
      else { pos.push(0, y, bend); col.push(c0.r, c0.g, c0.b); uv.push(0.5, 1); nor.push(0, 1, 0); }
    }
    for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    const last = (segs - 1) * 2; idx.push(last, last + 1, last + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float wv = sin(uTime*1.7 + ip.x*0.35 + ip.z*0.21) * 0.5 + sin(uTime*3.1 + ip.x*0.9) * 0.25;
        transformed.x += wv * 0.16 * uv.y * uv.y; transformed.z += wv * 0.06 * uv.y;
        #endif`);
    };
    this.mesh = new THREE.InstancedMesh(g, mat, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }
  update(dt: number, at: THREE.Vector3) {
    this.uTime.value += dt;
    this.mesh.visible = G.world.grassOn && !G.world.interior && at.y > -50;
    if (!this.mesh.visible) return;
    if ((at.x - this.cx) ** 2 + (at.z - this.cz) ** 2 < 36) return;
    this.cx = at.x; this.cz = at.z;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const R = this.radius, st = this.step; let n = 0;
    const x0 = Math.floor((at.x - R) / st), x1 = Math.ceil((at.x + R) / st), z0 = Math.floor((at.z - R) / st), z1 = Math.ceil((at.z + R) / st);
    const W = G.world;
    for (let i = x0; i <= x1 && n < this.max; i++) for (let j = z0; j <= z1 && n < this.max; j++) {
      const h = hash(i, j);
      const x = (i + h) * st, z = (j + hash(j, i)) * st;
      const dd = (x - at.x) ** 2 + (z - at.z) ** 2; if (dd > R * R) continue;
      if (dd > R * R * 0.5 && h > 0.6) continue; // thinner at the edge
      if (!W.isGrass(x, z)) continue;
      q.setFromAxisAngle(up, h * 6.283);
      const sc = 0.6 + hash(i * 3, j * 7) * 0.9;
      s.set(1, sc, 1); p.set(x, 0.1, z);
      m.compose(p, q, s); this.mesh.setMatrixAt(n++, m);
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
function hash(a: number, b: number) { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }
