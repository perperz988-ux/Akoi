import * as THREE from 'three';
import { Builder, canvasTex } from './geo';
import { mulberry32, clamp, lerp } from './util';

export const N = 10;               // blocks per side
export const CELL = 64;            // block pitch (incl. road)
export const HALF = 320;
export const ROAD_HW = 7;          // half road width
export const LANE = 3.2;
export const WATER_Y = -1.2;
export const LAND = 335;           // land half-extent
export const BEACH_X1 = 410;       // beach ends
export const BRIDGE = { x0: 405, x1: 525, hw: 7 };
export const ISLAND = { x0: 520, x1: 650, z0: -75, z1: 75 };
export const roadPos = (i: number) => -HALF + CELL * i;
export const blockCenter = (b: number) => -HALF + CELL * b + CELL / 2;

export interface Box { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; kind?: string }
export interface Ramp { x: number; z: number; ang: number; len: number; w: number; h: number }
export type IKind = 'lobby' | 'club' | 'diner' | 'office' | 'apartment' | 'gang' | 'police' | 'hospital' | 'mall' | 'mansion' | 'gunshop' | 'clothes' | 'shop';
export interface Door { x: number; z: number; nx: number; nz: number; kind: IKind; name: string; w: number; d: number; seed: number }
export type Zone = 'deco' | 'downtown' | 'resid' | 'mid' | 'park' | 'stunt' | 'police' | 'hospital' | 'gang' | 'parking' | 'mall';

const NEON = [0xff2bd6, 0x00f0ff, 0xffe600, 0x9d4dff, 0x39ff88, 0xff6a00];
const PASTEL = [0xffb3c7, 0x9ff0e6, 0xfff1a8, 0xd6b8ff, 0xffd0a1, 0xb9f6ca, 0xffffff, 0xa8d8ff, 0xffc4e1];
const SIGN_WORDS = ['FLAMINGO', 'PALMS', 'LAGUNA', 'SUNSET', 'CORAL', 'NEON', 'PELICAN', 'MANGO', 'TIKI', 'BREEZE', 'AZUL', 'MIRAGE', 'DELFIN', 'SOL'];
const SIGN_SUFFIX = ['HOTEL', 'MOTEL', 'CLUB', 'DINER', 'INN', 'BAR', 'SUITES', 'DISCO', 'CAFÉ'];

