import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, normalAt, TOWN, ISLANDS, islandAt } from './terrain.js';
import { rng, fbm } from './noise.js';
import * as TX from './textures.js';
import { hullGeometry } from './hull.js';

export const windTime = { value: 0 };
export const nightU = { value: 0 };

// ------------------------------------------------------------------------------- geometry batching
function prep(g, color = 0xffffff, uvScale = 0) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  const c = new THREE.Color(color), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  void uvScale;
  return g;
}
/** Box with world-scaled UVs (texture repeats every `tile` meters). */
function boxGeo(sx, sy, sz, tile = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (tile > 0) {
    const uv = g.attributes.uv; const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  }
  return g;
}
class Builder {
  constructor() { this.b = new Map(); }
  add(mat, g, { shadow = true, receive = true } = {}) {
    const k = mat.uuid + (shadow ? 's' : '');
    let e = this.b.get(k); if (!e) this.b.set(k, (e = { mat, geos: [], shadow, receive })); e.geos.push(g);
  }
  box(mat, cx, cy, cz, sx, sy, sz, color = 0xffffff, { tile = 0, rotY = 0, shadow = true } = {}) {
    const g = prep(boxGeo(sx, sy, sz, tile), color);
    if (rotY) g.rotateY(rotY);
    g.translate(cx, cy, cz); this.add(mat, g, { shadow });
    return g;
  }
  geo(mat, g, color, { x = 0, y = 0, z = 0, rotY = 0, rotX = 0, rotZ = 0, sx = 1, sy = 1, sz = 1, shadow = true } = {}) {
    g = prep(g.clone(), color); g.scale(sx, sy, sz); if (rotX) g.rotateX(rotX); if (rotZ) g.rotateZ(rotZ); if (rotY) g.rotateY(rotY); g.translate(x, y, z); this.add(mat, g, { shadow }); return g;
  }
  finish(parent) {
    for (const e of this.b.values()) {
      const m = new THREE.Mesh(mergeGeometries(e.geos), e.mat);
      m.castShadow = e.shadow; m.receiveShadow = e.receive; parent.add(m);
    }
    this.b.clear();
  }
}

// ------------------------------------------------------------------------------- materials
function mats() {
  const facade = new THREE.MeshStandardMaterial({ map: TX.facadeTex(), vertexColors: true, roughness: 0.55, metalness: 0.05, emissive: 0xffffff, emissiveMap: TX.facadeLitTex(), emissiveIntensity: 0 });
  facade.emissiveMap.channel = 1;
  return {
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    concrete: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, map: TX.tileTex() }),
    stucco: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, map: TX.woodTex() }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6, map: TX.metalTex() }),
    chrome: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb4c8, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.35, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false }),
    darkGlass: new THREE.MeshStandardMaterial({ color: 0x0d1a24, roughness: 0.05, metalness: 0.8 }),
    road: new THREE.MeshStandardMaterial({ map: TX.roadTex(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff0c8 }),
    facade,
  };
}

/** Walk from (x,z) along dir until the ground drops below `level`; returns that point. */
export function findShore(x, z, dx, dz, level = 0.8, max = 600) {
  const n = Math.hypot(dx, dz); dx /= n; dz /= n;
  for (let s = 0; s < max; s += 1) { if (heightAt(x + dx * s, z + dz * s) < level) return { x: x + dx * s, z: z + dz * s }; }
  return { x, z };
}

// =====================================================================================================
export class World {
  constructor(scene, col, q) {
    this.scene = scene; this.col = col; this.q = q;
    this.group = new THREE.Group(); scene.add(this.group);
    this.M = mats();
    this.poi = {}; this.carSpots = []; this.boatSpots = []; this.walkNodes = []; this.lights = []; this.anim = [];
    this.exclude = []; // circles where palms/bushes should not spawn
    const B = (this.B = new Builder());
    this.buildTown(B);
    this.buildMarina(B);
    this.buildVilla(B);
    this.buildCompound(B);
    this.buildYacht();
    this.buildBeachBar(B);
    this.buildPerla(B);
    this.buildLighthouse(B);
    B.finish(this.group);
    this.buildVegetation();
  }

