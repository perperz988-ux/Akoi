import * as THREE from 'three';
import { fbm, smoothstep, lerp, clamp } from './noise.js';

// ---------------------------------------------------------------------------------------------
// The archipelago "Cayos de Bravura" (fictional). World units are meters, sea level y = 0.
// ---------------------------------------------------------------------------------------------
export const SEA_FLOOR = -11;
export const WORLD = 2600;            // square extent of the height grid, centered on origin
export const TOWN = { x0: -130, x1: 220, z0: -300, z1: 20, h: 3.2 };

export const ISLANDS = [
  { id: 'brava', name: 'Isla Brava', x: 40, z: -20, rx: 440, rz: 350, h: 5, seed: 1 },
  { id: 'dante', name: 'Cayo Dante', x: 560, z: 420, rx: 100, rz: 82, h: 4.5, seed: 2 },
  { id: 'hueso', name: 'Cayo Hueso Negro', x: -640, z: 320, rx: 165, rz: 125, h: 5, seed: 3 },
  { id: 'perla', name: 'Cayo Perla', x: -280, z: -660, rx: 85, rz: 62, h: 3, seed: 4 },
  { id: 'b1', name: 'Banco Coral', x: 300, z: 540, rx: 38, rz: 20, h: 1.4, seed: 5 },
  { id: 'b2', name: 'Arena Blanca', x: -170, z: 560, rx: 48, rz: 24, h: 1.3, seed: 6 },
  { id: 'b3', name: 'Cayo Tortuga', x: 660, z: -320, rx: 52, rz: 36, h: 2, seed: 7 },
];
const HILLS = [
  { x: -210, z: 130, r: 230, h: 58 }, { x: 130, z: 190, r: 130, h: 20 }, { x: 330, z: -40, r: 120, h: 14 },
  { x: -680, z: 380, r: 85, h: 24 }, { x: 590, z: 470, r: 50, h: 7 },
];
const FLATS = [
  { kind: 'rect', ...TOWN, fall: 45 },
  { kind: 'circle', x: 560, z: 430, r: 36, h: 5.2, fall: 26 },     // villa plateau
  { kind: 'circle', x: -610, z: 290, r: 52, h: 4.2, fall: 26 },    // gang compound
  { kind: 'circle', x: -280, z: -650, r: 24, h: 2.6, fall: 20 },   // Perla beach club
];

export function rawHeight(x, z) {
  let h = SEA_FLOOR + (fbm(x * 0.008, z * 0.008, 3) - 0.5) * 3;
  for (const s of ISLANDS) {
    const dx = (x - s.x) / s.rx, dz = (z - s.z) / s.rz;
    let d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1.6) continue;
    d += (fbm(x * 0.0055 + s.seed * 13.1, z * 0.0055 - s.seed * 7.7, 4) - 0.5) * 0.28;
    const f = smoothstep(1.06, 0.7, d);
    let v = SEA_FLOOR + (s.h - SEA_FLOOR) * f;
    const inland = smoothstep(0.86, 0.45, d);
    v += inland * (fbm(x * 0.02 + s.seed, z * 0.02, 4) - 0.35) * 7;
    for (const hl of HILLS) {
      const k = 1 - Math.hypot(x - hl.x, z - hl.z) / hl.r;
      if (k > 0) v += hl.h * k * k * (3 - 2 * k) * inland * (0.8 + 0.4 * fbm(x * 0.03, z * 0.03, 3));
    }
    if (v > h) h = v;
  }
  for (const f of FLATS) {
    let m;
    if (f.kind === 'rect') {
      const ex = Math.max(f.x0 - x, 0, x - f.x1), ez = Math.max(f.z0 - z, 0, z - f.z1);
      m = 1 - smoothstep(0, f.fall, Math.hypot(ex, ez));
    } else m = 1 - smoothstep(f.r, f.r + f.fall, Math.hypot(x - f.x, z - f.z));
    if (m > 0 && h > -6) h = lerp(h, f.h, m);
  }
  return h;
}

// Cached grid (4 m) with bilinear lookup for fast physics queries.
const RES = 4, N = WORLD / RES + 1;
let grid = null;
export function buildHeightGrid() {
  grid = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) grid[j * N + i] = rawHeight(i * RES - WORLD / 2, j * RES - WORLD / 2);
}
export function heightAt(x, z) {
  const gx = (x + WORLD / 2) / RES, gz = (z + WORLD / 2) / RES;
  if (gx < 0 || gz < 0 || gx >= N - 1 || gz >= N - 1) return SEA_FLOOR;
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const a = grid[j * N + i], b = grid[j * N + i + 1], c = grid[(j + 1) * N + i], d = grid[(j + 1) * N + i + 1];
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export function normalAt(x, z, e = 1.5) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  return new THREE.Vector3(-hx, 2 * e, -hz).normalize();
}
export function islandAt(x, z) {
  let best = null, bd = 9;
  for (const s of ISLANDS) { const d = Math.hypot((x - s.x) / s.rx, (z - s.z) / s.rz); if (d < bd) { bd = d; best = s; } }
  return bd < 1.6 ? best : null;
}