export class World {
  scene: THREE.Scene;
  boxes: Box[] = [];
  private hash = new Map<number, Box[]>();
  ramps: Ramp[] = [];
  zones: Zone[][] = [];
  sun = new THREE.DirectionalLight(0xffffff, 1.4);
  hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b5a4a, 0.8);
  sky!: THREE.Mesh; skyU!: Record<string, THREE.IUniform>;
  water!: THREE.Mesh; waterNormal!: THREE.Texture;
  bldMat!: THREE.MeshLambertMaterial; neonMat!: THREE.MeshBasicMaterial; plainMat!: THREE.MeshLambertMaterial;
  signMats: THREE.MeshBasicMaterial[] = [];
  mapCanvas!: HTMLCanvasElement;
  flamingos: THREE.Vector3[] = [];
  parkingSpots: { x: number; z: number; h: number }[] = [];
  places: Record<string, THREE.Vector3> = {};
  night = 0;
  hour = 17.5;
  rain = 0; fog = 0;
  private rng = mulberry32(1986);
  private chunks = new Map<string, Builder>();
  doors: Door[] = []; private doorHash = new Map<number, Door[]>();
  noGrass: { x0: number; x1: number; z0: number; z1: number }[] = [];
  grassMat!: THREE.MeshLambertMaterial; sandTex!: THREE.Texture; grassTex!: THREE.Texture; walkTex!: THREE.Texture;
  cloudCover = 0.45; interior = false; grassOn = true;

  constructor(scene: THREE.Scene, shadows: boolean, mobile = false) {
    this.scene = scene;
    this.sun.castShadow = shadows;
    {
      const ms = mobile ? 1024 : 2048, r = mobile ? 55 : 80;
      this.sun.shadow.mapSize.set(ms, ms);
      const c = this.sun.shadow.camera; c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = 400;
      this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.06; this.sun.shadow.radius = 3;
    }
    scene.add(this.sun, this.sun.target, this.hemi);
    this.makeMaterials();
    this.makeSky();
    this.makeGround();
    this.layoutZones();
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz);
    this.buildStreetFurniture();
    this.buildBeach();
    this.buildIsland();
    this.buildRamps();
    this.placeFlamingos();
    this.flushChunks();
    this.drawMap();
    this.places = {
      'Playa Neón': new THREE.Vector3(372, 0, 40),
      'Centro': new THREE.Vector3(3, 0, 3),
      'Isla Mansión': new THREE.Vector3(585, 0, 25),
      'Parque de Saltos': new THREE.Vector3(blockCenter(5), 0, blockCenter(8) - 18),
      'Comisaría': new THREE.Vector3(roadPos(7) + 3, 0, blockCenter(1)),
      'Hospital': new THREE.Vector3(roadPos(2) + 3, 0, blockCenter(7)),
      'Barrio Mango (pandillas)': new THREE.Vector3(roadPos(1) + 3, 0, blockCenter(4)),
      'Puerto deportivo': new THREE.Vector3(398, 0, -200),
      'Centro comercial': new THREE.Vector3(roadPos(3) - 3, 0, blockCenter(1)),
    };
  }

  // ---------- materials ----------
  private makeMaterials() {
    const r = mulberry32(7);
    const winMap = canvasTex(256, 256, (c) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const x = i * 64, y = j * 64;
        c.fillStyle = '#e6e6e6'; c.fillRect(x, y + 56, 64, 8);
        const g = c.createLinearGradient(0, y + 12, 0, y + 46);
        g.addColorStop(0, '#5f86a8'); g.addColorStop(1, '#223548');
        c.fillStyle = g; c.fillRect(x + 10, y + 12, 44, 34);
        c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(x + 12, y + 14, 14, 6);
      }
    }, true);
    const winEmit = canvasTex(256, 256, (c) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256);
      const cols = ['#ffd27a', '#ffe9b0', '#ff8ad8', '#7ff3ff', '#ffc070'];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        if (r() < 0.5) { c.fillStyle = cols[Math.floor(r() * cols.length)]; c.fillRect(i * 64 + 10, j * 64 + 12, 44, 34); }
      }
    }, true);
    winMap.flipY = false; winEmit.flipY = false;
    this.bldMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: winMap, emissiveMap: winEmit, emissive: 0xffffff, emissiveIntensity: 0 });
    this.plainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.neonMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const noiseTex = (base: string, cols: string[], n: number, sz: number, extra?: (c: CanvasRenderingContext2D) => void) => canvasTex(256, 256, (c) => {
      c.fillStyle = base; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < n; i++) { c.fillStyle = cols[Math.floor(r() * cols.length)]; const w = 1 + r() * sz; c.globalAlpha = 0.25 + r() * 0.5; c.fillRect(r() * 256, r() * 256, w, w * (0.6 + r())); }
      c.globalAlpha = 1; extra?.(c);
    }, true);
    this.grassTex = noiseTex('#4f9a3a', ['#3d8a2e', '#5fae44', '#6cbb4a', '#2f6e24', '#78c255', '#8a9a3a'], 9000, 3);
    this.sandTex = noiseTex('#ecd59a', ['#f6e2ae', '#d9bf80', '#fff0c8', '#c8aa70', '#e8cf90'], 12000, 1.6);
    this.walkTex = noiseTex('#d9cbb8', ['#cbbca8', '#e4d8c6', '#bfb09c'], 4000, 2, (c) => { c.strokeStyle = 'rgba(90,70,60,0.35)'; c.lineWidth = 2; for (let i = 0; i <= 256; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.moveTo(0, i); c.lineTo(256, i); c.stroke(); } });
    this.grassMat = new THREE.MeshLambertMaterial({ map: this.grassTex, vertexColors: true });
  }

  private chunk(x: number, z: number, mat: 'bld' | 'plain' | 'neon' | 'road' | 'grass') {
    const key = `${Math.floor(x / 128)},${Math.floor(z / 128)},${mat}`;
    let b = this.chunks.get(key);
    if (!b) { b = new Builder(); this.chunks.set(key, b); }
    return b;
  }
  private roadMat!: THREE.MeshLambertMaterial;
  private flushChunks() {
    for (const [key, b] of this.chunks) {
      if (b.empty) continue;
      const mat = key.split(',')[2];
      const m = new THREE.Mesh(b.build(), mat === 'bld' ? this.bldMat : mat === 'neon' ? this.neonMat : mat === 'road' ? this.roadMat : mat === 'grass' ? this.grassMat : this.plainMat);
      m.castShadow = mat === 'bld' || mat === 'plain'; m.receiveShadow = mat !== 'neon';
      if (mat === 'plain') m.castShadow = true;
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m);
    }
    this.chunks.clear();
  }

  // ---------- collision ----------
  addBox(b: Box) {
    this.boxes.push(b);
    for (let cx = Math.floor(b.x0 / 32); cx <= Math.floor(b.x1 / 32); cx++)
      for (let cz = Math.floor(b.z0 / 32); cz <= Math.floor(b.z1 / 32); cz++) {
        const k = (cx + 100) * 1000 + (cz + 100);
        let l = this.hash.get(k); if (!l) this.hash.set(k, (l = [])); l.push(b);
      }
  }
  removeBox(b: Box) {
    const i = this.boxes.indexOf(b); if (i >= 0) this.boxes.splice(i, 1);
    for (let cx = Math.floor(b.x0 / 32); cx <= Math.floor(b.x1 / 32); cx++)
      for (let cz = Math.floor(b.z0 / 32); cz <= Math.floor(b.z1 / 32); cz++) {
        const l = this.hash.get((cx + 100) * 1000 + (cz + 100)); if (l) { const j = l.indexOf(b); if (j >= 0) l.splice(j, 1); }
      }
  }
  nearDoor(x: number, z: number, r = 2.2): Door | null {
    const l = this.doorHash.get((Math.floor(x / 32) + 100) * 1000 + Math.floor(z / 32) + 100) ?? [];
    let best: Door | null = null, bd = r * r;
    for (const d of [...l, ...(this.doorHash.get((Math.floor((x + 16) / 32) + 100) * 1000 + Math.floor((z + 16) / 32) + 100) ?? [])]) {
      const dd = (d.x - x) ** 2 + (d.z - z) ** 2; if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }
  private addDoor(d: Door) {
    this.doors.push(d);
    for (const k of [(Math.floor(d.x / 32) + 100) * 1000 + Math.floor(d.z / 32) + 100, (Math.floor((d.x - 16) / 32) + 100) * 1000 + Math.floor((d.z - 16) / 32) + 100]) {
      let l = this.doorHash.get(k); if (!l) this.doorHash.set(k, (l = [])); if (!l.includes(d)) l.push(d);
    }
  }
  /** Is (x,z) a lawn where grass blades should grow? */
  isGrass(x: number, z: number) {
    const I = ISLAND;
    let ok = false;
    if (x > I.x0 + 8 && x < I.x1 - 8 && z > I.z0 + 8 && z < I.z1 - 8) ok = true;
    else {
      const zn = this.zoneAt(x, z); if (zn !== 'park' && zn !== 'resid') return false;
      const bx = Math.floor((x + HALF) / CELL), bz = Math.floor((z + HALF) / CELL);
      const cx = blockCenter(bx), cz = blockCenter(bz);
      if (Math.abs(x - cx) > 21.8 || Math.abs(z - cz) > 21.8) return false;
      if (zn === 'park' && (Math.abs(x - cx) < 2.2 || Math.abs(z - cz) < 2.2)) return false;
      ok = true;
    }
    if (!ok) return false;
    for (const b of this.boxesAt(x, z)) if (x >= b.x0 - 0.3 && x <= b.x1 + 0.3 && z >= b.z0 - 0.3 && z <= b.z1 + 0.3 && b.y1 > 0.3) return false;
    for (const r of this.noGrass) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return false;
    return true;
  }
  boxesAt(x: number, z: number): Box[] { return this.hash.get((Math.floor(x / 32) + 100) * 1000 + (Math.floor(z / 32) + 100)) ?? EMPTY; }

  isLand(x: number, z: number) {
    if (Math.abs(x) <= LAND && Math.abs(z) <= LAND) return true;
    if (x > LAND && x <= BEACH_X1 && Math.abs(z) <= LAND) return true;
    if (x >= BRIDGE.x0 && x <= BRIDGE.x1 && Math.abs(z) <= BRIDGE.hw) return true;
    if (x >= ISLAND.x0 && x <= ISLAND.x1 && z >= ISLAND.z0 && z <= ISLAND.z1) return true;
    return false;
  }
  /** Terrain height without buildings. */
  baseHeight(x: number, z: number) {
    if (this.isLand(x, z)) {
      let h = 0;
      for (const r of this.ramps) {
        const dx = x - r.x, dz = z - r.z; const s = Math.sin(r.ang), c = Math.cos(r.ang);
        const u = dx * s + dz * c, v = dx * c - dz * s;
        if (u >= 0 && u <= r.len && Math.abs(v) <= r.w / 2) h = Math.max(h, (r.h * u) / r.len);
      }
      return h;
    }
    // shore slope east of beach
    if (x > BEACH_X1 && x < BEACH_X1 + 25 && Math.abs(z) < LAND) return lerp(0, -4, (x - BEACH_X1) / 25);
    return -4;
  }
  isWater(x: number, z: number) { return this.baseHeight(x, z) < WATER_Y - 0.3; }
  /** Highest walkable surface at (x,z) that is not above y + step. */
  groundAt(x: number, z: number, y: number, step = 0.7) {
    const base = this.baseHeight(x, z);
    let g = base <= y + step ? base : -1e9;
    for (const b of this.boxesAt(x, z)) {
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 <= y + step && b.y1 > g) g = b.y1;
    }
    return g === -1e9 ? base : g;
  }
  /** Push a vertical cylinder out of boxes. Returns true if pushed; out gets displacement. */
  collide(x: number, z: number, r: number, y: number, h: number, out: { x: number; z: number; nx: number; nz: number }) {
    out.x = 0; out.z = 0; out.nx = 0; out.nz = 0; let hit = false;
    const seen = SEEN; seen.clear();
    for (let ox = -1; ox <= 1; ox += 2) for (let oz = -1; oz <= 1; oz += 2) {
      for (const b of this.boxesAt(x + ox * r, z + oz * r)) {
        if (seen.has(b)) continue; seen.add(b);
        if (y >= b.y1 - 0.35 || y + h <= b.y0) continue;
        const px = clamp(x + out.x, b.x0, b.x1), pz = clamp(z + out.z, b.z0, b.z1);
        let dx = x + out.x - px, dz = z + out.z - pz; const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-4) {
          // centre inside box: push out along smallest axis
          const cx = x + out.x, cz = z + out.z;
          const l = cx - b.x0, rr = b.x1 - cx, t = cz - b.z0, bt = b.z1 - cz; const m = Math.min(l, rr, t, bt);
          if (m === l) { dx = -1; dz = 0; d = -l; } else if (m === rr) { dx = 1; dz = 0; d = -rr; }
          else if (m === t) { dx = 0; dz = -1; d = -t; } else { dx = 0; dz = 1; d = -bt; }
          out.x += dx * (r - d); out.z += dz * (r - d); out.nx = dx; out.nz = dz;
        } else {
          dx /= d; dz /= d; out.x += dx * (r - d); out.z += dz * (r - d); out.nx = dx; out.nz = dz;
        }
        hit = true;
      }
    }
    return hit;
  }
  /** Ray vs buildings and ground. Returns distance or Infinity. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxD: number) {
    let best = maxD;
    if (d.y < -1e-4) { const t = (0 - o.y) / d.y; if (t > 0 && t < best && this.isLand(o.x + d.x * t, o.z + d.z * t)) best = t; }
    const seen = SEEN; seen.clear();
    for (let s = 0; s <= best + 16; s += 16) {
      const px = o.x + d.x * s, pz = o.z + d.z * s;
      for (const b of this.boxesAt(px, pz)) {
        if (seen.has(b)) continue; seen.add(b);
        const t = rayBox(o, d, b); if (t >= 0 && t < best) best = t;
      }
      if (s > best) break;
    }
    return best;
  }
  lineOfSight(a: THREE.Vector3, b: THREE.Vector3) {
    const d = TMP.subVectors(b, a); const l = d.length(); d.divideScalar(l);
    return this.raycast(a, d, l) >= l - 0.5;
  }

  // ---------- sky ----------
  private makeSky() {
    this.skyU = {
      top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, night: { value: 0 }, time: { value: 0 }, cover: { value: 0.45 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `
        uniform vec3 top, mid, hor, sunCol, sunDir; uniform float night, time, cover; varying vec3 vP;
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<6;i++){ s+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main(){
          vec3 d = normalize(vP); float h = d.y;
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, h)); c = mix(c, top, smoothstep(0.22, 0.85, h));
          if (h < 0.0) c = mix(hor, hor*0.35, smoothstep(0.0, -0.3, h));
          float sd = dot(d, normalize(sunDir));
          float disc = smoothstep(0.9975, 0.9982, sd);
          // retro stripes on the lower part of the sun near the horizon
          vec3 sdn = normalize(sunDir);
          float rel = (d.y - sdn.y) / 0.06;
          float stripes = step(0.42, fract(d.y*140.0));
          if (rel < 0.0 && sdn.y < 0.25) disc *= mix(1.0, stripes, clamp(-rel*3.0, 0.0, 1.0));
          vec3 sunC = mix(sunCol, vec3(1.0,0.25,0.6), clamp(-rel*1.5,0.0,1.0)*step(sdn.y,0.25));
          c += sunC * disc * 1.4 + sunCol * pow(max(sd,0.0), 40.0) * 0.35;
          // moon
          float md = dot(d, -sdn); c += vec3(0.9,0.9,1.0) * smoothstep(0.9993,0.9996,md) * night;
          // clouds (2D cloud deck projected on the sky dome, self-shadowed toward the sun)
          if (h > 0.0) {
            vec2 cuv = d.xz / (h + 0.12) * 1.3 + vec2(time*0.012, time*0.005);
            float n = fbm(cuv);
            float n2 = fbm(cuv + normalize(sunDir.xz + 1e-4) * 0.12);
            float dens = smoothstep(0.56 - cover*0.34, 0.74 - cover*0.26, n);
            float lit = clamp(0.6 + (n - n2) * 5.0 - (n - 0.5) * 0.6, 0.0, 1.0);
            vec3 day = mix(vec3(0.62,0.64,0.72), vec3(1.0), lit);
            vec3 tint = mix(day, day * (sunCol*0.9 + 0.25), 0.55);
            vec3 nightC = mix(vec3(0.08,0.06,0.16), vec3(0.32,0.3,0.45), lit);
            vec3 cc = mix(tint, nightC, night);
            cc = mix(cc, vec3(0.45,0.47,0.52) * (1.0 - night*0.8), cover > 0.85 ? 0.6 : 0.0);
            cc += sunCol * pow(max(sd,0.0), 12.0) * 0.6 * (1.0 - dens*0.5);
            c = mix(c, cc, dens * smoothstep(0.0, 0.12, h) * 0.97);
          }
          // stars
          vec3 q = floor(d*260.0); float s = step(0.9975, hash(q)) * smoothstep(0.05, 0.4, h);
          c += vec3(s) * night * (0.6 + 0.4*sin(time*3.0 + hash(q)*20.0));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), mat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  private static KEYS: [number, number, number, number, number, number, number, number][] = [
    // hour, top, mid, horizon, sunColor, sunIntensity, ambientCol, ambientInt
    [0, 0x07031a, 0x1a0a3d, 0x3a1460, 0x8a9cff, 0.25, 0x5a4a9a, 0.75],
    [5, 0x0d0630, 0x2a1660, 0x6a2a80, 0x9aa0ff, 0.25, 0x5a4a9a, 0.75],
    [6.5, 0x3d3a9a, 0xb06aa8, 0xffa0a0, 0xffb08a, 0.8, 0x9a88b8, 0.75],
    [9, 0x2f8fff, 0x7cc4ff, 0xd8f0ff, 0xfff3dd, 1.5, 0xb8d0f0, 0.85],
    [16, 0x2f8fff, 0x7cc4ff, 0xd8f0ff, 0xfff0d6, 1.45, 0xb8d0f0, 0.85],
    [18, 0x4a2ca0, 0xd0508a, 0xffa060, 0xff9a5c, 1.0, 0xd0b0c8, 0.95],
    [19.3, 0x24105a, 0x8a1f7a, 0xff4a6a, 0xff6a6a, 0.55, 0xb090c8, 0.85],
    [20.5, 0x0d0430, 0x3a1060, 0x9a2a80, 0xa08aff, 0.3, 0x6a50a8, 0.75],
    [24, 0x07031a, 0x1a0a3d, 0x3a1460, 0x8a9cff, 0.25, 0x5a4a9a, 0.75],
  ];

  private ca = new THREE.Color(); private cb = new THREE.Color(); private cv = new THREE.Vector3();
  private mixKey(i: number, a: number, b: number, t: number, out: THREE.Color) {
    void i; return out.copy(this.ca.setHex(a)).lerp(this.cb.setHex(b), t);
  }
  update(dt: number, center: THREE.Vector3, timeSpeed: number) {
    this.hour = (this.hour + dt * timeSpeed) % 24;
    const K = World.KEYS; let k = 0;
    while (k < K.length - 2 && K[k + 1][0] <= this.hour) k++;
    const A = K[k], B = K[k + 1]; const t = clamp((this.hour - A[0]) / (B[0] - A[0]), 0, 1);
    const U = this.skyU;
    this.mixKey(0, A[1], B[1], t, U.top.value); this.mixKey(0, A[2], B[2], t, U.mid.value); this.mixKey(0, A[3], B[3], t, U.hor.value);
    this.mixKey(0, A[4], B[4], t, U.sunCol.value);
    const rainDim = 1 - this.rain * 0.45;
    U.top.value.multiplyScalar(rainDim); U.mid.value.multiplyScalar(rainDim);
    if (this.rain > 0) U.hor.value.lerp(this.cb.setHex(0x8890a0).multiplyScalar(1 - this.night * 0.7), this.rain * 0.6);
    const sunI = lerp(A[5], B[5], t) * (1 - this.rain * 0.6);
    this.mixKey(0, A[6], B[6], t, this.hemi.color); this.hemi.intensity = lerp(A[7], B[7], t);
    this.hemi.groundColor.copy(this.hemi.color).multiplyScalar(0.55);
    // sun path: rises in the west, sets over the ocean (east)
    const ang = ((this.hour - 6) / 12) * Math.PI;
    const el = Math.sin(ang);
    const dir = new THREE.Vector3(-Math.cos(ang), Math.max(el, -0.3), 0.35).normalize();
    const lightDir = el > 0.02 ? dir : dir.clone().negate().setY(Math.max(0.4, -el));
    U.sunDir.value.copy(dir);
    this.sun.color.copy(U.sunCol.value); this.sun.intensity = sunI;
    const sc = this.cv.set(Math.round(center.x / 2) * 2, center.y, Math.round(center.z / 2) * 2); // snap to cut shimmer
    this.sun.position.copy(sc).addScaledVector(lightDir.normalize(), 150);
    this.sun.target.position.copy(sc);
    if (this.interior) { this.sun.intensity *= 0.15; this.hemi.intensity = Math.max(this.hemi.intensity, 1.25); this.hemi.color.lerp(this.cb.setHex(0xfff4e8), 0.7); this.hemi.groundColor.setHex(0xd8d0c8); }
    this.night = clamp(el < 0.1 ? (0.1 - el) * 4 : 0, 0, 1);
    U.night.value = this.night; U.time.value += dt;
    U.cover.value = Math.min(1, this.cloudCover + this.rain * 0.6);
    this.bldMat.emissiveIntensity = this.night * 0.9 + this.rain * 0.1;
    const nb = 0.75 + this.night * 0.5; this.neonMat.color.setRGB(nb, nb, nb);
    for (const m of this.signMats) m.color.setRGB(nb, nb, nb);
    this.sky.position.copy(center);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(U.hor.value).lerp(U.mid.value, 0.3);
    const fogFar = lerp(650, 140, this.fog) * (1 - this.rain * 0.35);
    fog.far = fogFar; fog.near = fogFar * 0.25;
    (this.water.material as THREE.MeshPhongMaterial).color.setHex(0x1aa7c0).lerp(this.cb.setHex(0x1a1060), this.night * 0.7);
    this.waterNormal.offset.x += dt * 0.012; this.waterNormal.offset.y += dt * 0.008;
    this.water.position.x = Math.round(center.x / 50) * 50; this.water.position.z = Math.round(center.z / 50) * 50;
    this.waterNormal.offset.x -= 0; // (texture is world-anchored via repeat; small drift is fine)
  }

  // ---------- ground ----------
  private makeGround() {
    const rTex = canvasTex(64, 256, (c) => {
      c.fillStyle = '#3b3b44'; c.fillRect(0, 0, 64, 256);
      for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.06)`; c.fillRect(Math.random() * 64, Math.random() * 256, 2, 2); }
      c.fillStyle = '#ffd34a'; c.fillRect(30, 0, 4, 128);
      c.fillStyle = '#e8e8e8'; c.fillRect(2, 0, 2, 256); c.fillRect(60, 0, 2, 256);
    }, true);
    this.roadMat = new THREE.MeshLambertMaterial({ map: rTex, vertexColors: true });
    // land slab (sidewalk colour)
    const land = new THREE.Mesh(new THREE.BoxGeometry(LAND * 2, 1, LAND * 2), new THREE.MeshLambertMaterial({ map: (() => { const t = this.walkTex.clone(); t.needsUpdate = true; t.repeat.set(LAND * 2 / 6, LAND * 2 / 6); return t; })() }));
    land.position.y = -0.5; land.receiveShadow = true; this.scene.add(land);
    // roads
    for (let i = 0; i <= N; i++) {
      const p = roadPos(i);
      for (let s = -HALF - ROAD_HW; s < HALF + ROAD_HW; s += 64) {
        const e = Math.min(s + 64, HALF + ROAD_HW);
        const b1 = this.chunk(p, s + 32, 'road'); b1.quad(p - ROAD_HW, s, p + ROAD_HW, e, 0.03, 0xffffff, 0, s / 16, 1, e / 16);
        const b2 = this.chunk(s + 32, p, 'road'); b2.quad(s, p - ROAD_HW, e, p + ROAD_HW, 0.031, 0xffffff, 0, s / 16, 1, e / 16, true);
      }
    }
    // intersections (plain asphalt, covers lines) + crosswalks
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = roadPos(i), z = roadPos(j); const b = this.chunk(x, z, 'plain');
      b.box(x, 0.02, z, ROAD_HW * 2, 0.05, ROAD_HW * 2, 0x3b3b44);
      for (let k = -5; k <= 5; k += 2) {
        b.box(x + k, 0.03, z - ROAD_HW - 1.2, 1, 0.04, 2.2, 0xf0f0f0); b.box(x + k, 0.03, z + ROAD_HW + 1.2, 1, 0.04, 2.2, 0xf0f0f0);
        b.box(x - ROAD_HW - 1.2, 0.03, z + k, 2.2, 0.04, 1, 0xf0f0f0); b.box(x + ROAD_HW + 1.2, 0.03, z + k, 2.2, 0.04, 1, 0xf0f0f0);
      }
    }
    // water
    const wn = canvasTex(256, 256, (c) => {
      const img = c.createImageData(256, 256);
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const a = (x / 256) * Math.PI * 2, b = (y / 256) * Math.PI * 2;
        const nx = Math.cos(a * 3 + Math.sin(b * 2) * 2) * 0.5 + Math.cos(a * 7 + b * 5) * 0.25;
        const ny = Math.cos(b * 4 + Math.sin(a * 3)) * 0.5 + Math.sin(b * 9 - a * 2) * 0.25;
        const i = (y * 256 + x) * 4; img.data[i] = 128 + nx * 90; img.data[i + 1] = 128 + ny * 90; img.data[i + 2] = 255; img.data[i + 3] = 255;
      }
      c.putImageData(img, 0, 0);
    }, true);
    wn.colorSpace = THREE.NoColorSpace; wn.repeat.set(120, 120);
    this.waterNormal = wn;
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshPhongMaterial({
      color: 0x1aa7c0, specular: 0xffffff, shininess: 90, normalMap: wn, normalScale: new THREE.Vector2(0.6, 0.6), transparent: true, opacity: 0.88,
    }));
    this.water.rotation.x = -Math.PI / 2; this.water.position.y = WATER_Y; this.water.receiveShadow = true;
    this.scene.add(this.water);
    // sea floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: 0x0b3a52 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -4; this.scene.add(floor);
  }

  private layoutZones() {
    for (let bx = 0; bx < N; bx++) {
      this.zones.push([]);
      for (let bz = 0; bz < N; bz++) {
        let z: Zone = 'mid';
        if (bx === 9) z = 'deco';
        else if (bx >= 4 && bx <= 6 && bz >= 3 && bz <= 6) z = 'downtown';
        else if (bx <= 2) z = 'resid';
        if ((bx === 3 && bz === 3) || (bx === 6 && bz === 1) || (bx === 8 && bz === 8) || (bx === 1 && bz === 8)) z = 'park';
        if (bx === 5 && bz === 8) z = 'stunt';
        if (bx === 7 && bz === 1) z = 'police';
        if (bx === 2 && bz === 7) z = 'hospital';
        if (bx === 1 && (bz === 4 || bz === 5)) z = 'gang';
        if (bx === 8 && bz === 5) z = 'parking';
        if (bx === 3 && bz === 1) z = 'mall';
        this.zones[bx].push(z);
      }
    }
  }
  zoneAt(x: number, z: number): Zone | null {
    const bx = Math.floor((x + HALF) / CELL), bz = Math.floor((z + HALF) / CELL);
    if (bx < 0 || bz < 0 || bx >= N || bz >= N) return null;
    return this.zones[bx][bz];
  }

  // ---------- blocks ----------
  private building(x: number, z: number, w: number, d: number, h: number, color: number, opts: { neon?: number; deco?: boolean; glass?: boolean; sign?: string; signFace?: number; kind?: IKind; door?: boolean } = {}) {
    const R = this.rng;
    if (opts.door !== false && w > 6 && d > 6) this.makeDoor(x, z, w, d, h, opts);
    const b = this.chunk(x, z, 'bld');
    const uo = Math.floor(R() * 4) * 0.25;
    b.box(x, h / 2, z, w, h, d, color, 'wall', uo);
    this.addBox({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: -2, y1: h });
    const p = this.chunk(x, z, 'plain');
    // roof parapet + AC units
    const rc = new THREE.Color(color).multiplyScalar(0.85);
    p.box(x, h + 0.3, z - d / 2 + 0.2, w, 0.6, 0.4, rc); p.box(x, h + 0.3, z + d / 2 - 0.2, w, 0.6, 0.4, rc);
    p.box(x - w / 2 + 0.2, h + 0.3, z, 0.4, 0.6, d, rc); p.box(x + w / 2 - 0.2, h + 0.3, z, 0.4, 0.6, d, rc);
    if (R() < 0.6) p.box(x + (R() - 0.5) * w * 0.5, h + 0.8, z + (R() - 0.5) * d * 0.5, 2.5, 1.6, 2, 0xb0b0b8);
    // base band
    p.box(x, 0.6, z, w + 0.3, 1.2, d + 0.3, rc.clone().multiplyScalar(0.8));
    const neon = opts.neon ?? NEON[Math.floor(R() * NEON.length)];
    const n = this.chunk(x, z, 'neon');
    if (opts.deco) {
      // art-deco stepped crown + neon bands
      const h2 = 3 + R() * 5;
      b.box(x, h + h2 / 2, z, w * 0.6, h2, d * 0.6, color, 'wall', uo);
      p.box(x, h + h2 + 1.5, z, w * 0.25, 3, d * 0.25, color);
      this.addBox({ x0: x - w * 0.3, x1: x + w * 0.3, z0: z - d * 0.3, z1: z + d * 0.3, y0: h, y1: h + h2 });
      n.box(x, h - 0.3, z, w + 0.25, 0.3, d + 0.25, neon);
      n.box(x, 4.2, z, w + 0.25, 0.25, d + 0.25, NEON[(NEON.indexOf(neon) + 1) % NEON.length]);
      // vertical fins on the street faces
      for (const sx of [-1, 1]) n.box(x + sx * (w / 2 + 0.12), h / 2 + 2, z, 0.2, h - 4, 0.3, neon);
    } else if (opts.glass) {
      n.box(x, h + 0.1, z, w + 0.2, 0.25, d + 0.2, neon);
      if (R() < 0.5) { p.box(x, h + 6, z, 0.4, 12, 0.4, 0xdddddd); n.box(x, h + 12.3, z, 0.7, 0.7, 0.7, 0xff2020); }
      if (R() < 0.6) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) n.box(x + sx * (w / 2 + 0.05), h / 2, z + sz * (d / 2 + 0.05), 0.2, h, 0.2, neon);
      }
    } else if (R() < 0.55) {
      n.box(x, h - 0.2, z, w + 0.2, 0.2, d + 0.2, neon);
    }
    if (opts.sign) this.sign(x, z, w, d, h, opts.sign, neon, opts.signFace ?? 0);
  }

  private makeDoor(x: number, z: number, w: number, d: number, h: number, opts: { kind?: IKind; sign?: string; glass?: boolean; deco?: boolean }) {
    const bx = clamp(Math.floor((x + HALF) / CELL), 0, N - 1), bz = clamp(Math.floor((z + HALF) / CELL), 0, N - 1);
    const zone = x > LAND ? 'mansion' : this.zones[bx]?.[bz];
    let dx = x - blockCenter(bx), dz = z - blockCenter(bz);
    if (x > LAND) { dx = -1; dz = 0; }
    let nx = 0, nz = 0;
    if (Math.abs(dx) >= Math.abs(dz)) nx = dx >= 0 ? 1 : -1; else nz = dz >= 0 ? 1 : -1;
    if (zone === 'deco') { nx = 1; nz = 0; }
    const R = this.rng;
    let kind: IKind = opts.kind ?? 'shop';
    const sg = (opts.sign ?? '').toUpperCase();
    if (!opts.kind) {
      if (zone === 'police') kind = 'police'; else if (zone === 'hospital') kind = 'hospital'; else if (zone === 'mall') kind = 'mall';
      else if (zone === 'gang') kind = 'gang'; else if (zone === 'resid') kind = 'apartment'; else if (zone === 'mansion') kind = 'mansion';
      else if (/CLUB|DISCO/.test(sg)) kind = 'club'; else if (/DINER|CAFÉ|BAR/.test(sg)) kind = 'diner';
      else if (zone === 'deco' || /HOTEL|MOTEL|INN|SUITES/.test(sg)) kind = 'lobby';
      else if (opts.glass || zone === 'downtown') kind = R() < 0.75 ? 'office' : 'club';
      else kind = (['apartment', 'shop', 'gunshop', 'clothes', 'diner', 'office', 'club', 'apartment'] as IKind[])[Math.floor(R() * 8)];
    }
    const names: Record<IKind, string> = { lobby: opts.sign || 'Hotel', club: opts.sign || 'Discoteca', diner: opts.sign || 'Cafetería', office: 'Oficinas', apartment: 'Apartamento', gang: 'Guarida Mango', police: 'Comisaría', hospital: 'Hospital', mall: 'Mall Retro', mansion: 'Mansión', gunshop: 'Armería Bang Bang', clothes: 'Tienda de ropa', shop: 'Tienda 24h' };
    const fx = x + nx * (w / 2), fz = z + nz * (d / 2);
    const p = this.chunk(fx, fz, 'plain'), n = this.chunk(fx, fz, 'neon');
    const dw = kind === 'mansion' || kind === 'lobby' || kind === 'mall' ? 3 : 1.8;
    const sx = nz !== 0 ? dw : 0.12, sz = nx !== 0 ? dw : 0.12;
    p.box(fx + nx * 0.06, 1.35, fz + nz * 0.06, sx, 2.7, sz, 0x1a2230);
    n.box(fx + nx * 0.1, 2.8, fz + nz * 0.1, nz !== 0 ? dw + 0.4 : 0.1, 0.12, nx !== 0 ? dw + 0.4 : 0.1, kind === 'club' ? 0xff2bd6 : kind === 'gang' ? 0xff3030 : 0x00f0ff);
    p.box(fx + nx * 0.9, 3.1, fz + nz * 0.9, nz !== 0 ? dw + 1 : 1.8, 0.12, nx !== 0 ? dw + 1 : 1.8, 0xffffff);
    p.box(fx + nx * 0.6, 0.13, fz + nz * 0.6, nz !== 0 ? dw + 0.6 : 1.2, 0.04, nx !== 0 ? dw + 0.6 : 1.2, kind === 'club' ? 0x9d4dff : 0xb03050);
    this.addDoor({ x: fx + nx * 1.0, z: fz + nz * 1.0, nx, nz, kind, name: names[kind], w, d, seed: Math.floor(R() * 1e6) });
  }

  private sign(x: number, z: number, w: number, d: number, h: number, text: string, neon: number, face: number) {
    const col = '#' + neon.toString(16).padStart(6, '0');
    const tex = canvasTex(512, 128, (c) => {
      c.fillStyle = '#12051f'; c.fillRect(0, 0, 512, 128);
      c.strokeStyle = col; c.lineWidth = 6; c.strokeRect(6, 6, 500, 116);
      c.font = 'italic bold 72px "Trebuchet MS", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.shadowColor = col; c.shadowBlur = 18; c.fillStyle = '#fff'; c.fillText(text, 256, 68);
      c.fillStyle = col; c.fillText(text, 256, 68);
    });
    const m = new THREE.MeshBasicMaterial({ map: tex });
    this.signMats.push(m);
    const sw = Math.min(face % 2 === 0 ? d : w, 18) * 0.9; const sh = sw / 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), m);
    const y = Math.min(h - sh / 2 - 1, 9);
    // face: 0=+x, 1=-z(north), 2=-x, 3=+z
    if (face === 0) { mesh.position.set(x + w / 2 + 0.15, y, z); mesh.rotation.y = Math.PI / 2; }
    else if (face === 2) { mesh.position.set(x - w / 2 - 0.15, y, z); mesh.rotation.y = -Math.PI / 2; }
    else if (face === 1) { mesh.position.set(x, y, z - d / 2 - 0.15); mesh.rotation.y = Math.PI; }
    else { mesh.position.set(x, y, z + d / 2 + 0.15); }
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    this.scene.add(mesh);
  }

  palm(x: number, z: number, hgt = 7 + this.rng() * 5) {
    const p = this.chunk(x, z, 'plain'); const R = this.rng;
    const lean = (R() - 0.5) * 0.5, la = R() * Math.PI * 2;
    let px = x, pz = z, py = 0; const seg = 6; const sl = hgt / seg;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < seg; i++) {
      const t = i / seg; const off = lean * t * t * hgt;
      const nx = x + Math.cos(la) * off, nz = z + Math.sin(la) * off;
      p.box((px + nx) / 2, py + sl / 2, (pz + nz) / 2, 0.45 - t * 0.12, sl + 0.05, 0.45 - t * 0.12, i % 2 ? 0x9a6a42 : 0x8a5c38);
      px = nx; pz = nz; py += sl;
    }
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + R();
      e.set(0.55 + R() * 0.35, a, 0, 'YXZ'); q.setFromEuler(e);
      const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      m.compose(new THREE.Vector3(px + dir.x * 1.6, py - 0.2 + dir.y * 1.6 - 0.4, pz + dir.z * 1.6), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, a, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      p.boxM(m, 0.9, 0.08, 3.6, k % 2 ? 0x2fa84f : 0x3dbf5a);
    }
    p.box(px, py - 0.2, pz, 0.7, 0.6, 0.7, 0x5a3a20);
  }

  private buildBlock(bx: number, bz: number) {
    const R = this.rng; const cx = blockCenter(bx), cz = blockCenter(bz); const z = this.zones[bx][bz];
    const A = 22; // buildable half extent
    const p = this.chunk(cx, cz, 'plain');
    const lot = (col: number) => {
      if (col === 0x63c25a || col === 0x7ccf6a) { this.chunk(cx, cz, 'grass').quad(cx - A, cz - A, cx + A, cz + A, 0.1, 0xffffff, (cx - A) / 5, (cz - A) / 5, (cx + A) / 5, (cz + A) / 5); p.box(cx, 0.04, cz, A * 2, 0.08, A * 2, 0x6b5a40); }
      else p.box(cx, 0.06, cz, A * 2, 0.12, A * 2, col);
    };
    if (z === 'deco') {
      lot(0xe8dccb);
      const n = 2;
      for (let i = 0; i < n; i++) {
        const zz = cz - A + (i + 0.5) * (A * 2 / n);
        const h = 12 + Math.floor(R() * 4) * 4;
        const name = SIGN_WORDS[Math.floor(R() * SIGN_WORDS.length)] + ' ' + SIGN_SUFFIX[Math.floor(R() * SIGN_SUFFIX.length)];
        this.building(cx + 2, zz, 30, A * 2 / n - 4, h, PASTEL[Math.floor(R() * PASTEL.length)], { deco: true, sign: name, signFace: 0 });
        // awning + café tables facing the beach
        const pp = this.chunk(cx, zz, 'plain'); pp.box(cx + 18.6, 3.2, zz, 2.6, 0.2, A * 2 / n - 6, PASTEL[Math.floor(R() * PASTEL.length)]);
        this.palm(cx + 20.5, zz - 8); this.palm(cx + 20.5, zz + 8);
      }
    } else if (z === 'downtown') {
      lot(0xcfd2d8);
      const tall = 40 + Math.floor(R() * 18) * 4;
      if (R() < 0.5) {
        this.building(cx, cz, 34, 34, tall, pickArr([0x6fc3e8, 0x8ea8ff, 0xff9ad5, 0x7fe0d0, 0xb0b8c8], R), { glass: true });
      } else {
        this.building(cx - 10, cz - 10, 20, 20, tall, pickArr([0x6fc3e8, 0x8ea8ff, 0xb0b8c8], R), { glass: true });
        this.building(cx + 11, cz + 6, 18, 28, 24 + Math.floor(R() * 6) * 4, pickArr(PASTEL, R), { glass: true });
        this.building(cx - 10, cz + 13, 20, 14, 12, pickArr(PASTEL, R), {});
      }
    } else if (z === 'resid' || z === 'gang') {
      lot(z === 'gang' ? 0xb8a890 : 0x7ccf6a);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const hx = cx + (i - 0.5) * 22, hz = cz + (j - 0.5) * 22;
        const h = z === 'gang' ? 8 + Math.floor(R() * 2) * 4 : 4 + Math.floor(R() * 2) * 4;
        const col = z === 'gang' ? pickArr([0xd08a6a, 0xc8b070, 0xa0c0a0, 0xd0a0c0], R) : pickArr(PASTEL, R);
        this.building(hx, hz, 13, 11, h, col, { neon: z === 'gang' ? 0xff2b2b : undefined });
        if (z === 'resid') {
          // pool + fence-ish hedge
          const pp = this.chunk(hx, hz, 'neon'); pp.box(hx + 2, 0.14, hz + (j ? 7.5 : -7.5), 7, 0.05, 3.2, 0x38d6ff); this.noGrass.push({ x0: hx - 2, x1: hx + 6, z0: hz + (j ? 7.5 : -7.5) - 2, z1: hz + (j ? 7.5 : -7.5) + 2 }); p.box(hx + 2, 0.12, hz + (j ? 7.5 : -7.5), 8, 0.06, 4.2, 0xf0f0f0);
          this.palm(hx - 8, hz + (j ? 8 : -8));
        } else {
          // graffiti-coloured walls & barrels
          p.box(hx + 7.5, 1, hz, 0.4, 2, 10, pickArr([0xff4fa0, 0x30e0ff, 0xffe030], R));
        }
      }
      if (z === 'gang') {
        const n = this.chunk(cx, cz, 'neon');
        n.box(cx, 0.15, cz, 3, 0.1, 3, 0xff2b2b);
      }
    } else if (z === 'park' || z === 'stunt') {
      lot(0x63c25a);
      const n = z === 'stunt' ? 6 : 14;
      for (let i = 0; i < n; i++) this.palm(cx + (R() - 0.5) * A * 1.8, cz + (R() - 0.5) * A * 1.8);
      if (z === 'park') {
        p.box(cx, 0.15, cz, 4, 0.2, A * 2, 0xe0d0b0); p.box(cx, 0.15, cz, A * 2, 0.2, 4, 0xe0d0b0);
        // fountain
        p.box(cx, 0.5, cz, 6, 1, 6, 0xffffff); this.chunk(cx, cz, 'neon').box(cx, 1.02, cz, 5, 0.05, 5, 0x38d6ff);
        this.addBox({ x0: cx - 3, x1: cx + 3, z0: cz - 3, z1: cz + 3, y0: 0, y1: 1 });
      } else {
        p.box(cx, 0.08, cz, A * 2, 0.16, A * 2, 0x9a9aa8);
      }
    } else if (z === 'police') {
      lot(0xbfc4cc);
      this.building(cx, cz - 6, 36, 24, 16, 0xf2f2f2, { neon: 0x2b6bff, sign: 'POLICÍA', signFace: 2 });
      this.chunk(cx, cz, 'neon').box(cx - 18.2, 14, cz - 6, 0.2, 0.6, 24, 0xff2020);
    } else if (z === 'hospital') {
      lot(0xd8e8e0);
      this.building(cx + 2, cz, 26, 36, 20, 0xffffff, { neon: 0x39ff88, sign: 'HOSPITAL', signFace: 2 });
      const n = this.chunk(cx, cz, 'neon'); n.box(cx + 2, 20.6, cz, 6, 0.3, 1.6, 0xff2020); n.box(cx + 2, 20.6, cz, 1.6, 0.3, 6, 0xff2020);
    } else if (z === 'parking') {
      lot(0x55555f);
      for (let i = 0; i < 6; i++) for (let s = -1; s <= 1; s += 2) {
        const x = cx - 15 + i * 6, zz = cz + s * 10;
        p.box(x - 3, 0.13, zz, 0.15, 0.02, 5, 0xffffff);
        this.parkingSpots.push({ x, z: zz, h: s > 0 ? Math.PI : 0 });
      }
    } else if (z === 'mall') {
      lot(0xe0d6e8);
      this.building(cx, cz, 40, 30, 10, 0xffc4e1, { neon: 0x00f0ff, sign: 'MALL RETRO', signFace: 0 });
      this.building(cx, cz + 18, 24, 6, 6, 0xa8d8ff, { door: false });
    } else {
      lot(0xd8ccbc);
      const split = R();
      if (split < 0.4) {
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
          const h = 8 + Math.floor(R() * 5) * 4;
          this.building(cx + (i - 0.5) * 22, cz + (j - 0.5) * 22, 17 + R() * 3, 17 + R() * 3, h, pickArr(PASTEL, R),
            R() < 0.3 ? { sign: SIGN_WORDS[Math.floor(R() * SIGN_WORDS.length)], signFace: i ? 0 : 2 } : {});
        }
      } else if (split < 0.75) {
        this.building(cx, cz - 10, 40, 20, 12 + Math.floor(R() * 6) * 4, pickArr(PASTEL, R), { deco: R() < 0.5 });
        this.building(cx - 10, cz + 12, 18, 16, 8, pickArr(PASTEL, R), {});
        this.palm(cx + 12, cz + 12); this.palm(cx + 16, cz + 16);
      } else {
        this.building(cx, cz, 36, 36, 20 + Math.floor(R() * 6) * 4, pickArr(PASTEL, R), { deco: true, sign: SIGN_WORDS[Math.floor(R() * SIGN_WORDS.length)] + ' ' + pickArr(SIGN_SUFFIX, R), signFace: Math.floor(R() * 4) });
      }
    }
  }

  private buildStreetFurniture() {
    // street lamps along roads (both sides), neon tips
    for (let i = 0; i <= N; i++) {
      const p = roadPos(i);
      for (let s = -HALF + 16; s < HALF; s += 32) {
        if (Math.abs(((s + HALF) % CELL)) < 1) continue;
        for (const side of [-1, 1]) {
          const lx = p + side * (ROAD_HW + 1.2), lz = s;
          const pb = this.chunk(lx, lz, 'plain'); pb.box(lx, 2.5, lz, 0.18, 5, 0.18, 0x444455); pb.box(lx - side * 0.8, 5, lz, 1.8, 0.15, 0.25, 0x444455);
          this.chunk(lx, lz, 'neon').box(lx - side * 1.5, 4.85, lz, 0.6, 0.15, 0.35, 0xfff2c0);
          // same along the other axis
          const ax = s, az = p + side * (ROAD_HW + 1.2);
          const pc = this.chunk(ax, az, 'plain'); pc.box(ax, 2.5, az, 0.18, 5, 0.18, 0x444455); pc.box(ax, 5, az - side * 0.8, 0.25, 0.15, 1.8, 0x444455);
          this.chunk(ax, az, 'neon').box(ax, 4.85, az - side * 1.5, 0.35, 0.15, 0.6, 0xfff2c0);
        }
      }
    }
    // sidewalk palms along the boulevard (road index 9 near the beach and road 5)
    for (let s = -HALF + 8; s < HALF; s += 16) {
      if (Math.abs(((s + HALF) % CELL) - 0) < 12 || Math.abs(((s + HALF) % CELL) - CELL) < 12) continue;
      this.palm(roadPos(10) + 9.5, s); this.palm(roadPos(5) - 9.5, s, 9);
    }
  }

  private buildBeach() {
    const sand = new THREE.Mesh(new THREE.BoxGeometry(BEACH_X1 - LAND, 1, LAND * 2), new THREE.MeshLambertMaterial({ map: (() => { const t = this.sandTex.clone(); t.needsUpdate = true; t.repeat.set((BEACH_X1 - LAND) / 5, LAND * 2 / 5); return t; })() }));
    sand.position.set((LAND + BEACH_X1) / 2, -0.5, 0); sand.receiveShadow = true; this.scene.add(sand);
    // shore slope visual
    const slope = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(25, 4), 0.3, LAND * 2), new THREE.MeshLambertMaterial({ color: 0xe8cf88 }));
    slope.rotation.z = -Math.atan2(4, 25); slope.position.set(BEACH_X1 + 12.5, -2.15, 0); this.scene.add(slope);
    // seawall around the rest of the island
    const wall = new THREE.MeshLambertMaterial({ color: 0xc8b8a0 });
    for (const [x, z, w, d] of [[0, -LAND, LAND * 2, 1], [0, LAND, LAND * 2, 1], [-LAND, 0, 1, LAND * 2]] as number[][]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 5, d + 1), wall); m.position.set(x, -2.4, z); this.scene.add(m);
    }
    for (const z of [-LAND, LAND]) { const m = new THREE.Mesh(new THREE.BoxGeometry(BEACH_X1 - LAND, 5, 1), wall); m.position.set((LAND + BEACH_X1) / 2, -2.4, z); this.scene.add(m); }
    const R = this.rng;
    for (let z = -LAND + 10; z < LAND - 10; z += 9 + R() * 8) {
      const x = LAND + 12 + R() * 50;
      if (Math.abs(z) < 12) continue;
      const k = R();
      const p = this.chunk(x, z, 'plain');
      if (k < 0.35) this.palm(x, z, 8 + R() * 5);
      else if (k < 0.75) {
        // umbrella + towel
        p.box(x, 1.2, z, 0.1, 2.4, 0.1, 0xffffff);
        const col = pickArr([0xff4fa0, 0x30e0ff, 0xffe030, 0x9d4dff, 0xff7a30], R);
        const g = new THREE.ConeGeometry(1.8, 0.7, 8); const m = new THREE.Matrix4().makeTranslation(x, 2.5, z);
        p.geom(g, m, col);
        p.box(x + 1.2, 0.03, z, 1, 0.04, 2, pickArr([0xffffff, 0xff9ad5, 0x7fe0ff], R));
      } else if (k < 0.82) {
        // lifeguard tower
        const col = pickArr([0xff9ad5, 0x7fe0d0, 0xffe080], R);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(x + sx * 1.2, 1.5, z + sz * 1.2, 0.2, 3, 0.2, 0xffffff);
        p.box(x, 3.8, z, 3, 1.8, 3, col); p.box(x, 4.9, z, 3.6, 0.3, 3.6, 0xffffff);
        this.addBox({ x0: x - 1.5, x1: x + 1.5, z0: z - 1.5, z1: z + 1.5, y0: 2.9, y1: 4.7 });
      } else {
        p.box(x, 0.4, z, 1.6, 0.8, 1.6, pickArr(PASTEL, R)); // beach bar
      }
    }
    // marina pier
    const p = this.chunk(400, -200, 'plain');
    p.box(425, -0.2, -200, 40, 0.4, 5, 0x9a7a5a);
    this.addBox({ x0: 405, x1: 445, z0: -202.5, z1: -197.5, y0: -3, y1: 0 });
    for (let i = 0; i < 5; i++) { p.box(408 + i * 9, -1.5, -197, 0.4, 3, 0.4, 0x7a5a3a); p.box(408 + i * 9, -1.5, -203, 0.4, 3, 0.4, 0x7a5a3a); }
  }

  private buildIsland() {
    const I = ISLAND;
    const ground = new THREE.Mesh(new THREE.BoxGeometry(I.x1 - I.x0, 4, I.z1 - I.z0), new THREE.MeshLambertMaterial({ color: 0xf5dfa0 }));
    ground.position.set((I.x0 + I.x1) / 2, -2, 0); ground.receiveShadow = true; this.scene.add(ground);
    const grass = new THREE.Mesh(new THREE.BoxGeometry(I.x1 - I.x0 - 16, 0.2, I.z1 - I.z0 - 16), new THREE.MeshLambertMaterial({ map: (() => { const t = this.grassTex.clone(); t.needsUpdate = true; t.repeat.set((I.x1 - I.x0) / 5, (I.z1 - I.z0) / 5); return t; })() }));
    grass.position.set((I.x0 + I.x1) / 2, 0.02, 0); grass.receiveShadow = true; this.scene.add(grass);
    // bridge
    const bridgeLen = BRIDGE.x1 - BRIDGE.x0;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen, 1, BRIDGE.hw * 2), new THREE.MeshLambertMaterial({ color: 0x48484f }));
    deck.position.set((BRIDGE.x0 + BRIDGE.x1) / 2, -0.48, 0); deck.receiveShadow = true; this.scene.add(deck);
    const pb = this.chunk(460, 0, 'plain'); const nb = this.chunk(460, 0, 'neon');
    for (const s of [-1, 1]) {
      pb.box((BRIDGE.x0 + BRIDGE.x1) / 2, 0.6, s * (BRIDGE.hw + 0.2), bridgeLen, 1.2, 0.4, 0xffffff);
      nb.box((BRIDGE.x0 + BRIDGE.x1) / 2, 1.25, s * (BRIDGE.hw + 0.2), bridgeLen, 0.1, 0.45, 0xff2bd6);
      this.addBox({ x0: BRIDGE.x0 + 6, x1: BRIDGE.x1, z0: s > 0 ? BRIDGE.hw : -BRIDGE.hw - 0.4, z1: s > 0 ? BRIDGE.hw + 0.4 : -BRIDGE.hw, y0: -1, y1: 1.2 });
    }
    for (let x = BRIDGE.x0 + 15; x < BRIDGE.x1; x += 25) pb.box(x, -3, 0, 3, 5, 10, 0xd8d0c0);
    // mansion
    const mx = 590, mz = -10;
    this.building(mx, mz, 34, 24, 10, 0xffffff, { neon: 0xff2bd6, deco: true });
    this.building(mx + 6, mz, 18, 14, 16, 0xffd0e0, { neon: 0x00f0ff, door: false });
    const p = this.chunk(mx, mz, 'plain'); const n = this.chunk(mx, mz, 'neon');
    n.box(mx - 28, 0.12, mz + 4, 12, 0.05, 6, 0x38d6ff); // pool
    for (let i = 0; i < 6; i++) p.box(mx - 18.5, 2, mz - 11 + i * 4.4, 1, 4, 1, 0xffffff); // columns
    // helipad
    p.box(560, 0.1, 48, 16, 0.2, 16, 0x505058); n.box(560, 0.22, 48, 1.2, 0.04, 8, 0xffffff); n.box(560, 0.22, 48, 8, 0.04, 1.2, 0xffffff);
    n.box(556, 0.22, 48, 1.2, 0.04, 8, 0xffffff);
    for (let i = 0; i < 16; i++) this.palm(I.x0 + 10 + this.rng() * (I.x1 - I.x0 - 20), (this.rng() < 0.5 ? -1 : 1) * (40 + this.rng() * 28));
    this.places['Helipuerto'] = new THREE.Vector3(560, 0, 48);
  }

  private buildRamps() {
    const add = (x: number, z: number, ang: number, len: number, w: number, h: number) => {
      const r = { x, z, ang, len, w, h }; this.ramps.push(r);
      const s = Math.sin(ang), c = Math.cos(ang);
      const g = new THREE.BufferGeometry();
      const P = (u: number, v: number, y: number) => [x + u * s + v * c, y, z + u * c - v * s];
      const v = [
        ...P(0, -w / 2, 0.02), ...P(len, -w / 2, h), ...P(len, w / 2, h), ...P(0, w / 2, 0.02),
        ...P(len, -w / 2, 0), ...P(len, w / 2, 0),
      ];
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 5, 1, 5, 4, 0, 1, 4, 3, 5, 2]);
      g.computeVertexNormals();
      const b = this.chunk(x, z, 'plain'); b.geom(g, new THREE.Matrix4(), 0xff6ad5);
      const nn = this.chunk(x, z, 'neon');
      const e = P(len, 0, h);
      nn.boxM(new THREE.Matrix4().makeRotationY(ang).setPosition(e[0], e[1] + 0.05, e[2]), w, 0.1, 0.3, 0xffe600);
    };
    const sx = blockCenter(5), sz = blockCenter(8);
    add(sx - 18, sz - 14, 0, 10, 6, 2.5);
    add(sx + 14, sz - 18, Math.PI / 2 * 0 + Math.PI, 10, 6, 3.5);
    add(sx - 18, sz + 6, Math.PI / 2, 14, 7, 4.5);
    add(sx + 4, sz + 18, -Math.PI / 2, 12, 6, 3);
    add(sx + 8, sz - 2, Math.PI / 4, 8, 5, 2);
    // street ramps
    add(roadPos(5) - 2, roadPos(2) + 12, 0, 12, 6, 3);
    add(roadPos(2) + 12, roadPos(5) + 1.6, Math.PI / 2, 12, 6, 2.6);
    add(roadPos(8) - 1.6, roadPos(6) + 14, 0, 12, 6, 3.2);
    add(roadPos(7) + 14, roadPos(9) - 1.6, Math.PI / 2, 10, 6, 2.4);
    add(roadPos(10) - 1.6, -150, Math.PI, 12, 6, 3);
    // big beach jump into the sea
    add(BEACH_X1 - 22, 120, Math.PI / 2, 18, 8, 6);
    add(BEACH_X1 - 22, -100, Math.PI / 2, 14, 8, 4.5);
    // bridge kicker
    add(BRIDGE.x0 + 10, 0, Math.PI / 2, 10, 5, 2.2);
  }

  private placeFlamingos() {
    const R = mulberry32(42);
    const tops = this.boxes.filter((b) => b.y1 > 6 && b.y1 < 40 && b.x1 - b.x0 > 8);
    for (let i = 0; i < 30; i++) {
      const k = i % 3;
      if (k === 0 && tops.length) {
        const b = tops[Math.floor(R() * tops.length)];
        this.flamingos.push(new THREE.Vector3((b.x0 + b.x1) / 2, b.y1 + 0.2, (b.z0 + b.z1) / 2));
      } else if (k === 1) {
        this.flamingos.push(new THREE.Vector3(LAND + 10 + R() * 60, 0.2, -LAND + 20 + R() * (LAND * 2 - 40)));
      } else {
        const bx = Math.floor(R() * N), bz = Math.floor(R() * N);
        const cx = blockCenter(bx), cz = blockCenter(bz);
        this.flamingos.push(new THREE.Vector3(cx + (R() < 0.5 ? -1 : 1) * 23.5, 0.2, cz + (R() - 0.5) * 40));
      }
    }
    this.flamingos.push(new THREE.Vector3(600, 0.2, 60), new THREE.Vector3(560, 0.4, 48));
  }

  // ---------- map ----------
  static MAP = { x0: -380, z0: -480, size: 1060 };
  toMap(x: number, z: number, px: number) { const M = World.MAP; return [((x - M.x0) / M.size) * px, ((z - M.z0) / M.size) * px]; }
  fromMap(u: number, v: number, px: number) { const M = World.MAP; return [M.x0 + (u / px) * M.size, M.z0 + (v / px) * M.size]; }
  private drawMap() {
    const S = 1024; const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d')!;
    const s = S / World.MAP.size; const T = (x: number, z: number) => this.toMap(x, z, S);
    c.fillStyle = '#1c7fa6'; c.fillRect(0, 0, S, S);
    const rect = (x0: number, z0: number, x1: number, z1: number, col: string) => { const [a, b] = T(x0, z0); c.fillStyle = col; c.fillRect(a, b, (x1 - x0) * s, (z1 - z0) * s); };
    rect(LAND, -LAND, BEACH_X1, LAND, '#f3dc9a');
    rect(-LAND, -LAND, LAND, LAND, '#d9cbb8');
    rect(ISLAND.x0, ISLAND.z0, ISLAND.x1, ISLAND.z1, '#f3dc9a'); rect(ISLAND.x0 + 8, ISLAND.z0 + 8, ISLAND.x1 - 8, ISLAND.z1 - 8, '#5cc070');
    const zc: Record<Zone, string> = { deco: '#ff9ad5', downtown: '#8ea8ff', resid: '#8ad07a', mid: '#e8c8d8', park: '#5cc070', stunt: '#ffd34a', police: '#5a8aff', hospital: '#ffffff', gang: '#ff6a5a', parking: '#888', mall: '#c8a8ff' };
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) {
      const x = blockCenter(bx), z = blockCenter(bz); rect(x - 24, z - 24, x + 24, z + 24, zc[this.zones[bx][bz]]);
    }
    c.fillStyle = 'rgba(40,20,60,0.35)';
    for (const b of this.boxes) if (b.y1 > 3) { const [a, d] = T(b.x0, b.z0); c.fillRect(a, d, (b.x1 - b.x0) * s, (b.z1 - b.z0) * s); }
    for (let i = 0; i <= N; i++) { rect(roadPos(i) - ROAD_HW, -HALF - ROAD_HW, roadPos(i) + ROAD_HW, HALF + ROAD_HW, '#3b3b48'); rect(-HALF - ROAD_HW, roadPos(i) - ROAD_HW, HALF + ROAD_HW, roadPos(i) + ROAD_HW, '#3b3b48'); }
    rect(BRIDGE.x0, -BRIDGE.hw, BRIDGE.x1, BRIDGE.hw, '#3b3b48');
    c.fillStyle = '#ffffff'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center';
    const lbl = (t: string, x: number, z: number) => { const [a, b] = T(x, z); c.strokeStyle = '#000'; c.lineWidth = 4; c.strokeText(t, a, b); c.fillText(t, a, b); };
    lbl('PLAYA NEÓN', 372, -260); lbl('CENTRO', 0, -40); lbl('ISLA', 585, -90); lbl('BARRIO MANGO', roadPos(1) + 32, blockCenter(4) + 30);
    lbl('SALTOS', blockCenter(5), blockCenter(8)); lbl('POLICÍA', blockCenter(7), blockCenter(1)); lbl('HOSPITAL', blockCenter(2), blockCenter(7));
    lbl('NEON BAY', 0, -420);
    this.mapCanvas = cv;
  }
}

const EMPTY: Box[] = [];
const SEEN = new Set<Box>();
const TMP = new THREE.Vector3();
function pickArr<T>(a: T[], R: () => number) { return a[Math.floor(R() * a.length)]; }
function rayBox(o: THREE.Vector3, d: THREE.Vector3, b: Box) {
  let tmin = 0, tmax = Infinity;
  const mins = [b.x0, b.y0, b.z0], maxs = [b.x1, b.y1, b.z1], os = [o.x, o.y, o.z], ds = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-8) { if (os[i] < mins[i] || os[i] > maxs[i]) return -1; continue; }
    let t1 = (mins[i] - os[i]) / ds[i], t2 = (maxs[i] - os[i]) / ds[i];
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmin;
}