  // ----------------------------------------------------------------------------- town
  buildTown(B) {
    const M = this.M, col = this.col, r = rng(42);
    const Y = TOWN.h; this.townPalms = [];
    const avenues = [-280, -200, -120, -40], streets = [-110, -30, 50, 130, 200];
    const RW = 12;
    // sidewalk base
    const base = prep(boxGeo(TOWN.x1 - TOWN.x0 + 16, 0.3, TOWN.z1 - TOWN.z0 + 16, 4), 0xa8a49a);
    base.translate((TOWN.x0 + TOWN.x1) / 2, Y - 0.1, (TOWN.z0 + TOWN.z1) / 2); B.add(M.concrete, base, { shadow: false });
    const roadMesh = (x0, x1, z0, z1, alongX) => {
      const w = x1 - x0, d = z1 - z0; const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); if (alongX) uv.setXY(i, v, u * w / 24); else uv.setXY(i, u, v * d / 24); }
      g.translate((x0 + x1) / 2, Y + 0.07, (z0 + z1) / 2);
      const m = new THREE.Mesh(g, M.road); m.receiveShadow = true; this.group.add(m);
    };
    for (const z of avenues) roadMesh(TOWN.x0, TOWN.x1, z - RW / 2, z + RW / 2, true);
    for (const x of streets) roadMesh(x - RW / 2, x + RW / 2, TOWN.z0, TOWN.z1, false);
    // intersections (plain asphalt, no lines)
    const inter = new THREE.MeshStandardMaterial({ map: TX.asphaltTex(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (const z of avenues) for (const x of streets) { const g = new THREE.PlaneGeometry(RW, RW).rotateX(-Math.PI / 2); g.translate(x, Y + 0.08, z); const m = new THREE.Mesh(g, inter); m.receiveShadow = true; this.group.add(m); }
    // road nodes for traffic / pedestrians
    this.roads = { avenues, streets, RW, Y };
    for (const z of avenues) for (const x of streets) this.walkNodes.push({ x: x + 8, z: z + 8 });

    // special lots
    const specials = [
      { id: 'store', x: 90, z: -160, w: 26, d: 18, h: 6, color: 0xf6d6a0, sign: 'MINI SUPER SOL', signColor: '#ffd23a', door: 'w' },
      { id: 'garage', x: -70, z: -240, w: 30, d: 22, h: 8, color: 0xd9dde0, sign: 'TALLER TITO', signColor: '#39c9ff', door: 'n' },
      { id: 'police', x: 170, z: -80, w: 34, d: 26, h: 11, color: 0xe8eef4, sign: 'POLICÍA', signColor: '#3a7bff', door: 'w' },
      { id: 'hotel', x: 10, z: -80, w: 34, d: 28, h: 46, color: 0xf7c6c7, sign: 'HOTEL FLAMENCO', signColor: '#ff4fa8' },
    ];
    const isSpecial = (x, z) => specials.find((s) => Math.abs(s.x - x) < s.w / 2 + 6 && Math.abs(s.z - z) < s.d / 2 + 6);
    const pastel = [0xf09a9e, 0x86d2c6, 0xf4cf7e, 0xbca4ec, 0xf4f1ea, 0x92c8ee, 0xf0ad82, 0xc8e696, 0xf7b6d4, 0x7fc4b8];
    // blocks
    const xs = [TOWN.x0, ...streets, TOWN.x1], zs = [TOWN.z0, ...avenues, TOWN.z1];
    const facades = [];
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const bx0 = xs[i] + (i === 0 ? 0 : RW / 2) + 4, bx1 = xs[i + 1] - (i + 1 === xs.length - 1 ? 0 : RW / 2) - 4;
      const bz0 = zs[j] + (j === 0 ? 0 : RW / 2) + 4, bz1 = zs[j + 1] - (j + 1 === zs.length - 1 ? 0 : RW / 2) - 4;
      if (bx1 - bx0 < 12 || bz1 - bz0 < 12) continue;
      const nx = Math.max(1, Math.round((bx1 - bx0) / 30)), nz = Math.max(1, Math.round((bz1 - bz0) / 30));
      const lw = (bx1 - bx0) / nx, ld = (bz1 - bz0) / nz;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const cx = bx0 + lw * (a + 0.5), cz = bz0 + ld * (b + 0.5);
        if (isSpecial(cx, cz)) continue;
        if (r() < 0.12) { this.park(B, cx, cz, lw - 2, ld - 2); continue; }
        const w = lw - 3 - r() * 3, d = ld - 3 - r() * 3;
        const centre = 1 - Math.min(1, Math.hypot(cx - 40, cz + 130) / 220);
        const floors = Math.max(2, Math.round(2 + r() * 4 + centre * centre * 12 * r()));
        facades.push({ cx, cz, w, d, h: floors * 3.6, color: pastel[Math.floor(r() * pastel.length)], seed: r() });
      }
    }
    for (const s of specials) facades.push({ cx: s.x, cz: s.z, w: s.w, d: s.d, h: s.h, color: s.color, seed: 0.3, special: s });
    // merge facades (needs uv1 for the emissive atlas)
    const geos = [];
    for (const f of facades) {
      const g = boxGeo(f.w, f.h, f.d, 0);
      const uv = g.attributes.uv; const uv1 = new Float32Array(uv.count * 2);
      const dims = [[f.d, f.h], [f.d, f.h], [0, 0], [0, 0], [f.w, f.h], [f.w, f.h]];
      const ox = Math.floor(f.seed * 4) * 0.25, oy = Math.floor(f.seed * 16 % 4) * 0.25;
      for (let fc = 0; fc < 6; fc++) for (let v = 0; v < 4; v++) {
        const k = fc * 4 + v; const [bw, bh] = dims[fc];
        const u = uv.getX(k) * Math.round(bw / 5), vv = uv.getY(k) * Math.round(bh / 3.6);
        uv.setXY(k, bw ? u : 0.05, bh ? vv : 0.95);
        uv1[k * 2] = (bw ? u : 0) * 0.25 + ox; uv1[k * 2 + 1] = (bh ? vv : 0) * 0.25 + oy;
      }
      g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
      const c = new THREE.Color(f.color), ca = new Float32Array(uv.count * 3);
      for (let k = 0; k < uv.count; k++) { ca[k * 3] = c.r; ca[k * 3 + 1] = c.g; ca[k * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
      g.translate(f.cx, Y + f.h / 2, f.cz); geos.push(g.toNonIndexed());
      col.box(f.cx, Y + f.h / 2, f.cz, f.w, f.h, f.d, 'building');
      // art-deco crown, fins and shopfront band
      const deep = new THREE.Color(f.color).multiplyScalar(0.82).getHex();
      B.box(M.stucco, f.cx, Y + f.h + 0.5, f.cz, f.w + 0.6, 1.0, f.d + 0.6, deep);
      if (f.h > 12 && !f.special) {
        B.box(M.stucco, f.cx, Y + f.h + 2.5, f.cz, f.w * 0.4, 4, 0.8, 0xffffff);
        B.box(M.stucco, f.cx + f.w / 2 + 0.2, Y + f.h / 2, f.cz, 0.5, f.h, 1.2, deep);
        B.box(M.stucco, f.cx - f.w / 2 - 0.2, Y + f.h / 2, f.cz, 0.5, f.h, 1.2, deep);
      }
      B.box(M.plain, f.cx, Y + 3.3, f.cz, f.w + 1.6, 0.25, f.d + 1.6, 0xeeeeee); // awning ledge
      if (f.special) this.specialDetails(B, f.special, Y);
    }
    const fm = new THREE.Mesh(mergeGeometries(geos), M.facade); fm.castShadow = fm.receiveShadow = true; this.group.add(fm);
    this.facadeMat = M.facade;

    // street lamps + palms along avenues
    for (const z of avenues) for (let x = TOWN.x0 + 10; x < TOWN.x1; x += 22) {
      if (streets.some((s) => Math.abs(s - x) < 9)) continue;
      for (const side of [-1, 1]) {
        const lz = z + side * (RW / 2 + 1.2);
        B.box(M.metal, x, Y + 3, lz, 0.18, 6, 0.18, 0x30343a);
        B.box(M.metal, x, Y + 6, lz - side * 0.8, 0.15, 0.15, 1.8, 0x30343a);
        B.box(M.lamp, x, Y + 5.9, lz - side * 1.6, 0.5, 0.12, 0.35, 0xffffff, { shadow: false });
        this.lights.push(new THREE.Vector3(x, Y + 5.8, lz - side * 1.6));
        col.box(x, Y + 3, lz, 0.3, 6, 0.3);
        if ((x | 0) % 44 < 22) this.townPalms.push({ x: x + 11, z: lz + side * 0.6 });
      }
    }
    // parked car spots along avenues (curbside)
    for (const z of avenues) for (let x = TOWN.x0 + 20; x < TOWN.x1 - 10; x += 37) {
      if (streets.some((s) => Math.abs(s - x) < 12)) continue;
      this.carSpots.push({ x, z: z - RW / 2 + 1.6, yaw: Math.PI / 2 });
    }
    for (const s of specials) this.poi[s.id] = { x: s.x, z: s.z, w: s.w, d: s.d };
    this.poi.storeDoor = { x: 90 - 13 - 1.5, z: -160 };
    this.poi.garageDoor = { x: -70, z: -240 + 11 + 2 };
  }
  park(B, cx, cz, w, d) {
    const M = this.M, Y = TOWN.h;
    B.box(M.plain, cx, Y + 0.12, cz, w, 0.2, d, 0x5f8a3a, { shadow: false });
    this.townPalms.push({ x: cx - w / 4, z: cz }, { x: cx + w / 4, z: cz + d / 5 });
    B.box(M.wood, cx, Y + 0.6, cz, 3, 0.12, 0.8, 0xffffff, { tile: 1.5 });
    this.walkNodes.push({ x: cx, z: cz });
  }
  specialDetails(B, s, Y) {
    const M = this.M;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(s.w * 0.8, s.w * 0.2), new THREE.MeshBasicMaterial({ map: TX.signTex(s.sign, s.signColor), transparent: true, toneMapped: false }));
    const face = s.door ?? 'w';
    const fx = face === 'w' ? s.x - s.w / 2 - 0.4 : s.x, fz = face === 'n' ? s.z + s.d / 2 + 0.4 : face === 's' ? s.z - s.d / 2 - 0.4 : s.z;
    sign.position.set(fx, Y + s.h - 1.4, fz);
    if (face === 'w') sign.rotation.y = -Math.PI / 2; if (face === 's') sign.rotation.y = Math.PI;
    if (s.id === 'hotel') { sign.position.set(s.x, Y + s.h + 3, s.z + s.d / 2 + 0.5); sign.scale.setScalar(1.4); }
    this.group.add(sign); this.anim.push({ neon: sign.material });
    if (s.id === 'store') {
      // glass shopfront + counter inside (the store is a solid block; the robbery happens at the counter by the door)
      B.box(M.darkGlass, s.x - s.w / 2 - 0.05, Y + 1.6, s.z, 0.1, 2.8, s.d * 0.7, 0xffffff, { shadow: false });
      B.box(M.plain, s.x - s.w / 2 - 2.2, Y + 0.55, s.z + 5, 1.0, 1.1, 3.5, 0x8a5a3a);
    }
    if (s.id === 'garage') {
      B.box(M.metal, s.x, Y + 2.5, s.z + s.d / 2 + 0.05, 10, 5, 0.1, 0xb0b8c0, { tile: 2 });
    }
    if (s.id === 'police') {
      for (let i = 0; i < 3; i++) this.carSpots.push({ x: s.x - s.w / 2 - 8, z: s.z - 8 + i * 8, yaw: 0, police: true });
    }
  }

  // ----------------------------------------------------------------------------- marina
  buildMarina(B) {
    const M = this.M, col = this.col;
    const X = 50, Z0 = -297, Z1 = -380, PY = 1.9;
    // ramp from the promenade down to the pier
    col.plat(X - 2.5, X + 2.5, Z0, Z0 - 12, 0, { axis: 'z', a: Z0, b: Z0 - 12, y0: TOWN.h, y1: PY });
    const rampG = prep(boxGeo(5, 0.3, 12.5, 1.5)); rampG.rotateX(-Math.atan2(TOWN.h - PY, 12)); rampG.translate(X, (TOWN.h + PY) / 2 - 0.15, Z0 - 6); B.add(M.wood, rampG);
    const pier = (x0, x1, z0, z1) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = Math.abs(x1 - x0), d = Math.abs(z1 - z0);
      B.box(M.wood, cx, PY - 0.15, cz, w, 0.3, d, 0xffffff, { tile: 2 });
      col.plat(x0, x1, z0, z1, PY);
      col.box(cx, -0.3, cz, w, 3.6, d, 'pier'); // solid for boats/swimmers, walkable on top
      for (let x = Math.min(x0, x1) + 0.3; x <= Math.max(x0, x1); x += 4) for (const z of [Math.min(z0, z1) + 0.3, Math.max(z0, z1) - 0.3]) B.box(M.wood, x, PY - 5, z, 0.35, 10, 0.35, 0x6a5038);
    };
    pier(X - 2.5, X + 2.5, Z0 - 12, Z1);
    for (const z of [-318, -342, -366]) {
      pier(X - 34, X - 2.5, z - 1.5, z + 1.5); pier(X + 2.5, X + 34, z - 1.5, z + 1.5);
      for (const s of [-1, 1]) for (let k = 0; k < 2; k++) this.boatSpots.push({ x: X + s * (12 + k * 14), z: z - 6, yaw: Math.PI });
    }
    // seawall / promenade railing
    B.box(M.concrete, (TOWN.x0 + TOWN.x1) / 2, TOWN.h - 3, TOWN.z0 - 1.5, TOWN.x1 - TOWN.x0 + 40, 7, 3, 0xd8d0c0, { tile: 3 });
    for (let x = TOWN.x0; x < TOWN.x1; x += 2) if (Math.abs(x - X) > 4) B.box(M.metal, x, TOWN.h + 0.5, TOWN.z0 - 0.2, 0.06, 1, 0.06, 0xdddddd, { shadow: false });
    B.box(M.metal, (TOWN.x0 + X - 3) / 2, TOWN.h + 1, TOWN.z0 - 0.2, X - 3 - TOWN.x0, 0.08, 0.08, 0xdddddd, { shadow: false });
    B.box(M.metal, (TOWN.x1 + X + 3) / 2, TOWN.h + 1, TOWN.z0 - 0.2, TOWN.x1 - X - 3, 0.08, 0.08, 0xdddddd, { shadow: false });
    col.box((TOWN.x0 + X - 3) / 2, TOWN.h + 0.5, TOWN.z0 - 0.2, X - 3 - TOWN.x0, 1.4, 0.3);
    col.box((TOWN.x1 + X + 3) / 2, TOWN.h + 0.5, TOWN.z0 - 0.2, TOWN.x1 - X - 3, 1.4, 0.3);
    // harbour master hut
    B.box(M.stucco, X + 14, TOWN.h + 2, Z0 + 10, 8, 4, 6, 0xbfe6e0); B.box(M.plain, X + 14, TOWN.h + 4.2, Z0 + 10, 9, 0.4, 7, 0xffffff);
    this.col.box(X + 14, TOWN.h + 2, Z0 + 10, 8, 4, 6);
    this.poi.marina = { x: X, z: -330 }; this.poi.marinaBoat = { x: X, z: Z1 - 7 };
    this.poi.marinaLand = { x: X, z: Z0 + 6 };
  }

  // ----------------------------------------------------------------------------- Dante's villa (player house)
  buildVilla(B) {
    const M = this.M, col = this.col;
    const cx = 562, cz = 430, Y = 5.2, FL = Y + 0.3;
    this.exclude.push({ x: cx, z: cz, r: 32 });
    const white = 0xf5f3ee, wood = 0xffffff, stone = 0xcfc6b4;
    // podium & floor
    B.box(M.concrete, cx, Y - 0.6, cz, 36, 1.8, 28, stone, { tile: 2 });
    col.plat(cx - 18, cx + 18, cz - 14, cz + 14, FL);
    // ground floor: x 548..578, z 418..442, open plan with glass west & south sides
    const x0 = 548, x1 = 578, z0 = 418, z1 = 442, H = 3.6;
    const wall = (ax, az, bx, bz, h = H, y = FL) => { const w = Math.abs(bx - ax) || 0.3, d = Math.abs(bz - az) || 0.3; B.box(M.stucco, (ax + bx) / 2, y + h / 2, (az + bz) / 2, w, h, d, white); col.box((ax + bx) / 2, y + h / 2, (az + bz) / 2, w, h, d); };
    const glass = (ax, az, bx, bz, h = H) => { const w = Math.abs(bx - ax) || 0.06, d = Math.abs(bz - az) || 0.06; B.box(M.glass, (ax + bx) / 2, FL + h / 2, (az + bz) / 2, w, h, d, 0xffffff, { shadow: false }); col.box((ax + bx) / 2, FL + h / 2, (az + bz) / 2, w, h, d); for (let k = 0; k <= 1; k += 1) void k; };
    wall(x1, z0, x1, z1);                 // east
    wall(x0 + 12, z1, x1, z1);            // north (solid part)
    glass(x0, z1, x0 + 12, z1);           // north glass
    wall(x0, z0, x0 + 6, z0);             // south stub
    glass(x0 + 6, z0, x1, z0);            // south glass
    glass(x0, z0, x0, 427); glass(x0, 433, x0, z1); // west glass with 6 m sliding opening (door)
    // interior partition: bedroom (east) with door gap
    wall(568, z0, 568, 426); wall(568, 434, 568, z1);
    // ceiling slab / upper floor (cantilevered, timber-clad, black window band)
    B.box(M.concrete, (x0 + x1) / 2 - 1, FL + H + 0.25, cz, x1 - x0 + 4, 0.5, z1 - z0 + 4, white);
    B.box(M.wood, 567, FL + H + 2.1, cz + 1, 26, 3.2, 20, 0xc89a6a, { tile: 2 });
    B.box(M.darkGlass, 554 - 0.05, FL + H + 2.1, cz + 1, 0.1, 2.2, 16);
    B.box(M.darkGlass, 567, FL + H + 2.1, cz - 9.05, 22, 2.2, 0.1);
    B.box(M.concrete, 567, FL + H + 3.9, cz + 1, 27, 0.4, 21, white);
    // interior: floor, sofa, kitchen, tv, bed, rug, plants
    B.box(M.wood, (x0 + x1) / 2, FL + 0.02, cz, x1 - x0 - 0.4, 0.04, z1 - z0 - 0.4, 0xffffff, { tile: 1.5, shadow: false });
    B.box(M.fabric, 553, FL + 0.03, 430, 6, 0.02, 4, 0x8a6a4a, { shadow: false });           // rug
    B.box(M.fabric, 556, FL + 0.4, 427.2, 4.2, 0.8, 1.0, 0xe2ddd2); B.box(M.fabric, 556, FL + 0.8, 426.8, 4.2, 0.8, 0.3, 0xe2ddd2); // sofa
    B.box(M.fabric, 558.6, FL + 0.4, 429, 1, 0.8, 4.4, 0xe2ddd2);
    col.box(557, FL + 0.4, 428, 6, 0.9, 2.4);
    B.box(M.wood, 553.5, FL + 0.25, 430, 2, 0.5, 1.2, 0x5a3a24);                               // coffee table
    B.box(M.darkGlass, 549, FL + 1.6, 438, 0.1, 1.2, 2.4); B.box(M.plain, 549.3, FL + 0.3, 438, 0.6, 0.6, 3, 0x222222); // TV
    B.box(M.concrete, 562, FL + 0.5, 438.5, 5, 1.0, 1.4, 0xf0f0f0); B.box(M.plain, 562, FL + 1.02, 438.5, 5.2, 0.06, 1.6, 0x2a2a2a); // kitchen island
    col.box(562, FL + 0.5, 438.5, 5, 1, 1.4);
    B.box(M.plain, 566, FL + 1.2, 441.4, 3, 2.4, 0.8, 0x3a3a3a);                               // fridge/cabinets
    // bedroom
    B.box(M.fabric, 573.5, FL + 0.3, 422.5, 3.2, 0.6, 3.6, 0xffffff); B.box(M.wood, 573.5, FL + 0.8, 420.6, 3.4, 1.2, 0.2, 0x5a3a24);
    B.box(M.fabric, 573.5, FL + 0.64, 423.5, 3.2, 0.1, 1.8, 0x2a5a8a);
    col.box(573.5, FL + 0.3, 422.5, 3.2, 0.7, 3.6);
    this.poi.bed = { x: 571, z: 424.5 };
    for (const [px, pz] of [[549.5, 419.5], [567, 419.2], [576.8, 441]]) { B.geo(M.plain, new THREE.CylinderGeometry(0.35, 0.28, 0.7, 10), 0xeeeeee, { x: px, y: FL + 0.35, z: pz }); B.geo(M.plain, new THREE.IcosahedronGeometry(0.7, 1), 0x3f7a30, { x: px, y: FL + 1.3, z: pz }); }
    // indoor warm lights
    const L = new THREE.PointLight(0xffc890, 0, 16, 1.6); L.position.set(558, FL + 3.2, 432); this.group.add(L); this.nightLights = [L];
    const L2 = new THREE.PointLight(0xffc890, 0, 12, 1.6); L2.position.set(573, FL + 3.2, 425); this.group.add(L2); this.nightLights.push(L2);
    for (let x = 551; x < 577; x += 5) B.box(M.lamp, x, FL + H - 0.02, cz, 0.6, 0.04, 0.6, 0xffffff, { shadow: false });
    // deck + infinity pool (west)
    const DX0 = 518, DX1 = 548;
    B.box(M.wood, (DX0 + DX1) / 2, FL - 0.15, cz, DX1 - DX0, 0.3, 30, 0xffffff, { tile: 2 });
    col.plat(DX0, DX1, cz - 15, cz + 15, FL);
    // pool basin
    const px0 = 522, px1 = 542, pz0 = 421, pz1 = 435;
    const poolMat = new THREE.MeshPhysicalMaterial({ color: 0x2ec4d6, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.78, envMapIntensity: 1.2, emissive: 0x0a6f80, emissiveIntensity: 0.25 });
    const poolW = new THREE.Mesh(new THREE.PlaneGeometry(px1 - px0, pz1 - pz0).rotateX(-Math.PI / 2), poolMat); poolW.position.set((px0 + px1) / 2, FL + 0.02, (pz0 + pz1) / 2); this.group.add(poolW);
    this.pool = poolW; this.anim.push({ pool: poolMat });
    B.box(M.concrete, (px0 + px1) / 2, FL + 0.05, pz0 - 0.4, px1 - px0 + 1.6, 0.1, 0.8, 0xffffff, { shadow: false });
    B.box(M.concrete, (px0 + px1) / 2, FL + 0.05, pz1 + 0.4, px1 - px0 + 1.6, 0.1, 0.8, 0xffffff, { shadow: false });
    // loungers + umbrellas
    for (let i = 0; i < 4; i++) {
      const lx = 524 + i * 5, lz = 439.5;
      B.box(M.plain, lx, FL + 0.3, lz, 0.8, 0.12, 2.0, 0xffffff); B.box(M.plain, lx, FL + 0.55, lz + 0.85, 0.8, 0.5, 0.12, 0xffffff, { rotY: 0 });
      if (i % 2 === 0) { B.box(M.metal, lx + 2.5, FL + 1.3, lz, 0.06, 2.6, 0.06, 0xdddddd); B.geo(M.fabric, new THREE.ConeGeometry(1.8, 0.6, 8, 1, true), 0xf0ead8, { x: lx + 2.5, y: FL + 2.6, z: lz }); }
    }
    // path + steps down to the dock (west)
    const shore = findShore(DX0, cz, -1, 0, 0.6);
    const sx0 = DX0, sxa = shore.x + 1;
    const gy = heightAt(sxa, cz);
    col.plat(sxa, sx0, cz - 1.6, cz + 1.6, 0, { axis: 'x', a: sxa, b: sx0, y0: Math.max(gy, 1.6), y1: FL });
    const len = sx0 - sxa, rise = FL - Math.max(gy, 1.6);
    const sg = prep(boxGeo(Math.hypot(len, rise), 0.3, 3.2, 2)); sg.rotateZ(Math.atan2(rise, len)); sg.translate((sx0 + sxa) / 2, (FL + Math.max(gy, 1.6)) / 2 - 0.15, cz); B.add(M.wood, sg);
    // dock
    const DY = 1.6, dk0 = shore.x - 36, dk1 = sxa + 0.5;
    B.box(M.wood, (dk0 + dk1) / 2, DY - 0.15, cz, dk1 - dk0, 0.3, 3.2, 0xffffff, { tile: 2 });
    col.plat(dk0, dk1, cz - 1.6, cz + 1.6, DY);
    B.box(M.wood, dk0 + 5, DY - 0.15, cz + 5, 4, 0.3, 7, 0xffffff, { tile: 2 }); col.plat(dk0 + 3, dk0 + 7, cz + 1.5, cz + 8.5, DY);
    for (let x = dk0; x < dk1; x += 4) for (const z of [cz - 1.4, cz + 1.4]) B.box(M.wood, x, DY - 5, z, 0.3, 10, 0.3, 0x6a5038);
    B.box(M.lamp, dk0 + 0.5, DY + 1.2, cz - 1.4, 0.25, 0.25, 0.25, 0xffffff, { shadow: false }); B.box(M.metal, dk0 + 0.5, DY + 0.5, cz - 1.4, 0.1, 1, 0.1, 0x222222);
    this.lights.push(new THREE.Vector3(dk0 + 0.5, DY + 1.2, cz - 1.4));
    this.poi.villa = { x: cx, z: cz }; this.poi.villaDoor = { x: 546, z: 430 }; this.poi.villaDock = { x: dk0 + 6, z: cz };
    this.poi.villaBoat = { x: dk0 + 10, z: cz - 6, yaw: -Math.PI / 2 };
    this.poi.villaSpawn = { x: 560, z: 432, yaw: -Math.PI / 2 };
  }

  // ----------------------------------------------------------------------------- gang compound (Cayo Hueso Negro)
  buildCompound(B) {
    const M = this.M, col = this.col;
    const cx = -615, cz = 292, Y = 4.2;
    this.exclude.push({ x: cx, z: cz, r: 50 });
    // warehouse 36 x 22, door on the east side
    const x0 = cx - 18, x1 = cx + 18, z0 = cz - 11, z1 = cz + 11, H = 9;
    const wall = (ax, az, bx, bz) => { const w = Math.abs(bx - ax) || 0.4, d = Math.abs(bz - az) || 0.4; B.box(M.metal, (ax + bx) / 2, Y + H / 2, (az + bz) / 2, w, H, d, 0x9aa4a8, { tile: 3 }); col.box((ax + bx) / 2, Y + H / 2, (az + bz) / 2, w, H, d); };
    wall(x0, z0, x1, z0); wall(x0, z1, x1, z1); wall(x0, z0, x0, z1); wall(x1, z0, x1, cz - 4); wall(x1, cz + 4, x1, z1);
    B.box(M.metal, cx, Y + H + 0.6, cz, 38, 0.4, 24, 0x7a8488, { tile: 3 });
    B.box(M.metal, cx, Y + H + 1.6, cz, 38, 0.3, 4, 0x6a7478, { tile: 3 });
    B.box(M.concrete, cx, Y + 0.05, cz, 35.5, 0.1, 21.5, 0x8a8a84, { tile: 3, shadow: false });
    const L = new THREE.PointLight(0xffe0a0, 0, 30, 1.2); L.position.set(cx, Y + 7, cz); this.group.add(L); this.nightLights.push(L);
    // crates (cover) inside & containers outside
    const r = rng(77); this.cover = [];
    for (let i = 0; i < 9; i++) {
      const x = cx - 14 + r() * 26, z = cz - 8 + r() * 16, s = 1.3 + r() * 0.5;
      B.box(M.wood, x, Y + s / 2, z, s, s, s, 0xc8a878, { tile: 1 }); col.box(x, Y + s / 2, z, s, s, s);
    }
    const cc = [0xb03a2e, 0x2e6fb0, 0x3a8a4a, 0xd08a2a];
    for (let i = 0; i < 6; i++) {
      const x = cx + 24 + (i % 2) * 8, z = cz - 22 + Math.floor(i / 2) * 10; const c = cc[i % 4];
      B.box(M.metal, x, Y + 1.3, z, 6, 2.6, 2.5, c, { tile: 1.2 }); col.box(x, Y + 1.3, z, 6, 2.6, 2.5);
    }
    // ledger table
    B.box(M.wood, cx - 14, Y + 0.45, cz + 7, 2.5, 0.9, 1.2, 0x5a3a24); col.box(cx - 14, Y + 0.45, cz + 7, 2.5, 0.9, 1.2);
    this.poi.ledger = { x: cx - 14, z: cz + 5.5 };
    // dock on the east coast
    const shore = findShore(cx + 20, cz, 1, 0, 0.6);
    const DY = 1.6, d0 = shore.x - 4, d1 = shore.x + 30;
    B.box(M.wood, (d0 + d1) / 2, DY - 0.15, cz, d1 - d0, 0.3, 3.5, 0xffffff, { tile: 2 }); col.plat(d0, d1, cz - 1.75, cz + 1.75, DY);
    const gy = heightAt(d0 - 6, cz);
    col.plat(d0 - 8, d0, cz - 1.75, cz + 1.75, 0, { axis: 'x', a: d0 - 8, b: d0, y0: Math.max(gy, DY), y1: DY });
    for (let x = d0; x < d1; x += 4) for (const z of [cz - 1.6, cz + 1.6]) B.box(M.wood, x, DY - 5, z, 0.3, 10, 0.3, 0x6a5038);
    this.poi.compound = { x: cx, z: cz }; this.poi.compoundDock = { x: d1 - 4, z: cz }; this.poi.compoundBoat = { x: d1 - 6, z: cz + 6, yaw: Math.PI / 2 };
    this.poi.gangSpots = [[cx + 22, cz - 6], [cx + 24, cz + 8], [cx + 10, cz - 2], [cx - 4, cz + 4], [cx - 10, cz - 6], [cx - 15, cz + 3], [cx + 30, cz - 16], [cx + 5, cz + 6]].map(([x, z]) => ({ x, z }));
  }

  // ----------------------------------------------------------------------------- superyacht "Reina del Mar"
  buildYacht() {
    const g = new THREE.Group(); const col = this.col;
    const cx = -280, cz = -548, L = 64, Bm = 12, D = 5.2;
    const { hull, deck } = hullGeometry(L, Bm, D, { top: 0xf7f7f7, stripe: 0x0d2238, bottom: 0x101820, stripeY: [-0.75, -0.6], deadrise: 0.3 });
    const hm = new THREE.Mesh(hull, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide }));
    hm.castShadow = hm.receiveShadow = true; g.add(hm);
    const dm = new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ map: TX.woodTex(), roughness: 0.7 })); dm.receiveShadow = true; g.add(dm);
    const white = new THREE.MeshPhysicalMaterial({ color: 0xf5f5f5, roughness: 0.25, clearcoat: 0.8, side: THREE.DoubleSide });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0d1a24, roughness: 0.05, metalness: 0.8, side: THREE.DoubleSide });
    const add = (m, sx, sy, sz, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    // superstructure levels (local: length along z, bow +z)
    add(white, 9.5, 3.2, 30, 0, 1.6 + 0.3, -4); add(dark, 9.6, 1.4, 26, 0, 2.0, -4);
    add(white, 8, 2.6, 22, 0, 4.6, -6); add(dark, 8.1, 1.1, 18, 0, 4.7, -6);
    add(white, 6, 2.2, 12, 0, 6.9, -6); add(dark, 6.1, 0.9, 8, 0, 7.0, -3);
    add(white, 2, 2.5, 1.2, 0, 9.2, -8);  // mast
    const radar = add(white, 3.2, 0.15, 0.4, 0, 10.6, -8); this.anim.push({ spin: radar });
    // swim platform
    add(this.M.wood, Bm * 0.8, 0.25, 3, 0, -D * 0.8, -L / 2 - 1.4);
    // place in world: length along +x
    g.position.set(cx, D * 0.78, cz); g.rotation.y = Math.PI / 2;
    this.group.add(g);
    this.yacht = g;
    // walkable: main deck & salon (deck y in world = D*0.78 + 0.05*D ≈ 4.3)
    const DY = D * 0.78 + 0.26;
    const sternX = cx - L / 2, bowX = cx + L / 2;
    col.plat(sternX + 1, bowX - 10, cz - Bm / 2 + 0.6, cz + Bm / 2 - 0.6, DY);
    col.plat(bowX - 10, bowX - 3, cz - 2.5, cz + 2.5, DY + 0.4);
    // swim platform & stairs up
    const spY = D * 0.78 - D * 0.8 + 0.15;
    col.plat(sternX - 3, sternX, cz - 4.5, cz + 4.5, spY);
    col.plat(sternX - 0.2, sternX + 6, cz + 3, cz + 5.4, 0, { axis: 'x', a: sternX - 0.2, b: sternX + 6, y0: spY, y1: DY });
    const st = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.2, 2.4), white); st.position.set(sternX + 2.9, (spY + DY) / 2, cz + 4.2); st.rotation.z = Math.atan2(DY - spY, 6.2); g.parent.add(st);
    // hull body (solid), leaving the stern stair corridor open
    col.box((sternX + 6.2 + bowX - 2) / 2, (DY - 0.1 - 1.5) / 2, cz, bowX - 2 - sternX - 6.2, DY - 0.1 + 1.5, Bm - 1, 'hull');
    col.box(sternX + 3.1, (DY - 0.1 - 1.5) / 2, cz - 1.6, 6.2, DY - 0.1 + 1.5, 8.8, 'hull');
    // rails along deck edges
    col.box(cx, DY + 0.6, cz - Bm / 2 + 0.3, L - 6, 1.2, 0.3); col.box(cx, DY + 0.6, cz + Bm / 2 - 0.3, L - 6, 1.2, 0.3);
    // salon walls (superstructure lower level, local z -19..11 → world x cx-19..cx+11, width 9.5)
    const sx0 = cx - 19, sx1 = cx + 11, sz0 = cz - 4.75, sz1 = cz + 4.75;
    col.box((sx0 + sx1) / 2, DY + 1.6, sz0, sx1 - sx0, 3.2, 0.3); col.box((sx0 + sx1) / 2, DY + 1.6, sz1, sx1 - sx0, 3.2, 0.3);
    col.box(sx1, DY + 1.6, cz, 0.3, 3.2, 9.5); col.box(sx0, DY + 1.6, cz - 3.2, 0.3, 3.2, 3.1); col.box(sx0, DY + 1.6, cz + 3.2, 0.3, 3.2, 3.1);
    // vault inside the salon (front end)
    const vault = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, 1.6), new THREE.MeshStandardMaterial({ color: 0x5a6068, metalness: 0.9, roughness: 0.3 }));
    vault.position.set(sx1 - 1.5, DY + 0.9, cz); this.group.add(vault); col.box(sx1 - 1.5, DY + 0.9, cz, 1.6, 1.8, 1.6);
    const lamp = new THREE.PointLight(0xfff0d0, 0, 18, 1.4); lamp.position.set(cx - 4, DY + 2.8, cz); this.group.add(lamp); this.nightLights.push(lamp);
    this.poi.yacht = { x: cx, z: cz }; this.poi.yachtStern = { x: sternX - 1.5, z: cz }; this.poi.yachtVault = { x: sx1 - 3, z: cz };
    this.poi.yachtDeckY = DY;
    this.poi.yachtGuards = [[sternX + 6, cz - 2, DY], [cx - 8, cz + 5, DY], [cx + 16, cz - 4, DY], [cx + 22, cz + 3, DY], [cx - 12, cz - 1, DY], [cx + 4, cz + 1, DY], [sternX + 3, cz + 1, DY]].map(([x, z, y]) => ({ x, z, y }));
  }

  // ----------------------------------------------------------------------------- beach bar "La Ola" (east beach)
  buildBeachBar(B) {
    const M = this.M, col = this.col;
    const s = findShore(300, -150, 1, 0, 1.6); const x = s.x - 14, z = -150, y = heightAt(x, z);
    this.exclude.push({ x, z, r: 14 });
    B.box(M.wood, x, y + 0.2, z, 14, 0.4, 10, 0xffffff, { tile: 2 }); col.plat(x - 7, x + 7, z - 5, z + 5, y + 0.4);
    for (const [dx, dz] of [[-6.5, -4.5], [6.5, -4.5], [-6.5, 4.5], [6.5, 4.5]]) B.box(M.wood, x + dx, y + 2, z + dz, 0.3, 3.6, 0.3, 0x6a5038);
    // thatched roof
    B.geo(M.fabric, new THREE.ConeGeometry(9.5, 2.6, 4, 1), 0xc9a860, { x, y: y + 5, z, rotY: Math.PI / 4, sz: 0.75 });
    B.box(M.wood, x - 3, y + 0.95, z, 1, 1.1, 7, 0x8a5a3a); col.box(x - 3, y + 0.95, z, 1, 1.1, 7);
    for (let i = 0; i < 4; i++) B.geo(M.metal, new THREE.CylinderGeometry(0.25, 0.25, 0.8, 10), 0x666666, { x: x - 1.6, y: y + 0.8, z: z - 3 + i * 2 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: TX.signTex('LA OLA', '#36f0d0'), transparent: true, toneMapped: false }));
    sign.position.set(x + 4.2, y + 3.9, z); sign.rotation.y = Math.PI / 2; this.group.add(sign); this.anim.push({ neon: sign.material });
    for (let i = 0; i < 5; i++) { const ux = x + 12 + (i % 2) * 5, uz = z - 12 + i * 6, uy = heightAt(ux, uz); B.box(M.metal, ux, uy + 1.2, uz, 0.06, 2.4, 0.06, 0xdddddd); B.geo(M.fabric, new THREE.ConeGeometry(1.7, 0.5, 8, 1, true), [0xff6a5a, 0x3ac0e0, 0xffd040][i % 3], { x: ux, y: uy + 2.4, z: uz }); B.box(M.plain, ux + 1.2, uy + 0.2, uz, 0.8, 0.12, 2, 0xffffff); }
    const L = new THREE.PointLight(0xffb070, 0, 22, 1.3); L.position.set(x, y + 3.6, z); this.group.add(L); this.nightLights.push(L);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; B.box(M.lamp, x + Math.cos(a) * 6.6, y + 3.7, z + Math.sin(a) * 4.7, 0.18, 0.18, 0.18, 0xffffff, { shadow: false }); this.lights.push(new THREE.Vector3(x + Math.cos(a) * 6.6, y + 3.7, z + Math.sin(a) * 4.7)); }
    this.poi.bar = { x, z, y: y + 0.4 };
  }

  buildPerla(B) {
    const M = this.M; const cx = -280, cz = -650, y = 2.6;
    this.exclude.push({ x: cx, z: cz, r: 18 });
    for (let i = 0; i < 4; i++) {
      const hx = cx - 9 + i * 6, hz = cz + 6;
      B.box(M.wood, hx, y + 1.3, hz, 4, 2.6, 4, 0xd8b888, { tile: 1.5 }); B.geo(M.fabric, new THREE.ConeGeometry(3.6, 2, 4), 0xb89850, { x: hx, y: y + 3.6, z: hz, rotY: Math.PI / 4 });
      this.col.box(hx, y + 1.3, hz, 4, 2.6, 4);
    }
    this.poi.perla = { x: cx, z: cz };
  }

  buildLighthouse(B) {
    const isl = ISLANDS.find((s) => s.id === 'b3'); const x = isl.x + 10, z = isl.z, y = heightAt(x, z);
    this.exclude.push({ x, z, r: 8 });
    const M = this.M;
    for (let i = 0; i < 6; i++) B.geo(M.stucco, new THREE.CylinderGeometry(2.2 - i * 0.2, 2.4 - i * 0.2, 4, 16), i % 2 ? 0xc0392b : 0xffffff, { x, y: y + 2 + i * 4, z });
    B.geo(M.metal, new THREE.CylinderGeometry(1.6, 1.6, 0.4, 12), 0x222222, { x, y: y + 24.2, z });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, toneMapped: false });
    const head = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2, 12), lampMat); head.position.set(x, y + 25.4, z); this.group.add(head);
    // rotating beam
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(6, 140, 16, 1, true), beamMat); beam.rotation.z = Math.PI / 2; beam.position.x = 70;
    const piv = new THREE.Group(); piv.position.set(x, y + 25.4, z); piv.add(beam); this.group.add(piv);
    this.anim.push({ beam: piv, mat: beamMat });
    this.poi.lighthouse = { x, z };
  }

  // ----------------------------------------------------------------------------- palms, bushes, rocks (instanced, wind shader)
  buildVegetation() {
    const r = rng(1234);
    const palms = [], bushes = [], rocks = [];
    const excluded = (x, z) => this.exclude.some((e) => Math.hypot(e.x - x, e.z - z) < e.r) || (x > TOWN.x0 - 6 && x < TOWN.x1 + 6 && z > TOWN.z0 - 6 && z < TOWN.z1 + 6);
    for (const isl of ISLANDS) {
      const n = Math.round(isl.rx * isl.rz / 260);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 1.05;
        const x = isl.x + Math.cos(a) * isl.rx * d, z = isl.z + Math.sin(a) * isl.rz * d;
        if (excluded(x, z)) continue;
        const h = heightAt(x, z); if (h < 0.9) continue;
        const nrm = normalAt(x, z); if (nrm.y < 0.82) { if (h > 3 && r() < 0.4) rocks.push({ x, z, h, s: 1 + r() * 2.5 }); continue; }
        const beach = h < 3.2;
        const density = fbm(x * 0.02, z * 0.02, 2);
        if ((beach && r() < 0.55) || (!beach && r() < 0.2 * density + (h < 8 ? 0.15 : 0))) palms.push({ x, z, h, s: 0.8 + r() * 0.5, lean: (r() - 0.5) * 0.5 + (beach ? 0.25 : 0), yaw: r() * Math.PI * 2 });
        else if (!beach && r() < 0.8) bushes.push({ x, z, h, s: 0.6 + r() * 1.4 });
        if (h < 1.6 && r() < 0.04) rocks.push({ x, z, h, s: 0.5 + r() * 1.2 });
      }
    }
    for (const p of this.townPalms) palms.push({ x: p.x, z: p.z, h: TOWN.h, s: 1, lean: 0.05, yaw: r() * 6 });
    // villa palms
    for (const [x, z] of [[516, 418], [516, 444], [548, 452], [580, 410], [586, 448], [530, 452]]) palms.push({ x, z, h: heightAt(x, z), s: 1.1, lean: 0.2, yaw: r() * 6 });
    this.palms = palms;

    const windPatch = (mat, k) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = windTime;
        sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 ip = instanceMatrix[3];
          float hgt = max(position.y, 0.0);
          float sw = sin(uWind * 1.3 + ip.x * 0.05 + ip.z * 0.07) * 0.5 + sin(uWind * 2.9 + ip.x * 0.3) * 0.2;
          transformed.x += sw * ${k.toFixed(2)} * hgt * hgt * 0.01;
          transformed.z += sw * ${k.toFixed(2)} * 0.6 * hgt * hgt * 0.01;`);
      };
    };
    // palm trunk: curved tapered tube
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.0, 5, 0.6), new THREE.Vector3(0.9, 9.5, 1.6));
    const trunk = new THREE.TubeGeometry(curve, 14, 0.22, 8, false);
    const tp = trunk.attributes.position; const tuv = trunk.attributes.uv;
    for (let i = 0; i < tp.count; i++) { const t = tuv.getX(i); const c = curve.getPoint(t); const f = 1.25 - t * 0.45; tp.setXYZ(i, c.x + (tp.getX(i) - c.x) * f, tp.getY(i), c.z + (tp.getZ(i) - c.z) * f); tuv.setXY(i, tuv.getY(i), t * 9); }
    trunk.computeVertexNormals();
    // fronds: bent strips
    const fronds = [];
    const top = curve.getPoint(1);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + (i % 2) * 0.2, len = 3.6 + (i % 3) * 0.5, droop = 0.55 + (i % 4) * 0.12;
      const g = new THREE.PlaneGeometry(1.25, len, 1, 8); g.translate(0, len / 2, 0);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k), t = y / len; const x = p.getX(k); p.setXYZ(k, x * (1 - t * 0.6), Math.sin(t * 1.4) * len * 0.45 - t * t * len * droop, y * 0.95 + Math.abs(x) * -0.25); }
      g.rotateY(a); g.translate(top.x, top.y, top.z); g.computeVertexNormals(); fronds.push(g);
    }
    const coco = new THREE.SphereGeometry(0.17, 8, 6); const cocos = [];
    for (let i = 0; i < 4; i++) { const c = coco.clone(); c.translate(top.x + Math.cos(i * 1.6) * 0.3, top.y - 0.25, top.z + Math.sin(i * 1.6) * 0.3); cocos.push(c); }
    const frondGeo = mergeGeometries(fronds);
    const trunkMat = new THREE.MeshStandardMaterial({ map: TX.barkTex(), roughness: 0.9 }); windPatch(trunkMat, 1.0);
    const frondMat = new THREE.MeshStandardMaterial({ map: TX.leafTex(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }); windPatch(frondMat, 1.0);
    frondMat.map.wrapS = frondMat.map.wrapT = THREE.ClampToEdgeWrapping;
    const cocoMat = new THREE.MeshStandardMaterial({ color: 0x5a4a20, roughness: 0.6 }); windPatch(cocoMat, 1.0);
    const iT = new THREE.InstancedMesh(trunk, trunkMat, palms.length), iF = new THREE.InstancedMesh(frondGeo, frondMat, palms.length), iC = new THREE.InstancedMesh(mergeGeometries(cocos), cocoMat, palms.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    palms.forEach((p, i) => {
      e.set(p.lean * 0.3, p.yaw, 0); q.setFromEuler(e);
      m.compose(new THREE.Vector3(p.x, p.h - 0.3, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
      iT.setMatrixAt(i, m); iF.setMatrixAt(i, m); iC.setMatrixAt(i, m);
      this.col.box(p.x, p.h + 2, p.z, 0.5, 4, 0.5, 'palm');
    });
    for (const im of [iT, iF, iC]) { im.castShadow = true; im.receiveShadow = true; this.group.add(im); }

    // bushes
    const bg = new THREE.IcosahedronGeometry(1, 2); const bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(bp, i); const n = 0.75 + fbm(v.x * 2 + 3, v.z * 2 + v.y, 3) * 0.5; v.multiplyScalar(n); v.y *= 0.7; bp.setXYZ(i, v.x, v.y, v.z); }
    bg.computeVertexNormals();
    const bm = new THREE.MeshStandardMaterial({ color: 0x4a7a2e, roughness: 0.9 }); windPatch(bm, 0.3);
    const iB = new THREE.InstancedMesh(bg, bm, bushes.length); const cc = new THREE.Color();
    bushes.forEach((b, i) => { m.compose(new THREE.Vector3(b.x, b.h + b.s * 0.3, b.z), q.setFromEuler(e.set(0, b.x, 0)), new THREE.Vector3(b.s, b.s, b.s)); iB.setMatrixAt(i, m); iB.setColorAt(i, cc.setHSL(0.24 + (b.x % 7) * 0.008, 0.45, 0.24 + (b.z % 5) * 0.012)); });
    iB.castShadow = iB.receiveShadow = true; this.group.add(iB);
    // rocks
    const rg = new THREE.IcosahedronGeometry(1, 1); const rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(rp, i); v.multiplyScalar(0.7 + fbm(v.x * 1.7 + 9, v.z * 1.7 + v.y * 2, 3) * 0.6); v.y *= 0.65; rp.setXYZ(i, v.x, v.y, v.z); }
    rg.computeVertexNormals();
    const iR = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0x8c8478, roughness: 0.95, flatShading: true }), rocks.length);
    rocks.forEach((k, i) => { m.compose(new THREE.Vector3(k.x, k.h, k.z), q.setFromEuler(e.set(k.x, k.z, 0)), new THREE.Vector3(k.s, k.s, k.s)); iR.setMatrixAt(i, m); if (k.s > 1.4) this.col.box(k.x, k.h + k.s * 0.3, k.z, k.s * 1.2, k.s * 0.8, k.s * 1.2); });
    iR.castShadow = iR.receiveShadow = true; this.group.add(iR);
    // street-lamp glow sprites
    const sm = new THREE.SpriteMaterial({ map: TX.glowTex(), color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false });
    this.glowMat = sm;
    for (const p of this.lights) { const s = new THREE.Sprite(sm); s.position.copy(p); s.scale.setScalar(4); this.group.add(s); }
  }

  update(dt, night, t) {
    windTime.value = t; nightU.value = night;
    this.facadeMat.emissiveIntensity = night * 1.4;
    this.M.lamp.color.setScalar(0.35 + night * 1.8);
    this.glowMat.opacity = night * 0.9;
    for (const L of this.nightLights) L.intensity = night * 18;
    for (const a of this.anim) {
      if (a.neon) a.neon.opacity = 0.35 + night * 0.65 * (0.92 + Math.sin(t * 13) * 0.04 + (Math.sin(t * 0.7) > 0.97 ? -0.5 : 0));
      if (a.spin) a.spin.rotation.y = t * 2;
      if (a.beam) { a.beam.rotation.y = t * 0.6; a.mat.opacity = night * 0.16; }
      if (a.pool) a.pool.emissiveIntensity = 0.2 + night * 1.2;
    }
  }
}
export { islandAt };