// ---------------------------------------------------------------------------------------------
// Terrain meshes: one high-res mesh per island + a low sea-floor plane.
// ---------------------------------------------------------------------------------------------
const C_SAND = new THREE.Color(0xe8d6a8), C_WETSAND = new THREE.Color(0xb89a6a), C_SEABED = new THREE.Color(0xd9c79a);
const C_GRASS = new THREE.Color(0x6a8440), C_GRASS2 = new THREE.Color(0x4a6630), C_ROCK = new THREE.Color(0x8a8070), C_DIRT = new THREE.Color(0x8a7050), C_TOWN = new THREE.Color(0x8a8780);

function colorFor(x, z, h, slope, out) {
  const n = fbm(x * 0.05, z * 0.05, 3);
  if (h < -0.2) out.copy(C_SEABED).lerp(C_WETSAND, smoothstep(-6, -0.2, h) * 0.3);
  else if (h < 1.0) out.copy(C_WETSAND).lerp(C_SAND, smoothstep(-0.2, 1.0, h));
  else out.copy(C_SAND);
  const g = smoothstep(1.8 + n * 1.5, 3.4 + n * 1.5, h);
  if (g > 0) { const gc = C_GRASS.clone().lerp(C_GRASS2, fbm(x * 0.012, z * 0.012, 3)).lerp(C_DIRT, smoothstep(0.62, 0.8, n) * 0.6); out.lerp(gc, g); }
  const r = smoothstep(0.35, 0.6, slope) * smoothstep(2, 6, h) + smoothstep(32, 50, h) * 0.7;
  if (r > 0) out.lerp(C_ROCK, clamp(r, 0, 1));
  // the town is paved
  const inTown = x > TOWN.x0 - 8 && x < TOWN.x1 + 8 && z > TOWN.z0 - 8 && z < TOWN.z1 + 8;
  if (inTown) out.lerp(C_TOWN, 0.85);
  return out;
}

export function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP;
float th(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(th(i),th(i+vec2(1,0)),f.x), mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float dn = tn(vWP.xz*1.7)*0.5 + tn(vWP.xz*6.0)*0.3 + tn(vWP.xz*0.35)*0.4;
      diffuseColor.rgb *= 0.78 + dn*0.32;
      // wet band at the shoreline + darker under water
      float wet = 1.0 - smoothstep(0.05, 0.9, vWP.y);
      diffuseColor.rgb *= 1.0 - wet*0.28;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.35, (1.0 - smoothstep(0.05, 0.7, vWP.y)) * step(-0.5, vWP.y));`);
  };
  return m;
}

export function buildTerrain(scene) {
  const mat = terrainMaterial();
  const group = new THREE.Group();
  const tmp = new THREE.Color();
  for (const s of ISLANDS) {
    const w = s.rx * 2.8, d = s.rz * 2.8;
    const step = s.rx > 300 ? 4 : s.rx > 60 ? 2.5 : 2;
    const sx = Math.ceil(w / step), sz = Math.ceil(d / step);
    const g = new THREE.PlaneGeometry(w, d, sx, sz); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + s.x, z = pos.getZ(i) + s.z;
      // keep the outer ring tucked under the neighbouring sea floor to avoid gaps/z-fight
      let h = rawHeight(x, z);
      const owner = islandAt(x, z);
      if (owner && owner !== s) h = SEA_FLOOR - 4; // another island's mesh owns this area
      pos.setY(i, h);
      const n = normalAt(x, z);
      colorFor(x, z, h, 1 - n.y, tmp);
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(s.x, 0, s.z);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 1 }));
  floor.position.y = SEA_FLOOR - 1.2;
  group.add(floor);
  scene.add(group);
  return group;
}

/** Depth texture for the water shader: R = water depth (0..16 m), covers WORLD extent. */
export function buildDepthTexture(size = 512) {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * WORLD - WORLD / 2, z = (j / (size - 1)) * WORLD - WORLD / 2;
    const depth = clamp(-heightAt(x, z), -4, 16);
    const k = (j * size + i) * 4;
    data[k] = Math.round(((depth + 4) / 20) * 255); data[k + 1] = 0; data[k + 2] = 0; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** Top-down painted map used by the minimap / full map. */
export function buildMapImage(size = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const img = g.createImageData(size, size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i / size) * WORLD - WORLD / 2, z = (j / size) * WORLD - WORLD / 2;
    const h = heightAt(x, z); let r, gg, b;
    if (h < 0) { const t = clamp(-h / 10, 0, 1); r = lerp(70, 18, t); gg = lerp(200, 70, t); b = lerp(205, 130, t); }
    else if (h < 2.2) { r = 236; gg = 220; b = 170; }
    else { const t = clamp(h / 50, 0, 1); r = lerp(110, 150, t); gg = lerp(150, 140, t); b = lerp(80, 120, t); }
    const inTown = x > TOWN.x0 && x < TOWN.x1 && z > TOWN.z0 && z < TOWN.z1;
    if (inTown) { r = 150; gg = 150; b = 150; }
    const k = (j * size + i) * 4; img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
