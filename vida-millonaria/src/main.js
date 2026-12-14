import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { COUNTRIES, byCode, LANDMARK, COAST, MOUNTAIN, REGION_STYLE, VEHICLES, OUTFITS, ACCESSORIES, HAIR, SKIN, propertiesFor, ARTISTS } from './data.js';
import { makeHuman, animateHuman, dressHuman, makeVehicle, makeTrafficCar, LANDMARKS, makeShop, makeHouse, makePenthouse, makeStadium, makeJet, makeLabel } from './models.js';
import { QUALITIES, getQuality, setQuality, makeSky, makeIbl, makeSea, makePost } from './graphics.js';
import { audioCtx, startMusic, stopMusic, engineSound, cash, whoosh } from './audio.js';

const $ = (s) => document.querySelector(s);
const fmt = (n) => '$' + Math.round(n).toLocaleString('es-ES');
const LANDMARK_NAME = {
  burj: 'Burj Khalifa (828 m)', eiffel: 'Torre Eiffel (330 m)', pyramids: 'Pirámides de Guiza', colosseum: 'Coliseo romano',
  bigben: 'Big Ben', tokyotower: 'Torre de Tokio', cristo: 'Cristo Redentor', opera: 'Ópera de Sídney', tajmahal: 'Taj Mahal',
  liberty: 'Estatua de la Libertad', pearl: 'Torre Perla Oriental', twins: 'Torres Petronas', clock: 'Torre del Reloj de La Meca',
};

// ------------------------------------------------------------------ estado / guardado
const SAVE_KEY = 'vida-millonaria-v1';
let S = null;
function newState(female, skin) {
  return {
    money: 1_000_000_000, country: 'AE', female, skin, hair: HAIR[female ? 3 : 0],
    vehicles: [], props: [], clothes: ['basic'], acc: [], outfit: 'basic', wear: {}, home: null, stats: { trips: 0, concerts: 0, tours: 0 },
  };
}
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* lleno */ } }
function load() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { return null; } }
function spend(n) {
  if (S.money < n) { toast('No te alcanza… (¡y eso que eres millonario!)'); return false; }
  S.money -= n; cash(); hud(); save(); return true;
}

// ------------------------------------------------------------------ render
const canvas = $('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const QK = getQuality(), Q = QUALITIES[QK];
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.pr));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 9000);
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = roomEnv;
scene.environmentIntensity = 0.6;

const sun = new THREE.DirectionalLight(0xfff1da, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 1600 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8a7a60, 0.9); scene.add(hemi);

const skyObj = makeSky(scene);
const ibl = makeIbl(renderer, scene, skyObj, roomEnv);
const sunDir = new THREE.Vector3(0, 1, 0);
let post = makePost(renderer, scene, camera, QK);
scene.fog = new THREE.Fog(0xcfe3f2, 400, 4200);

// Material de edificios con ventanas generadas por shader (se iluminan de noche).
const nightU = { value: 0 };
function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.05 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBW; varying vec3 vBN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 bwp = modelMatrix * instanceMatrix * vec4(transformed,1.0); vBW = bwp.xyz;
        vBN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBW; varying vec3 vBN; uniform float uNight;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float side = step(abs(vBN.y), 0.5);
        float uu = abs(vBN.x) > 0.5 ? vBW.z : vBW.x;
        float fx = fract(uu / 3.2); float fy = fract(vBW.y / 3.6);
        float aa = clamp(1.6 - max(fwidth(uu), fwidth(vBW.y)) * 1.2, 0.0, 1.0);
        float win = side * step(3.0, vBW.y) * mix(0.42, step(0.16, fx) * step(fx, 0.84) * step(0.28, fy) * step(fy, 0.9), aa);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07,0.1,0.14), win*0.9);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, win);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, win);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rnd = fract(sin(dot(floor(vec3(uu/3.2, vBW.y/3.6, vBN.x*3.0+vBN.z*7.0)), vec3(12.9898,78.233,37.719)))*43758.5453);
        totalEmissiveRadiance += win * mix(0.07, step(0.55, rnd), aa) * uNight * mix(vec3(1.0,0.8,0.5), vec3(0.75,0.85,1.0), step(0.85,rnd)) * 1.25;`);
  };
  return m;
}
const bMat = buildingMaterial();

// ------------------------------------------------------------------ ciudad
const T = 86; // tamaño de manzana + calle (m)
let W = null; // mundo actual

function rng(seed) {
  let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function groundTexture(style) {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const x = c.getContext('2d'); const k = 1024 / T;
  x.fillStyle = '#2d2f33'; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 26000; i++) { const v = Math.random(); x.fillStyle = v < 0.5 ? `rgba(255,255,255,${v * 0.06})` : `rgba(0,0,0,${(v - 0.5) * 0.12})`; x.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2); }
  for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(0,0,0,0.06)'; x.beginPath(); x.ellipse(Math.random() * 1024, Math.random() * 1024, 10 + Math.random() * 40, 6 + Math.random() * 20, Math.random() * 3, 0, 7); x.fill(); }
  x.fillStyle = '#bdb9b0'; x.fillRect(8 * k, 8 * k, 70 * k, 70 * k);
  x.fillStyle = '#8f8c86'; x.fillRect(8 * k, 8 * k, 70 * k, 0.3 * k); x.fillRect(8 * k, 77.7 * k, 70 * k, 0.3 * k); x.fillRect(8 * k, 8 * k, 0.3 * k, 70 * k); x.fillRect(77.7 * k, 8 * k, 0.3 * k, 70 * k);
  x.fillStyle = style === 'europe' ? '#cdbfa8' : '#d3cbbd'; x.fillRect(11 * k, 11 * k, 64 * k, 64 * k);
  x.strokeStyle = 'rgba(60,50,40,0.13)'; x.lineWidth = 1.5;
  for (let i = 11; i <= 75; i += 1.5) { x.beginPath(); x.moveTo(i * k, 11 * k); x.lineTo(i * k, 75 * k); x.moveTo(11 * k, i * k); x.lineTo(75 * k, i * k); x.stroke(); }
  for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`; x.fillRect(11 * k + Math.random() * 64 * k, 11 * k + Math.random() * 64 * k, 3, 3); }
  x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 1;
  for (let i = 8; i <= 78; i += 2) { x.beginPath(); x.moveTo(i * k, 8 * k); x.lineTo(i * k, 11 * k); x.moveTo(i * k, 75 * k); x.lineTo(i * k, 78 * k); x.moveTo(8 * k, i * k); x.lineTo(11 * k, i * k); x.moveTo(75 * k, i * k); x.lineTo(78 * k, i * k); x.stroke(); }
  x.fillStyle = '#e8e2c0';
  for (let i = 12; i < 74; i += 6) { x.fillRect(i * k, -1, 3 * k, 0.3 * k + 1); x.fillRect(-1, i * k, 0.3 * k + 1, 3 * k); x.fillRect(i * k, 1024 - 0.3 * k, 3 * k, 2); x.fillRect(1024 - 0.3 * k, i * k, 2, 3 * k); }
  x.fillStyle = '#f4f4f4';
  for (const o of [[1, 8], [79, 8]]) for (let i = 0; i < 6; i++) {
    x.fillRect((8 + i * 1.2) * k, (o[0] + 0.5) * k, 0.6 * k, 5 * k); x.fillRect((72 + i * 1.2) * k, (o[0] + 0.5) * k, 0.6 * k, 5 * k);
    x.fillRect((o[0] + 0.5) * k, (8 + i * 1.2) * k, 5 * k, 0.6 * k); x.fillRect((o[0] + 0.5) * k, (72 + i * 1.2) * k, 5 * k, 0.6 * k);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material) for (const m of [].concat(o.material)) { if (m === bMat || m.userData.shared) continue; if (m.map) m.map.dispose(); m.dispose && m.dispose(); }
  });
}

function addCollider(x, z, hw, hd) { W.cols.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd }); }
function collide(p, r) {
  let hit = false;
  for (const c of W.cols) {
    if (p.x + r < c.x0 || p.x - r > c.x1 || p.z + r < c.z0 || p.z - r > c.z1) continue;
    const dl = p.x + r - c.x0, dr = c.x1 - (p.x - r), dt = p.z + r - c.z0, db = c.z1 - (p.z - r);
    const m = Math.min(dl, dr, dt, db);
    if (m === dl) p.x -= dl; else if (m === dr) p.x += dr; else if (m === dt) p.z -= dt; else p.z += db;
    hit = true;
  }
  const B = W.bound;
  if (p.x < -B) { p.x = -B; hit = true; } if (p.x > B) { p.x = B; hit = true; }
  if (p.z < -B) { p.z = -B; hit = true; } if (p.z > B) { p.z = B; hit = true; }
  return hit;
}

function instanced(geo, mat, mats, colors, shadow = true) {
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  if (colors) colors.forEach((c, i) => im.setColorAt(i, c));
  im.castShadow = shadow; im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true;
  W.group.add(im);
  return im;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const mtx = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz));

function buildCity(code) {
  if (W) { scene.remove(W.group); disposeTree(W.group); for (const n of W.npcs) { n.mesh.removeFromParent(); disposeTree(n.mesh); } }
  const C = byCode(code);
  const style = REGION_STYLE[C.region];
  const R = rng(code);
  const N = C.tall > 1.5 ? 16 : 14;
  const half = (N * T) / 2;
  W = { C, style, N, half, bound: half + 520, group: new THREE.Group(), cols: [], markers: [], npcs: [], traffic: [], lots: [], houses: {}, landmark: null };
  scene.add(W.group);
  const coast = COAST.has(code);

  // cielo y luz según región

  // suelo
  const gt = groundTexture(C.region); gt.repeat.set(N, N);
  const city = new THREE.Mesh(new THREE.PlaneGeometry(N * T, N * T), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.92 }));
  city.rotation.x = -Math.PI / 2; city.position.set(0.0, 0.02, 0.0); city.receiveShadow = true;
  // alinear: el centro de las calles cae en -half + k*T
  gt.offset.set(0, 0); W.group.add(city);
  const land = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), new THREE.MeshStandardMaterial({ color: style.ground, roughness: 1 }));
  land.rotation.x = -Math.PI / 2; land.receiveShadow = true; W.group.add(land);
  if (coast) {
    const sea = makeSea(QK, 14000, 6000, sunDir); sea.position.set(0, 0.06, -half - 130 - 3000); W.group.add(sea); W.sea = sea;
    const beach = new THREE.Mesh(new THREE.PlaneGeometry(14000, 110), new THREE.MeshStandardMaterial({ color: 0xe8d6a8, roughness: 1 }));
    beach.rotation.x = -Math.PI / 2; beach.position.set(0, 0.04, -half - 75); beach.receiveShadow = true; W.group.add(beach);
  }
  // montañas
  const mtnMat = new THREE.MeshStandardMaterial({ color: MOUNTAIN.has(code) ? 0x6b6f73 : style.ground, roughness: 1, flatShading: true });
  const snow = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true });
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + R() * 0.2;
    if (coast && Math.sin(a) < -0.2) continue;
    const big = MOUNTAIN.has(code);
    const h = big ? 500 + R() * 900 : 60 + R() * 180, r = h * (big ? 1.4 : 3);
    const d = 2700 + R() * 900;
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mtnMat); m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d); W.group.add(m);
    if (big) { const s = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, h * 0.3, 7), snow); s.position.set(m.position.x, h - h * 0.15 - 2, m.position.z); W.group.add(s); }
  }

  // reservas: monumento, estadio, plaza central, casas
  const lmKey = LANDMARK[code];
  let lm = null, lmPos = null, lmClear = 0;
  if (lmKey) {
    lm = LANDMARKS[lmKey]();
    const r = lm.footprint || lm.ring || 60;
    const outside = r > 100;
    lmPos = outside ? new THREE.Vector3(half + 330, 0, 0) : new THREE.Vector3(-half + Math.round(N * 0.72) * T, 0, -half + Math.round(N * 0.28) * T);
    lmClear = outside ? 0 : Math.max(95, r + 55);
    lm.group.position.copy(lmPos); W.group.add(lm.group); W.lmGroup = lm.group; W.lmNight = lm.nightMat || null;
    W.landmark = { key: lmKey, name: LANDMARK_NAME[lmKey], pos: lmPos, height: lm.height, r };
    if (lm.footprint) addCollider(lmPos.x, lmPos.z, lm.footprint, lm.footprint);
    if (lm.legs) for (const [x, z] of lm.legs) addCollider(lmPos.x + x, lmPos.z + z, 7, 7);
    if (lm.extra) for (const [x, z, hw, hd] of lm.extra) addCollider(lmPos.x + x, lmPos.z + z, hw, hd);
  }
  const stadiumPos = new THREE.Vector3(-half + Math.round(N * 0.28) * T, 0, -half + Math.round(N * 0.72) * T);
  const c0 = N / 2 - 1, c1 = N / 2; // manzanas centrales
  const blockX = (i) => -half + i * T + 8;
  const houseLots = [];
  const centerBlock = (i, j) => (i === c0 || i === c1) && (j === c0 || j === c1);

  const bm = [], bc = [], roofM = [];
  const treeM = [], palmLeaf = [], lampM = [];
  const palms = C.region === 'middleeast' || C.region === 'latam' || C.region === 'oceania' || coast;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const bx = blockX(i), bz = blockX(j);
    // farolas y árboles en la acera
    for (let s = 0; s < 4; s++) {
      const t = 12 + s * 18;
      lampM.push(mtx(bx + t, 0, bz + 1, 1, 1, 1), mtx(bx + t, 0, bz + 69, 1, 1, 1));
      const tx = bx + t + 9;
      if (tx < bx + 66) {
        for (const tz of [bz + 1.6, bz + 68.4]) {
          if (palms) { treeM.push(mtx(tx, 0, tz, 1, 1, 1)); for (let k = 0; k < 7; k++) palmLeaf.push(mtx(tx, 7.4, tz, 1, 1, 1, (k / 7) * Math.PI * 2)); }
          else treeM.push(mtx(tx, 0, tz, 1, 1, 1));
        }
      }
    }
    if (centerBlock(i, j)) continue;
    if (i === N - 2 && j === N - 2) { for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) houseLots.push(new THREE.Vector3(bx + 19 + a * 32, 0, bz + 19 + b * 32)); continue; }
    const cx = bx + 35, cz = bz + 35;
    if (lmPos && lmClear && Math.hypot(cx - lmPos.x, cz - lmPos.z) < lmClear + 20) continue;
    if (Math.hypot(cx - stadiumPos.x, cz - stadiumPos.z) < 100) continue;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const lx = bx + 3 + 16 + a * 32, lz = bz + 3 + 16 + b * 32;
      if (R() < 0.06) { treeM.push(mtx(lx, 0, lz, 1.4, 1.4, 1.4)); continue; }
      const distC = Math.hypot(lx, lz) / half;
      let h = style.h[0] + R() * (style.h[1] - style.h[0]);
      h *= C.tall * (1.25 - distC * 0.6);
      if (R() < style.tall * C.tall * (1 - distC * 0.7)) h = (90 + R() * 160 * C.tall) * Math.min(1, C.tall);
      if (lmKey === 'burj' && Math.hypot(lx - lmPos.x, lz - lmPos.z) < 330) h = Math.min(h, 25 + R() * 55);
      h = Math.max(6, h);
      const w = 20 + R() * 9, d = 20 + R() * 9;
      bm.push(mtx(lx, 0, lz, w, h, d));
      const col = new THREE.Color(style.wall[Math.floor(R() * style.wall.length)]).offsetHSL(0, 0, (R() - 0.5) * 0.08);
      bc.push(col);
      if (h > 60 && R() < 0.7) { // retranqueo en lo alto
        const h2 = h * (0.12 + R() * 0.25);
        bm.push(mtx(lx, h, lz, w * 0.68, h2, d * 0.68)); bc.push(col.clone().offsetHSL(0, 0, -0.05));
        roofM.push(mtx(lx, h + h2, lz, 2, 6 + R() * 18, 2));
      } else roofM.push(mtx(lx + w * 0.2, h, lz - d * 0.2, 4, 2.5, 4));
      addCollider(lx, lz, w / 2, d / 2);
    }
  }
  const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
  instanced(bg, bMat, bm, bc);
  instanced(bg, new THREE.MeshStandardMaterial({ color: 0x8c8f93, metalness: 0.6, roughness: 0.4 }), roofM, null);
  if (palms) {
    const trunk = new THREE.CylinderGeometry(0.17, 0.28, 7.5, 6); trunk.translate(0, 3.75, 0);
    instanced(trunk, new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 1 }), treeM, null);
    const leaf = new THREE.BoxGeometry(0.55, 0.05, 3.4); leaf.translate(0, 0, 1.6); leaf.rotateX(0.35);
    const lm2 = palmLeaf.map((m) => m.multiply(new THREE.Matrix4().makeRotationX(0.15)));
    instanced(leaf, new THREE.MeshStandardMaterial({ color: 0x2f7a2c, roughness: 0.8 }), lm2, null);
  } else {
    const trunk = new THREE.CylinderGeometry(0.2, 0.3, 3, 6); trunk.translate(0, 1.5, 0);
    instanced(trunk, new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 }), treeM, null);
    const crown = new THREE.IcosahedronGeometry(2.2, 1); crown.translate(0, 4.4, 0);
    instanced(crown, new THREE.MeshStandardMaterial({ color: 0x3f7d35, roughness: 0.9, flatShading: true }), treeM, null);
  }
  const pole = new THREE.CylinderGeometry(0.08, 0.12, 7, 6); pole.translate(0, 3.5, 0);
  instanced(pole, new THREE.MeshStandardMaterial({ color: 0x2b2d30, metalness: 0.8, roughness: 0.4 }), lampM, null, false);
  const head = new THREE.BoxGeometry(0.5, 0.18, 1.3); head.translate(0, 7, 0);
  W.lampHeads = instanced(head, new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xffd89a, emissiveIntensity: 0 }), lampM, null, false);

  // ---- manzanas centrales: centro comercial, concesionario, inmobiliaria, tours, conciertos, aeropuerto
  const place = (name, color, x, z, w, d, h, rotY, label, icon, action) => {
    const s = makeShop(name, color, w, d, h); s.position.set(x, 0, z); s.rotation.y = rotY; W.group.add(s);
    const rot = Math.round(rotY / (Math.PI / 2)) % 2 !== 0;
    addCollider(x, z, (rot ? d : w) / 2, (rot ? w : d) / 2);
    const fx = x + Math.sin(rotY) * (d / 2 + 4), fz = z + Math.cos(rotY) * (d / 2 + 4);
    addMarker(fx, fz, label, icon, action);
  };
  const A = blockX(c0), B = blockX(c1);
  place('GALERÍA DE LUJO', 0xf0e9dc, A + 35, A + 32, 60, 52, 22, Math.PI / 2, 'Centro comercial de lujo', '🛍️', openMall);
  place('AUTOS EXÓTICOS', 0x1c1c1f, B + 19, A + 19, 30, 26, 12, -Math.PI / 2, 'Concesionario: superdeportivos, motos y F1', '🏎️', openDealer);
  place('INMOBILIARIA PRIME', 0x26384a, B + 51, A + 19, 26, 24, 16, Math.PI, 'Inmobiliaria: comprar casas', '🏠', openRealEstate);
  place('TOURS EXCLUSIVOS', 0x0d4d4a, B + 19, A + 51, 30, 26, 10, -Math.PI / 2, 'Tours exclusivos', '🚁', openTours);
  place('TAQUILLA VIP', 0x4a1240, B + 51, A + 51, 26, 24, 10, 0, 'Conciertos y entradas VIP', '🎤', openConcerts);
  // plaza (manzana c0,c1) con fuente
  const fountain = new THREE.Mesh(new THREE.CylinderGeometry(8, 8.5, 1, 32), new THREE.MeshStandardMaterial({ color: 0xe6e1d6 }));
  fountain.position.set(A + 35, 0.5, B + 35); W.group.add(fountain); addCollider(A + 35, B + 35, 7, 7);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 1.05, 32), new THREE.MeshStandardMaterial({ color: 0x3fb7e6, roughness: 0.05, emissive: 0x0a3e55, emissiveIntensity: 0.4 }));
  water.position.copy(fountain.position); W.group.add(water);
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.2, 9, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  jet.position.set(A + 35, 5, B + 35); W.group.add(jet);
  const flagTex = makeLabel(C.flag + ' ' + C.city.toUpperCase(), '#0b0b0b', '#ffffff', 1024, 128);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(28, 3.5), new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide }));
  banner.position.set(A + 35, 12, B + 6); W.group.add(banner);
  // aeropuerto privado (manzana c1,c1)
  const pad = new THREE.Mesh(new THREE.BoxGeometry(62, 0.2, 62), new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 }));
  pad.position.set(B + 35, 0.1, B + 35); pad.receiveShadow = true; W.group.add(pad);
  const jetM = makeJet(); jetM.position.set(B + 35, 0, B + 30); jetM.rotation.y = 0.6; W.group.add(jetM);
  addCollider(B + 35, B + 30, 9, 9);
  addMarker(B + 12, B + 12, 'Jet privado: viajar a otro país', '✈️', openTravel);

  // estadio
  const st = makeStadium(); st.group.position.copy(stadiumPos); W.group.add(st.group);
  W.stadium = { ...st, pos: stadiumPos };
  addCollider(stadiumPos.x, stadiumPos.z - 45, 15, 7);
  // casas en venta
  const props = propertiesFor(C).filter((p) => !p.burj);
  props.forEach((p, k) => {
    const pos = houseLots[k]; if (!pos) return;
    W.lots[k] = pos;
    if (S.props.includes(p.id)) spawnHouse(p, k);
    else {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 2), new THREE.MeshBasicMaterial({ map: makeLabel('SE VENDE ' + fmt(p.price), '#b00000', '#fff'), side: THREE.DoubleSide }));
      sign.position.set(pos.x, 2, pos.z + 10); W.group.add(sign); W.houses[k] = { sign };
    }
  });
  // Burj Khalifa: entrada
  if (lmKey === 'burj') addMarker(lmPos.x, lmPos.z + 48, 'Burj Khalifa', '🏙️', enterBurj);
  else if (lmKey) addMarker(lmPos.x + (lm.footprint ? 0 : 0), lmPos.z + (lm.footprint || lm.ring || 70) + 14, LANDMARK_NAME[lmKey], '📸', () => openTours(true));

  // NPCs y tráfico
  spawnNpcs(); spawnTraffic(R);
  W.group.updateMatrixWorld(true);
}

function spawnHouse(p, k) {
  const pos = W.lots[k]; if (!pos) return;
  if (W.houses[k] && W.houses[k].sign) { W.houses[k].sign.removeFromParent(); }
  const h = makeHouse(k, rng(p.id)); h.position.copy(pos); W.group.add(h);
  addCollider(pos.x - 2, pos.z - 3, 9 * (k === 3 ? 1.5 : k === 2 ? 1.25 : 1), 6 * (k === 3 ? 1.5 : k === 2 ? 1.25 : 1) + 1);
  W.houses[k] = { mesh: h };
  addMarker(pos.x + 6, pos.z + 13, 'Tu casa: ' + p.name, '🔑', () => openHouse(p));
}

// ------------------------------------------------------------------ marcadores
const ringGeo = new THREE.RingGeometry(1.4, 1.8, 32); ringGeo.userData.shared = true;
function iconSprite(icon) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(10,10,14,0.75)'; x.beginPath(); x.arc(64, 64, 58, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#f5d76e'; x.lineWidth = 6; x.stroke();
  x.font = '64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(icon, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true }));
  s.scale.set(2.2, 2.2, 1);
  return s;
}
function addMarker(x, z, label, icon, action, parent = W.group, y = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf5d76e, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; g.add(ring);
  const sp = iconSprite(icon); sp.position.y = 3; g.add(sp);
  parent.add(g);
  const m = { pos: new THREE.Vector3(x, y, z), label, icon, action, obj: g, sprite: sp, world: parent === W.group };
  W.markers.push(m);
  return m;
}

// ------------------------------------------------------------------ jugador
const player = { pos: new THREE.Vector3(), yaw: 0, vel: 0, mesh: null, mode: 'walk', car: null, run: false };
let camYaw = 0, camPitch = 0.32, camDist = 6.5;
const ownedCars = []; // vehículos sacados del garaje en la ciudad actual

function rebuildPlayer() {
  if (player.mesh) player.mesh.removeFromParent();
  player.mesh = makeHuman({ skin: S.skin, shirt: 0x3d6fb3, pants: 0x222, hair: S.hair, female: S.female });
  scene.add(player.mesh);
  applyOutfit();
}
function applyOutfit() {
  const o = OUTFITS.find((x) => x.id === S.outfit) || OUTFITS[0];
  dressHuman(player.mesh, o, S.wear);
}

// ------------------------------------------------------------------ NPCs
function randomPerson(R = Math.random) {
  const female = R() < 0.5;
  const shirt = new THREE.Color().setHSL(R(), 0.25 + R() * 0.5, 0.25 + R() * 0.5).getHex();
  const pants = new THREE.Color().setHSL(R(), 0.2, 0.12 + R() * 0.25).getHex();
  return makeHuman({ skin: SKIN[Math.floor(R() * SKIN.length)], shirt, pants, hair: HAIR[Math.floor(R() * HAIR.length)], female, shoes: R() < 0.5 ? 0xeeeeee : 0x222222, scale: 0.92 + R() * 0.14 });
}
const corner = (n, k) => {
  const x0 = -W.half + n.bi * T + 9.5, x1 = x0 + 67, z0 = -W.half + n.bj * T + 9.5, z1 = z0 + 67;
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]][k & 3];
};
function placeNpcNear(n, cx, cz) {
  n.bi = THREE.MathUtils.clamp(Math.floor((cx + W.half) / T) + Math.floor(Math.random() * 5) - 2, 0, W.N - 1);
  n.bj = THREE.MathUtils.clamp(Math.floor((cz + W.half) / T) + Math.floor(Math.random() * 5) - 2, 0, W.N - 1);
  n.k = Math.floor(Math.random() * 4); n.dir = Math.random() < 0.5 ? 1 : -1;
  const a = corner(n, n.k), b = corner(n, n.k + n.dir), t = Math.random();
  n.mesh.position.set(a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t);
  n.k = (n.k + n.dir) & 3;
}
function spawnNpcs() {
  W.npcs = [];
  const count = Q.npcs;
  for (let i = 0; i < count; i++) {
    const mesh = randomPerson(); scene.add(mesh);
    const n = { mesh, speed: 1.1 + Math.random() * 0.6, talk: 0, mode: 'walk' };
    placeNpcNear(n, 0, 0);
    W.npcs.push(n);
  }
}
const LINES = ['¡Mira, es un millonario!', '¿Me das un autógrafo?', '¡Qué cochazo!', 'Ese reloj vale más que mi casa…', '¡Wow! ¿Eres famoso?', '¿Me haces una foto contigo?', '¡Qué estilo!', 'Seguro que vive en el Burj Khalifa…', '¡Hola, guapo/a!', '¿Me invitas a cenar?'];
let talkCooldown = 0;
function updateNpcs(dt) {
  const p = player.mode === 'drive' ? player.car.position : player.pos;
  const carSpeed = player.mode === 'drive' ? Math.abs(player.car.userData.speed) : 0;
  for (const n of W.npcs) {
    const m = n.mesh;
    if (n.mode === 'dance') { animateHuman(m, dt, 0, 'dance'); continue; }
    const dx = m.position.x - p.x, dz = m.position.z - p.z, d = Math.hypot(dx, dz);
    if (d > 230) { placeNpcNear(n, p.x, p.z); continue; }
    m.visible = d < Q.npcDist;
    m.userData.face.visible = d < 18;
    // esquivar coche del jugador
    if (carSpeed > 2 && d < 5) { m.position.x += (dx / d) * dt * 8; m.position.z += (dz / d) * dt * 8; animateHuman(m, dt, 6); continue; }
    // quedarse mirando al jugador si está cerca y va de lujo
    const fancy = S.wear.chain || S.wear.crown || S.wear.watch || player.mode === 'drive';
    if (fancy && d < 6 && player.mode !== 'concert' && p.y < 5) {
      m.rotation.y = Math.atan2(-dx, -dz); animateHuman(m, dt, 0);
      if (talkCooldown <= 0 && d < 4) { bubble(LINES[Math.floor(Math.random() * LINES.length)]); talkCooldown = 7; }
      continue;
    }
    const tgt = corner(n, n.k);
    const tx = tgt[0] - m.position.x, tz = tgt[1] - m.position.z, td = Math.hypot(tx, tz);
    if (td < 0.6) {
      // a veces cruza la calle a la manzana vecina
      if (Math.random() < 0.3) {
        const k = n.k; const di = (k === 1 || k === 2) ? 1 : -1, dj = (k >= 2) ? 1 : -1;
        if (Math.random() < 0.5) { const ni = n.bi + di; if (ni >= 0 && ni < W.N) { n.bi = ni; n.k = k ^ 1; } }
        else { const nj = n.bj + dj; if (nj >= 0 && nj < W.N) { n.bj = nj; n.k = 3 - k; } }
      }
      n.k = (n.k + n.dir) & 3;
    } else {
      const sp = n.speed * dt;
      m.position.x += (tx / td) * sp; m.position.z += (tz / td) * sp;
      m.rotation.y = Math.atan2(tx, tz);
    }
    if (d < 120) animateHuman(m, dt, n.speed);
  }
}

// ------------------------------------------------------------------ tráfico
const TRAFFIC_COLORS = [0xffffff, 0x111111, 0x9aa0a6, 0x1f3f7a, 0x7a1111, 0xe0e0e0, 0x2b4a2b, 0xd8c05a];
function spawnTraffic(R) {
  W.traffic = [];
  const n = Q.traffic;
  for (let i = 0; i < n; i++) {
    const mesh = makeTrafficCar(TRAFFIC_COLORS[Math.floor(R() * TRAFFIC_COLORS.length)]);
    W.group.add(mesh);
    const axis = R() < 0.5 ? 'x' : 'z', line = Math.floor(R() * (W.N + 1)), dir = R() < 0.5 ? 1 : -1;
    const t = { mesh, axis, line: -W.half + line * T, dir, s: (R() * 2 - 1) * W.half, v: 10 + R() * 5 };
    W.traffic.push(t);
  }
}
function updateTraffic(dt) {
  const p = player.mode === 'drive' ? player.car.position : player.pos;
  for (const t of W.traffic) {
    const lane = t.line - t.dir * 2.6;
    let x = t.axis === 'z' ? lane : t.s, z = t.axis === 'z' ? t.s : lane;
    // frenar si el jugador está delante
    const ahead = t.axis === 'z' ? (p.z - z) * t.dir : (p.x - x) * t.dir;
    const lat = t.axis === 'z' ? Math.abs(p.x - x) : Math.abs(p.z - z);
    const stop = ahead > 0 && ahead < 10 && lat < 2.4;
    if (!stop) t.s += t.v * t.dir * dt;
    if (t.s > W.half) t.s = -W.half; if (t.s < -W.half) t.s = W.half;
    x = t.axis === 'z' ? lane : t.s; z = t.axis === 'z' ? t.s : lane;
    t.mesh.position.set(x, 0, z);
    t.mesh.rotation.y = t.axis === 'z' ? (t.dir > 0 ? 0 : Math.PI) : (t.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    if (!stop) for (const w of t.mesh.userData.wheels) w.rotation.x += t.v * dt / 0.34;
  }
}

// ------------------------------------------------------------------ entrada
const keys = {};
const joy = { x: 0, y: 0, active: false };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (e.code === 'KeyE' || e.code === 'Enter') interact();
  if (e.code === 'KeyF') toggleCar();
  if (e.code === 'Escape') closeMenu();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
let drag = null;
canvas.addEventListener('pointerdown', (e) => { audioCtx(); drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  camYaw -= (e.clientX - drag.x) * 0.006; camPitch = THREE.MathUtils.clamp(camPitch + (e.clientY - drag.y) * 0.004, -0.15, 1.35);
  drag.x = e.clientX; drag.y = e.clientY; lastCamTouch = performance.now();
});
addEventListener('pointerup', (e) => { if (drag && drag.id === e.pointerId) drag = null; });
addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.01, 3, 40); }, { passive: true });
let lastCamTouch = 0;

// joystick táctil
const jz = $('#joy'), jk = $('#joyKnob');
let joyId = null, joyC = { x: 0, y: 0 };
jz.addEventListener('pointerdown', (e) => {
  audioCtx(); joyId = e.pointerId; jz.setPointerCapture(e.pointerId);
  const r = jz.getBoundingClientRect(); joyC = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  moveJoy(e);
});
jz.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) moveJoy(e); });
const endJoy = (e) => { if (e.pointerId !== joyId) return; joyId = null; joy.x = joy.y = 0; joy.active = false; jk.style.transform = 'translate(-50%,-50%)'; };
jz.addEventListener('pointerup', endJoy); jz.addEventListener('pointercancel', endJoy);
function moveJoy(e) {
  let dx = e.clientX - joyC.x, dy = e.clientY - joyC.y; const L = Math.hypot(dx, dy), max = 50;
  if (L > max) { dx *= max / L; dy *= max / L; }
  joy.x = dx / max; joy.y = -dy / max; joy.active = true;
  jk.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
}
const hold = (id, k) => { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); keys[k] = true; }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { keys[k] = false; }); };
hold('#bRun', 'ShiftLeft'); hold('#bBrake', 'Space');
$('#bAct').addEventListener('click', interact);
$('#bCar').addEventListener('click', toggleCar);

function inputAxes() {
  let x = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  let y = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  if (joy.active) { x = joy.x; y = joy.y; }
  return { x, y };
}

// ------------------------------------------------------------------ movimiento
function updateWalk(dt) {
  const { x, y } = inputAxes();
  const mag = Math.min(1, Math.hypot(x, y));
  const run = keys.ShiftLeft || keys.ShiftRight || mag > 0.95;
  const sp = mag * (run ? 7.5 : 3.2);
  if (mag > 0.05) {
    const cfx = -Math.sin(camYaw), cfz = -Math.cos(camYaw);
    let fx = cfx * y - cfz * x, fz = cfz * y + cfx * x;
    const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const target = Math.atan2(fx, fz);
    let dy = target - player.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    player.yaw += dy * Math.min(1, dt * 12);
    player.pos.x += fx * sp * dt; player.pos.z += fz * sp * dt;
  }
  if (player.mode === 'penthouse') {
    player.pos.x = THREE.MathUtils.clamp(player.pos.x, W.pent.x - 17, W.pent.x + 17);
    player.pos.z = THREE.MathUtils.clamp(player.pos.z, W.pent.z - 17, W.pent.z + 17);
  } else collide(player.pos, 0.4);
  player.mesh.position.copy(player.pos);
  player.mesh.rotation.y = player.yaw;
  animateHuman(player.mesh, dt, sp);
}

function updateDrive(dt) {
  const car = player.car, u = car.userData, def = u.def;
  const { x, y } = inputAxes();
  const top = def.top / 3.6;
  const hb = keys.Space;
  if (y > 0.05) u.speed += def.acc * y * dt * Math.max(0.12, 1 - (u.speed / top) ** 2);
  else if (y < -0.05) { if (u.speed > 0.5) u.speed -= 28 * dt * -y; else u.speed = Math.max(-12, u.speed - def.acc * 0.6 * dt * -y); }
  else u.speed *= 1 - 0.35 * dt;
  if (hb) u.speed *= 1 - 1.8 * dt;
  u.steer += (x - u.steer) * Math.min(1, dt * 6);
  const sp = Math.abs(u.speed);
  const yawRate = -u.steer * Math.min(1, sp / 5) * (2.4 / (1 + sp / 22)) * Math.sign(u.speed) * (hb ? 1.6 : 1);
  u.yaw += yawRate * dt;
  const steps = Math.ceil(sp * dt / 0.8) || 1;
  const r = def.kind === 'moto' ? 0.8 : 1.6;
  for (let i = 0; i < steps; i++) {
    car.position.x += Math.sin(u.yaw) * u.speed * dt / steps;
    car.position.z += Math.cos(u.yaw) * u.speed * dt / steps;
    if (collide(car.position, r)) { if (sp > 12) { shake = Math.min(1, sp / 40); toast('¡Golpe! Menos mal que el seguro es de oro.'); } u.speed *= -0.25; break; }
  }
  for (const t of W.traffic) {
    const dx = car.position.x - t.mesh.position.x, dz = car.position.z - t.mesh.position.z, d = Math.hypot(dx, dz);
    if (d < 3.4) { car.position.x += (dx / d) * (3.4 - d); car.position.z += (dz / d) * (3.4 - d); u.speed *= -0.3; shake = 0.5; }
  }
  car.rotation.set(0, u.yaw, def.kind === 'moto' ? u.steer * 0.45 * Math.min(1, sp / 12) : 0);
  for (const [i, w] of u.wheels.entries()) { w.rotation.x += (u.speed * dt) / 0.36; if (i < 2 && def.kind !== 'moto') w.rotation.y = -u.steer * 0.4; }
  if (def.kind === 'moto') u.wheels[0].rotation.y = -u.steer * 0.3;
  player.pos.copy(car.position);
  engineSound(true, sp, def.kind);
  $('#speed').textContent = Math.round(sp * 3.6) + ' km/h';
}

function toggleCar() {
  if (player.mode === 'drive') {
    const car = player.car;
    if (Math.abs(car.userData.speed) > 3) { toast('Frena primero'); return; }
    player.mode = 'walk'; player.car = null;
    player.pos.set(car.position.x + Math.cos(car.userData.yaw) * 2.2, 0, car.position.z - Math.sin(car.userData.yaw) * 2.2);
    collide(player.pos, 0.4);
    player.mesh.visible = true; engineSound(false); $('#speed').style.display = 'none';
    camDist = 6.5; uiMode();
    return;
  }
  if (player.mode !== 'walk') return;
  let best = null, bd = 5;
  for (const c of ownedCars) { const d = c.position.distanceTo(player.pos); if (d < bd) { bd = d; best = c; } }
  if (!best) { if (S.vehicles.length) openGarage(); else toast('No tienes vehículos. Ve al concesionario 🏎️'); return; }
  player.mode = 'drive'; player.car = best; player.mesh.visible = false;
  best.userData.speed = 0;
  camDist = best.userData.def.kind === 'suv' ? 9.5 : 8;
  $('#speed').style.display = 'block'; uiMode();
}

function spawnOwnedCar(id, x, z, yaw) {
  const def = VEHICLES.find((v) => v.id === id);
  const c = makeVehicle(def); c.position.set(x, 0, z); c.userData.yaw = yaw; c.rotation.y = yaw;
  scene.add(c); ownedCars.push(c);
  return c;
}
function clearOwnedCars() { for (const c of ownedCars) { c.removeFromParent(); disposeTree(c); } ownedCars.length = 0; }

// ------------------------------------------------------------------ cámara
let shake = 0;
const camTarget = new THREE.Vector3();
function updateCamera(dt) {
  if (player.mode !== 'walk' && player.mode !== 'drive' && player.mode !== 'penthouse') return;
  let focus, back;
  if (player.mode === 'drive') {
    const c = player.car;
    focus = _v.set(c.position.x, 1.4, c.position.z);
    if (performance.now() - lastCamTouch > 1800) {
      let d = (c.userData.yaw + Math.PI) - camYaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      camYaw += d * Math.min(1, dt * 3);
      camPitch += (0.22 - camPitch) * Math.min(1, dt * 2);
    }
    back = camDist + Math.abs(c.userData.speed) * 0.04;
  } else {
    focus = _v.set(player.pos.x, player.pos.y + 1.6, player.pos.z);
    back = player.mode === 'penthouse' ? Math.min(camDist, 5) : camDist;
  }
  camTarget.lerp(focus, player.mode === 'drive' ? 1 : Math.min(1, dt * 12));
  if (camTarget.distanceTo(focus) > 30) camTarget.copy(focus);
  const cx = camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * back;
  const cz = camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * back;
  const cy = Math.max(camTarget.y - 1.2 + 0.4, camTarget.y + Math.sin(camPitch) * back);
  camera.position.set(cx, cy, cz);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 2); }
  camera.lookAt(camTarget);
}

// ------------------------------------------------------------------ día / noche
let tod = 0.45, todTarget = null;
function updateSky(dt) {
  if (todTarget !== null) { tod += (todTarget - tod) * Math.min(1, dt * 1.5); if (Math.abs(todTarget - tod) < 0.002) { tod = todTarget; todTarget = null; } }
  else tod = (tod + dt / 900) % 1; // un día dura 15 minutos
  const ang = (tod - 0.25) * Math.PI * 2;
  const dir = new THREE.Vector3(Math.cos(ang) * 0.6, Math.sin(ang), 0.45).normalize();
  const day = THREE.MathUtils.smoothstep(dir.y, -0.08, 0.25);
  const dusk = THREE.MathUtils.smoothstep(dir.y, -0.1, 0.05) * (1 - THREE.MathUtils.smoothstep(dir.y, 0.05, 0.3));
  sunDir.copy(dir);
  skyObj.update(camera.position, dir, 1 - day);
  ibl.update(dir, Q.ibl, performance.now());
  scene.fog.color.setRGB(0.6, 0.7, 0.82).multiplyScalar(day * 0.9 + 0.03).lerp(new THREE.Color(0.95, 0.6, 0.4), dusk * 0.55);
  sun.intensity = 3.0 * day; sun.color.setRGB(1, 0.92 - dusk * 0.3, 0.84 - dusk * 0.45);
  hemi.intensity = (Q.ibl ? 0.08 : 0.25) + (Q.ibl ? 0.15 : 0.75) * day;
  scene.environmentIntensity = Q.ibl ? 0.2 + 0.4 * day : 0.15 + 0.5 * day;
  if (W && W.sea && W.sea.userData.update) W.sea.userData.update(dt, dir, 1 - day);
  nightU.value = 1 - day;
  if (W && W.lampHeads) W.lampHeads.material.emissiveIntensity = (1 - day) * 3;
  if (W && W.lmNight) W.lmNight.emissiveIntensity = (1 - day) * 2.2;
  const c = player.mode === 'drive' ? player.car.position : player.pos;
  sun.target.position.set(c.x, c.y, c.z);
  sun.position.set(c.x + dir.x * 600, c.y + Math.max(0.15, dir.y) * 600, c.z + dir.z * 600);
  const ch = Math.max(0, camera.position.y);
  scene.fog.near = 400 + ch * 3; scene.fog.far = 4200 + ch * 7;
  $('#bNight').textContent = day > 0.5 ? '🌙' : '☀️';
}
$('#bNight').addEventListener('click', () => { todTarget = nightU.value > 0.5 ? 0.45 : (tod < 0.75 ? 0.9 : 0.95); });

// ------------------------------------------------------------------ UI
function hud() {
  if (!S) return;
  $('#money').textContent = fmt(S.money);
  const C = byCode(S.country);
  $('#where').textContent = `${C.flag} ${C.city}, ${C.name}`;
}
let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); toastT = 3; }
let bubbleT = 0;
function bubble(t) { const el = $('#bubble'); el.textContent = '💬 ' + t; el.classList.add('show'); bubbleT = 3; }
function uiMode() {
  document.body.dataset.mode = player.mode;
  $('#bCar').textContent = player.mode === 'drive' ? '🚶' : '🚗';
}

const menu = $('#menu');
function openMenu(title, sub, bodyBuilder) {
  menu.innerHTML = `<div class="panel"><div class="ph"><div><h2>${title}</h2><p>${sub || ''}</p></div><button class="x">✕</button></div><div class="pb"></div></div>`;
  menu.querySelector('.x').onclick = closeMenu;
  menu.classList.add('show');
  bodyBuilder(menu.querySelector('.pb'));
  menuOpen = true;
}
let menuOpen = false;
function closeMenu() { menu.classList.remove('show'); menuOpen = false; }
function item(body, { icon = '', name, desc = '', price, btn, owned, onClick, swatch }) {
  const d = document.createElement('div'); d.className = 'item' + (owned ? ' owned' : '');
  d.innerHTML = `<div class="ic" ${swatch !== undefined ? `style="background:#${swatch.toString(16).padStart(6, '0')}"` : ''}>${icon}</div><div class="tx"><b>${name}</b><small>${desc}</small></div>${price !== undefined ? `<span class="pr">${price ? fmt(price) : 'Gratis'}</span>` : ''}`;
  const b = document.createElement('button'); b.textContent = btn; b.onclick = onClick; d.appendChild(b);
  body.appendChild(d);
  return d;
}
function tabs(body, names, render) {
  const bar = document.createElement('div'); bar.className = 'tabs'; body.appendChild(bar);
  const list = document.createElement('div'); body.appendChild(list);
  names.forEach((n, i) => { const b = document.createElement('button'); b.textContent = n; b.onclick = () => { bar.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); list.innerHTML = ''; render(i, list); }; bar.appendChild(b); if (i === 0) b.click(); });
}

// --- centro comercial
function openMall() {
  openMenu('🛍️ Galería de lujo', 'Ropa de diseñador, joyas y relojes. Todo se ve en tu personaje.', (body) => {
    tabs(body, ['Ropa', 'Joyas y accesorios'], (t, list) => {
      if (t === 0) for (const o of OUTFITS) {
        const own = S.clothes.includes(o.id);
        item(list, { icon: o.dress ? '👗' : '👔', swatch: o.shirt, name: o.name, price: own ? undefined : o.price, owned: own, btn: own ? (S.outfit === o.id ? 'Puesto' : 'Ponérmelo') : 'Comprar',
          onClick: () => { if (!own && !spend(o.price)) return; if (!own) { S.clothes.push(o.id); toast('Comprado: ' + o.name); } S.outfit = o.id; applyOutfit(); save(); openMall(); } });
      }
      else for (const a of ACCESSORIES) {
        const own = S.acc.includes(a.id);
        item(list, { icon: { glasses: '🕶️', chain: '📿', watch: '⌚', cap: '🧢', crown: '👑', bag: '👜', sneakers: '👟' }[a.id], name: a.name, price: own ? undefined : a.price, owned: own, btn: own ? (S.wear[a.id] ? 'Quitar' : 'Ponérmelo') : 'Comprar',
          onClick: () => {
            if (!own) { if (!spend(a.price)) return; S.acc.push(a.id); S.wear[a.id] = true; toast('Comprado: ' + a.name); }
            else S.wear[a.id] = !S.wear[a.id];
            applyOutfit(); save(); openMall();
            setTimeout(() => menu.querySelectorAll('.tabs button')[1].click(), 0);
          } });
      }
    });
  });
}
function openCloset() {
  openMenu('👕 Armario', 'Ropa y accesorios que ya tienes', (body) => {
    for (const id of S.clothes) { const o = OUTFITS.find((x) => x.id === id); item(body, { icon: o.dress ? '👗' : '👔', swatch: o.shirt, name: o.name, btn: S.outfit === id ? 'Puesto' : 'Ponérmelo', owned: true, onClick: () => { S.outfit = id; applyOutfit(); save(); openCloset(); } }); }
    for (const id of S.acc) { const a = ACCESSORIES.find((x) => x.id === id); item(body, { icon: '💎', name: a.name, btn: S.wear[id] ? 'Quitar' : 'Ponérmelo', owned: true, onClick: () => { S.wear[id] = !S.wear[id]; applyOutfit(); save(); openCloset(); } }); }
    if (S.clothes.length === 1 && !S.acc.length) body.insertAdjacentHTML('beforeend', '<p class="hint">Compra ropa en el centro comercial 🛍️</p>');
  });
}

// --- concesionario
const KIND_ICON = { super: '🏎️', hyper: '🏎️', suv: '🚙', moto: '🏍️', f1: '🏁' };
function openDealer() {
  openMenu('🏎️ Autos exóticos', 'Superdeportivos, hiperdeportivos, motos y monoplazas de Fórmula 1.', (body) => {
    tabs(body, ['Superdeportivos', 'Motos', 'Fórmula 1', 'SUV'], (t, list) => {
      const kinds = [['super', 'hyper'], ['moto'], ['f1'], ['suv']][t];
      for (const v of VEHICLES.filter((x) => kinds.includes(x.kind))) {
        const own = S.vehicles.includes(v.id);
        item(list, { icon: KIND_ICON[v.kind], swatch: v.color, name: v.name, desc: `${v.desc} · ${v.top} km/h`, price: own ? undefined : v.price, owned: own, btn: own ? 'Sacar' : 'Comprar',
          onClick: () => {
            if (!own) { if (!spend(v.price)) return; S.vehicles.push(v.id); save(); toast(`¡${v.name} es tuyo! Pulsa F o 🚗 para subir.`); }
            closeMenu(); bringCar(v.id);
          } });
      }
    });
  });
}
function bringCar(id) {
  const ex = ownedCars.find((c) => c.userData.def.id === id);
  const yaw = player.yaw;
  const x = player.pos.x + Math.sin(yaw + 1.2) * 4, z = player.pos.z + Math.cos(yaw + 1.2) * 4;
  if (ex) { ex.position.set(x, 0, z); ex.userData.yaw = yaw; ex.rotation.set(0, yaw, 0); ex.userData.speed = 0; }
  else spawnOwnedCar(id, x, z, yaw);
  const c = ex || ownedCars[ownedCars.length - 1];
  collide(c.position, 1.6);
  if (player.mode === 'penthouse') toast('Tu vehículo te espera abajo, en la entrada.');
}
function openGarage() {
  openMenu('🚗 Mi garaje', 'Tus vehículos te siguen por todo el mundo en avión de carga.', (body) => {
    if (!S.vehicles.length) body.insertAdjacentHTML('beforeend', '<p class="hint">Aún no tienes vehículos. Ve al concesionario 🏎️ de la plaza.</p>');
    for (const id of S.vehicles) {
      const v = VEHICLES.find((x) => x.id === id);
      item(body, { icon: KIND_ICON[v.kind], swatch: v.color, name: v.name, desc: v.top + ' km/h', owned: true, btn: 'Traer aquí', onClick: () => { if (player.mode !== 'walk') { toast('Bájate primero'); return; } closeMenu(); bringCar(id); toast('Pulsa F o 🚗 para subir'); } });
    }
  });
}

// --- inmobiliaria
function openRealEstate() {
  const C = W.C;
  openMenu('🏠 Inmobiliaria Prime — ' + C.city, 'Compra casas en ' + C.name + '. Puedes vivir en cualquiera.', (body) => {
    for (const p of propertiesFor(C)) {
      const own = S.props.includes(p.id);
      item(body, { icon: p.burj ? '🏙️' : '🏡', name: p.name, desc: own ? (S.home === p.id ? '⭐ Tu residencia principal' : 'Es tuya') : '', price: own ? undefined : p.price, owned: own, btn: own ? (S.home === p.id ? 'Residencia' : 'Vivir aquí') : 'Comprar',
        onClick: () => {
          if (!own) {
            if (!spend(p.price)) return;
            S.props.push(p.id); S.home = p.id; save();
            toast('¡Felicidades! Ya vives en: ' + p.name);
            if (!p.burj) spawnHouse(p, p.lot);
          } else { S.home = p.id; save(); toast('Residencia principal: ' + p.name); }
          openRealEstate();
        } });
    }
  });
}
function openHouse(p) {
  openMenu('🔑 ' + p.name, 'Bienvenido a casa', (body) => {
    item(body, { icon: '😴', name: 'Dormir hasta mañana', desc: 'Guarda la partida', btn: 'Dormir', onClick: () => { closeMenu(); fade(() => { todTarget = null; tod = 0.3; save(); toast('Buenos días ☀️ Partida guardada'); }); } });
    item(body, { icon: '⭐', name: 'Residencia principal', desc: S.home === p.id ? 'Ya es tu residencia' : '', btn: 'Fijar', onClick: () => { S.home = p.id; save(); closeMenu(); toast('Ahora vives aquí'); } });
    item(body, { icon: '🎉', name: 'Fiesta privada en la piscina', desc: 'DJ, catering y 50 invitados', price: 750000, btn: 'Organizar', onClick: () => { if (!spend(750000)) return; closeMenu(); startConcert(ARTISTS[1], 'pool', p); } });
  });
}
const allProps = () => COUNTRIES.flatMap((c) => propertiesFor(c).map((p) => ({ ...p, c }))).filter((p) => S.props.includes(p.id));
function openMyProps() {
  openMenu('🏠 Mis propiedades', 'Todas tus casas por el mundo', (body) => {
    const list = allProps();
    if (!list.length) body.insertAdjacentHTML('beforeend', '<p class="hint">Aún no tienes casas. Ve a la inmobiliaria 🏠 de cualquier ciudad.</p>');
    for (const p of list) item(body, { icon: p.c.flag, name: p.name, desc: p.c.name + (S.home === p.id ? ' · ⭐ residencia' : ''), owned: true, btn: p.c.code === S.country ? 'Aquí' : 'Viajar', onClick: () => { if (p.c.code !== S.country) travelTo(p.c.code); else closeMenu(); } });
  });
}

// --- Burj Khalifa
function enterBurj() {
  const own = S.props.includes('AE_burj');
  openMenu('🏙️ Burj Khalifa', '828 metros, el edificio más alto del mundo.', (body) => {
    if (own) item(body, { icon: '🛗', name: 'Subir a tu penthouse (piso 148)', desc: 'Tu casa a 540 m de altura', owned: true, btn: 'Subir', onClick: () => { closeMenu(); goPenthouse(); } });
    else item(body, { icon: '🔑', name: 'Comprar penthouse piso 148', desc: 'Vivir en el Burj Khalifa', price: 85000000, btn: 'Comprar', onClick: () => { if (!spend(85000000)) return; S.props.push('AE_burj'); S.home = 'AE_burj'; save(); toast('¡Ahora vives en el Burj Khalifa! 🏙️'); closeMenu(); goPenthouse(); } });
    item(body, { icon: '🔭', name: 'Mirador "At the Top" VIP', desc: 'Visita el piso 148', price: 500, btn: 'Visitar', onClick: () => { if (!spend(500)) return; closeMenu(); goPenthouse(true); } });
    item(body, { icon: '🚁', name: 'Vuelo en helicóptero alrededor del Burj', price: 45000, btn: 'Volar', onClick: () => { if (!spend(45000)) return; closeMenu(); startTour('landmark'); } });
  });
}
function goPenthouse(visit = false) {
  const lp = W.landmark.pos;
  const y = 540;
  if (!W.pentGroup) {
    W.pentGroup = makePenthouse(); W.pentGroup.position.set(lp.x, y, lp.z); W.group.add(W.pentGroup);
    W.pent = new THREE.Vector3(lp.x, y, lp.z);
    addMarker(lp.x, lp.z - 15, 'Ascensor: bajar a la calle', '🛗', leavePenthouse, W.group, y);
    addMarker(lp.x + 10, lp.z - 7, 'Dormir (guardar)', '😴', () => fade(() => { tod = 0.3; save(); toast('Buenos días desde el cielo de Dubái ☀️'); }), W.group, y);
    addMarker(lp.x + 12, lp.z + 3.5, 'Jacuzzi con vistas', '🛁', () => toast('Relajándote a 540 metros de altura… 🫧'), W.group, y);
  }
  W.pentGroup.visible = true;
  W.lmGroup.visible = false;
  fade(() => {
    if (player.mode === 'drive') toggleCar();
    player.mode = 'penthouse'; player.pos.set(lp.x, y, lp.z - 7); player.yaw = 0;
    camYaw = Math.PI; camPitch = 0.15; camTarget.copy(player.pos);
    uiMode();
    toast(visit ? 'Mirador del piso 148 — ¡mira hacia afuera!' : 'Bienvenido a tu penthouse en el Burj Khalifa 🏙️');
  });
}
function leavePenthouse() {
  fade(() => {
    const lp = W.landmark.pos;
    player.mode = 'walk'; player.pos.set(lp.x, 0, lp.z + 52); camTarget.copy(player.pos); uiMode();
    W.pentGroup.visible = false; W.lmGroup.visible = true;
  });
}

// --- tours
function openTours(landmarkOnly = false) {
  const C = W.C, L = W.landmark;
  openMenu('🚁 Tours exclusivos', C.city + ', ' + C.name, (body) => {
    if (!landmarkOnly) item(body, { icon: '🚁', name: 'Helicóptero privado sobre ' + C.city, desc: 'Vuelo panorámico de 40 segundos', price: 35000, btn: 'Volar', onClick: () => { if (!spend(35000)) return; closeMenu(); startTour('city'); } });
    if (L) item(body, { icon: '📸', name: 'Tour VIP: ' + L.name, desc: 'Guía privado, sin colas, vistas desde el aire', price: 150000, btn: 'Ir', onClick: () => { if (!spend(150000)) return; closeMenu(); startTour('landmark'); } });
    if (W.sea && !landmarkOnly) item(body, { icon: '🛥️', name: 'Atardecer en mega-yate', desc: 'Champán, chef y la ciudad desde el mar', price: 250000, btn: 'Navegar', onClick: () => { if (!spend(250000)) return; closeMenu(); startTour('yacht'); } });
    if (!landmarkOnly) item(body, { icon: '🏁', name: 'Día de carreras en Fórmula 1', desc: 'Te prestan un monoplaza para rodar por la ciudad', price: 500000, btn: 'Correr', onClick: () => { if (!spend(500000)) return; closeMenu(); if (!S.vehicles.some((v) => v.startsWith('f1'))) { const c = spawnOwnedCar('f1b', player.pos.x + 3, player.pos.z + 3, player.yaw); collide(c.position, 1.6); toast('Monoplaza F1 de préstamo listo. ¡Pulsa F / 🚗!'); } else bringCar(S.vehicles.find((v) => v.startsWith('f1'))); } });
  });
}
let tour = null;
let yacht = null;
function startTour(kind) {
  S.stats.tours++; save();
  if (player.mode === 'drive') toggleCar();
  const L = W.landmark;
  if (kind === 'landmark' && !L) kind = 'city';
  let target, radius, h0, h1, lines;
  if (kind === 'landmark' && L) { target = L.pos.clone(); radius = Math.max(140, L.height * 0.9, L.r * 2); h0 = L.height * 0.25; h1 = L.height * 1.15; lines = [`Bienvenido al tour privado de ${L.name}.`, '¡Qué vistas! Nadie más está aquí: es todo para ti.', `Mide ${Math.round(L.height)} metros de alto.`, 'El champán está en la nevera del helicóptero 🥂']; }
  else if (kind === 'yacht') {
    target = new THREE.Vector3(0, 0, -W.half - 400); radius = 60; h0 = 8; h1 = 14;
    yacht = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 55), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })); hull.position.y = 1.5; yacht.add(hull);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(9, 3, 30), new THREE.MeshStandardMaterial({ color: 0xf2f2f2 })); deck.position.set(0, 5, -4); yacht.add(deck);
    const win = new THREE.Mesh(new THREE.BoxGeometry(9.2, 1.2, 28), new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.9, roughness: 0.05 })); win.position.set(0, 5.3, -4); yacht.add(win);
    const top = new THREE.Mesh(new THREE.BoxGeometry(7, 2, 14), new THREE.MeshStandardMaterial({ color: 0xffffff })); top.position.set(0, 7.5, -6); yacht.add(top);
    yacht.position.copy(target); W.group.add(yacht);
    lines = ['Zarpamos en tu mega-yate de 70 metros 🛥️', 'El chef prepara langosta y caviar.', 'Mira el skyline al atardecer…', '¡Salud! 🥂'];
    todTarget = 0.74;
  } else { target = new THREE.Vector3(0, 0, 0); radius = W.half * 0.75; h0 = 180; h1 = 320; lines = [`Despegamos sobre ${W.C.city} 🚁`, 'Abajo ves la plaza y las tiendas de lujo.', L ? `A lo lejos: ${L.name}.` : 'Qué ciudad tan bonita desde el aire.', 'Aterrizamos en 10 segundos.']; }
  player.mode = 'tour'; uiMode(); whoosh();
  tour = { t: 0, dur: 40, target, radius, h0, h1, lines, li: -1, kind };
  $('#concertBar').style.display = 'flex'; $('#concertName').textContent = kind === 'yacht' ? '🛥️ Mega-yate' : '🚁 Tour en helicóptero';
}
function updateTour(dt) {
  tour.t += dt;
  const k = tour.t / tour.dur;
  const li = Math.floor(k * tour.lines.length);
  if (li !== tour.li && li < tour.lines.length) { tour.li = li; toast(tour.lines[li]); }
  const a = k * Math.PI * 2 * (tour.kind === 'yacht' ? 0.15 : 1) + 0.4;
  const r = tour.radius * (tour.kind === 'yacht' ? 1 : 1 - 0.25 * Math.sin(k * Math.PI));
  const h = tour.h0 + (tour.h1 - tour.h0) * Math.sin(k * Math.PI);
  if (tour.kind === 'yacht') {
    yacht.position.x = tour.target.x + Math.sin(k * 2) * 40;
    camera.position.set(yacht.position.x + Math.sin(a) * r, h, yacht.position.z + Math.cos(a) * r);
    camera.lookAt(yacht.position.x * 0.2, 60, 0);
  } else {
    camera.position.set(tour.target.x + Math.sin(a) * r, h, tour.target.z + Math.cos(a) * r);
    camera.lookAt(tour.target.x, tour.kind === 'landmark' ? W.landmark.height * 0.45 : 0, tour.target.z);
  }
  if (tour.t >= tour.dur || keys.Escape) endTour();
}
function endTour() {
  if (yacht) { yacht.removeFromParent(); yacht = null; }
  if (!tour) return;
  if (tour.kind === 'yacht') todTarget = null;
  tour = null; $('#concertBar').style.display = 'none'; fade(() => { player.mode = 'walk'; uiMode(); toast('¡Gracias por volar con nosotros!'); });
}

// --- conciertos
function openConcerts() {
  openMenu('🎤 Conciertos', 'Estadio de ' + W.C.city, (body) => {
    tabs(body, ['Entradas VIP', 'Concierto privado'], (t, list) => {
      for (const a of ARTISTS) {
        if (t === 0) item(list, { icon: '🎟️', name: a.name, desc: a.genre + ' · primera fila + backstage', price: 50000, btn: 'Ir', onClick: () => { if (!spend(50000)) return; closeMenu(); startConcert(a, 'vip'); } });
        else item(list, { icon: '👑', name: a.name + ' solo para ti', desc: 'Estadio entero reservado para ti y tus invitados', price: 5000000, btn: 'Contratar', onClick: () => { if (!spend(5000000)) return; closeMenu(); startConcert(a, 'private'); } });
      }
    });
  });
}
let concert = null, concertPrevTod = 0.45;
function startConcert(artist, kind, house) {
  S.stats.concerts++; save();
  if (player.mode === 'drive') toggleCar();
  const st = W.stadium;
  const g = new THREE.Group(); W.group.add(g);
  const center = kind === 'pool' ? W.lots[house.lot].clone().add(new THREE.Vector3(-1, 0, 13)) : st.pos.clone();
  const stagePos = kind === 'pool' ? center.clone().add(new THREE.Vector3(10, 0, 0)) : st.pos.clone().add(new THREE.Vector3(0, 2, -45));
  // artista
  const perf = makeHuman({ skin: SKIN[2], shirt: 0xd4af37, pants: 0x111111, hair: 0x111111, female: artist.name.startsWith('Luna') });
  perf.position.copy(stagePos); perf.position.z += kind === 'pool' ? 0 : 2; perf.rotation.y = kind === 'pool' ? -Math.PI / 2 : 0;
  dressHuman(perf, OUTFITS[4], { chain: true, glasses: true });
  g.add(perf);
  // haces de luz
  const beams = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(3, 26, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(i / 8, 1, 0.5), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.geometry.translate(0, -13, 0);
    const pivot = new THREE.Group(); pivot.position.set(stagePos.x - 14 + i * 4, (kind === 'pool' ? 6 : 18), stagePos.z + (kind === 'pool' ? 0 : 6)); pivot.add(m); g.add(pivot);
    beams.push(pivot);
  }
  // público
  const crowd = [];
  const n = kind === 'private' ? 10 : kind === 'pool' ? 24 : 50;
  for (let i = 0; i < n; i++) {
    const h = randomPerson(); const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
    if (kind === 'pool') h.position.set(center.x + Math.cos(a) * r * 11, 0, center.z + Math.sin(a) * r * 6 - 3);
    else h.position.set(stagePos.x + (Math.random() - 0.5) * 34, 0, stagePos.z + 10 + Math.random() * 26);
    h.lookAt(stagePos.x, 0, stagePos.z);
    g.add(h); crowd.push(h);
  }
  player.mode = 'concert'; uiMode();
  player.pos.set(stagePos.x + (kind === 'pool' ? -6 : 0), 0, stagePos.z + (kind === 'pool' ? 0 : 9));
  player.mesh.position.copy(player.pos); player.mesh.lookAt(stagePos.x, 0, stagePos.z);
  concertPrevTod = tod; todTarget = 0.92;
  startMusic(artist);
  concert = { g, beams, crowd, perf, t: 0, dur: 75, artist, stagePos, kind };
  toast(kind === 'pool' ? '🎉 ¡Fiesta en tu piscina con ' + artist.name + '!' : `🎤 ${artist.name} en concierto — ${kind === 'private' ? '¡solo para ti!' : 'primera fila VIP'}`);
  $('#concertBar').style.display = 'flex'; $('#concertName').textContent = '🎵 ' + artist.name;
}
function updateConcert(dt) {
  const c = concert; c.t += dt;
  for (const [i, b] of c.beams.entries()) { b.rotation.z = Math.sin(c.t * 1.3 + i) * 0.6; b.rotation.x = Math.cos(c.t * 0.9 + i * 0.7) * 0.5; b.children[0].material.color.setHSL((c.t * 0.1 + i / 8) % 1, 1, 0.5); }
  for (const h of c.crowd) animateHuman(h, dt, 0, 'dance');
  animateHuman(c.perf, dt, 0, 'dance');
  animateHuman(player.mesh, dt, 0, 'dance');
  if (W.stadium.screen && c.kind !== 'pool') W.stadium.screen.material.emissive.setHSL((c.t * 0.2) % 1, 1, 0.3 + 0.2 * Math.sin(c.t * 8));
  // cámara orbitando
  const a = c.t * 0.15;
  camera.position.set(player.pos.x + Math.sin(a) * 12, 4 + Math.sin(c.t * 0.3) * 2, player.pos.z + Math.cos(a) * 12);
  camera.lookAt(c.stagePos.x, 3, c.stagePos.z);
  if (c.t > c.dur) endConcert();
}
function endConcert() {
  if (!concert) return;
  stopMusic();
  concert.g.removeFromParent(); disposeTree(concert.g);
  if (W.stadium.screen) W.stadium.screen.material.emissive.setHex(0x220044);
  concert = null; $('#concertBar').style.display = 'none';
  player.mode = 'walk'; player.pos.z += 4; uiMode(); collide(player.pos, 0.4); todTarget = concertPrevTod;
  toast('¡Concierto inolvidable! 🎶');
}
$('#concertExit').addEventListener('click', () => (tour ? endTour() : endConcert()));

// --- viajes
function openTravel() {
  openMenu('✈️ Jet privado', 'Elige destino: los 195 países del mundo. Combustible: ' + fmt(120000), (body) => {
    const inp = document.createElement('input'); inp.placeholder = '🔎 Buscar país o ciudad…'; inp.className = 'search'; body.appendChild(inp);
    const list = document.createElement('div'); body.appendChild(list);
    const render = () => {
      list.innerHTML = '';
      const q = inp.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const featured = ['AE', 'US', 'FR', 'MC', 'JP', 'IT', 'GB', 'EG', 'BR', 'AU', 'IN', 'MV', 'MX', 'ES', 'CN', 'MY', 'SA'];
      const arr = q ? COUNTRIES.filter((c) => norm(c.name).includes(q) || norm(c.city).includes(q)) : [...featured.map(byCode), ...COUNTRIES.filter((c) => !featured.includes(c.code))];
      for (const c of arr.slice(0, q ? 60 : 300)) {
        item(list, { icon: c.flag, name: c.name, desc: c.city + (LANDMARK[c.code] ? ' · ' + LANDMARK_NAME[LANDMARK[c.code]] : ''), owned: c.code === S.country, btn: c.code === S.country ? 'Aquí' : 'Volar', onClick: () => { if (c.code !== S.country) travelTo(c.code); } });
      }
    };
    inp.oninput = render; render();
  });
}
function travelTo(code, free = false) {
  if (!free && !spend(120000)) return;
  closeMenu();
  if (player.mode === 'drive') { player.car.userData.speed = 0; toggleCar(); }
  if (concert) endConcert();
  const C = byCode(code);
  player.mode = 'travel'; uiMode();
  const ov = $('#flight'); ov.classList.add('show');
  $('#flightTo').textContent = `${C.flag} ${C.city}, ${C.name}`;
  whoosh();
  setTimeout(() => {
    S.country = code; S.stats.trips++;
    clearOwnedCars();
    buildCity(code);
    player.mode = 'walk';
    player.pos.set(-T / 2 + 2, 0, 18); player.yaw = Math.PI; camYaw = 0; camTarget.copy(player.pos);
    const home = S.home && propertiesFor(C).find((p) => p.id === S.home);
    if (home && home.burj) goPenthouse();
    save(); hud(); uiMode();
    setTimeout(() => ov.classList.remove('show'), 300);
    toast(`Bienvenido a ${C.city} ${C.flag}`);
  }, 2600);
}

function fade(fn) {
  const f = $('#fade'); f.classList.add('show');
  setTimeout(() => { fn(); setTimeout(() => f.classList.remove('show'), 150); }, 350);
}

// ------------------------------------------------------------------ interacción
let nearest = null;
function updatePrompt() {
  nearest = null; let bd = 4.5;
  const p = player.mode === 'drive' ? player.car.position : player.pos;
  for (const m of W.markers) {
    if (Math.abs(m.pos.y - p.y) > 5) continue;
    const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z);
    if (d < bd) { bd = d; nearest = m; }
  }
  const el = $('#prompt');
  if (nearest && player.mode !== 'drive' && !menuOpen) { el.innerHTML = `${nearest.icon} ${nearest.label} <kbd>E</kbd>`; el.classList.add('show'); }
  else if (player.mode === 'walk' && ownedCars.some((c) => c.position.distanceTo(player.pos) < 5)) { el.innerHTML = '🚗 Subir al vehículo <kbd>F</kbd>'; el.classList.add('show'); }
  else el.classList.remove('show');
}
function interact() {
  audioCtx();
  if (menuOpen) return;
  if (nearest && (player.mode === 'walk' || player.mode === 'penthouse')) nearest.action();
}

// botones del HUD
$('#bTravel').onclick = openTravel;
$('#bGarage').onclick = openGarage;
$('#bCloset').onclick = openCloset;
$('#bProps').onclick = openMyProps;
$('#bHelp').onclick = () => openMenu('❓ Cómo jugar', 'Eres multimillonario. ¡Gasta!', (b) => {
  b.innerHTML = `<div class="help">
  <p><b>Moverte:</b> WASD / flechas o el joystick. <b>Correr:</b> Shift o botón ⚡. <b>Cámara:</b> arrastra la pantalla; rueda del ratón = zoom.</p>
  <p><b>Interactuar:</b> E o botón ✋ junto a los círculos dorados. <b>Subir/bajar del coche:</b> F o 🚗. <b>Freno de mano:</b> Espacio.</p>
  <p>En la plaza central de cada ciudad tienes: 🛍️ centro comercial, 🏎️ concesionario (superdeportivos, motos, Fórmula 1), 🏠 inmobiliaria, 🚁 tours, 🎤 conciertos y ✈️ jet privado.</p>
  <p>En <b>Dubái</b> puedes comprar un penthouse en el <b>Burj Khalifa</b> (a escala real: 828 m) y vivir allí. Cada vez que vuelvas a Dubái aparecerás en tu casa del piso 148.</p>
  <p>Ganas dinero solo: tus inversiones te pagan cada pocos segundos. Todo se guarda automáticamente.</p></div>`;
  const qr = document.createElement('div'); qr.className = 'row'; b.appendChild(qr); qualityButtons(qr);
  b.insertAdjacentHTML('beforeend', '<p class="hint">"Ultra realista" usa sombras, reflejos y luz de máxima calidad. Si tu móvil va lento, elige Alta o Normal.</p>');
  const r = document.createElement('button'); r.className = 'danger'; r.textContent = 'Borrar partida y empezar de cero';
  r.onclick = () => { if (confirm('¿Seguro? Se borra todo.')) { localStorage.removeItem(SAVE_KEY); location.reload(); } };
  b.appendChild(r);
});

// ------------------------------------------------------------------ minimapa
const mm = $('#minimap'), mx = mm.getContext('2d');
function drawMinimap() {
  const s = mm.width, sc = s / 500; // 500 m visibles
  const p = player.mode === 'drive' ? player.car.position : player.pos;
  mx.save(); mx.clearRect(0, 0, s, s);
  mx.beginPath(); mx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2); mx.clip();
  mx.fillStyle = '#1d2a1f'; mx.fillRect(0, 0, s, s);
  mx.translate(s / 2, s / 2); mx.rotate(camYaw); mx.translate(-p.x * sc, -p.z * sc);
  mx.fillStyle = '#c9c6bd';
  for (let i = 0; i < W.N; i++) for (let j = 0; j < W.N; j++) mx.fillRect((-W.half + i * T + 8) * sc, (-W.half + j * T + 8) * sc, 70 * sc, 70 * sc);
  if (W.sea) { mx.fillStyle = '#1f6f9a'; mx.fillRect(-3000 * sc, (-W.half - 130 - 6000) * sc, 6000 * sc, 6000 * sc); }
  mx.font = `${14 * (s / 160)}px sans-serif`; mx.textAlign = 'center'; mx.textBaseline = 'middle';
  for (const m of W.markers) if (m.world && Math.abs(m.pos.y - p.y) < 5) { mx.save(); mx.translate(m.pos.x * sc, m.pos.z * sc); mx.rotate(-camYaw); mx.fillText(m.icon, 0, 0); mx.restore(); }
  if (W.landmark) { mx.fillStyle = '#f5d76e'; mx.beginPath(); mx.arc(W.landmark.pos.x * sc, W.landmark.pos.z * sc, 5, 0, 7); mx.fill(); }
  for (const c of ownedCars) { mx.fillStyle = '#4fc3f7'; mx.fillRect(c.position.x * sc - 3, c.position.z * sc - 3, 6, 6); }
  mx.restore();
  mx.save(); mx.translate(s / 2, s / 2);
  const yaw = player.mode === 'drive' ? player.car.userData.yaw : player.yaw;
  mx.rotate(Math.PI - (yaw - camYaw));
  mx.fillStyle = '#ff3b3b'; mx.beginPath(); mx.moveTo(0, -9); mx.lineTo(6, 7); mx.lineTo(-6, 7); mx.closePath(); mx.fill();
  mx.restore();
  mx.strokeStyle = '#f5d76e'; mx.lineWidth = 3; mx.beginPath(); mx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2); mx.stroke();
}

// ------------------------------------------------------------------ bucle
let last = performance.now(), incomeT = 0, saveT = 0, mmT = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (post) post.setSize(w, h);
}
addEventListener('resize', resize); resize();

function loop(now) {
  requestAnimationFrame(loop); frames++;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!S || !W) return;
  if (!menuOpen || player.mode === 'concert' || player.mode === 'tour') {
    if (player.mode === 'walk' || player.mode === 'penthouse') updateWalk(dt);
    else if (player.mode === 'drive') updateDrive(dt);
    else if (player.mode === 'tour') { if (tour) updateTour(dt); }
    else if (player.mode === 'concert') { if (concert) updateConcert(dt); }
    else if (player.mode === 'title') {
      const L = W.landmark.pos, t = now / 1000 * 0.05;
      const a = 0.6 + Math.sin(t) * 0.5;
      camera.position.set(L.x + Math.sin(a) * 1500, 330, L.z + Math.cos(a) * 1500);
      camera.lookAt(L.x, 400, L.z);
    }
  }
  if (player.mode !== 'drive') engineSound(false);
  updateNpcs(dt); updateTraffic(dt); updateCamera(dt); updateSky(dt);
  for (const m of W.markers) { m.sprite.position.y = 3 + Math.sin(now / 400) * 0.25; }
  talkCooldown -= dt;
  if (toastT > 0 && (toastT -= dt) <= 0) $('#toast').classList.remove('show');
  if (bubbleT > 0 && (bubbleT -= dt) <= 0) $('#bubble').classList.remove('show');
  updatePrompt();
  incomeT += dt;
  if (incomeT > 10) { incomeT = 0; S.money += 250000; hud(); const f = $('#income'); f.classList.remove('pop'); void f.offsetWidth; f.classList.add('pop'); }
  if ((saveT += dt) > 15) { saveT = 0; save(); }
  if ((mmT += dt) > 0.1) { mmT = 0; drawMinimap(); }
  if (post) post.render(nightU.value); else renderer.render(scene, camera);
}
requestAnimationFrame(loop);
let frames = 0; setInterval(() => { window.__fps = frames; frames = 0; }, 1000);
window.__vm = { photo(x, y, z, lx, ly, lz) { player.mode = 'photo'; camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); }, player, get S() { return S; }, get W() { return W; }, ownedCars, travelTo, goPenthouse, startConcert, startTour, toggleCar, bringCar, ARTISTS };

// ------------------------------------------------------------------ inicio
function start(state) {
  S = state;
  S.wear = S.wear || {};
  $('#title').classList.remove('show');
  rebuildPlayer();
  player.mode = 'walk';
  buildCity(S.country);
  player.pos.set(-T / 2 + 2, 0, 18); player.yaw = Math.PI; camYaw = 0; camTarget.copy(player.pos);
  const home = S.home && propertiesFor(byCode(S.country)).find((p) => p.id === S.home);
  if (home && home.burj) goPenthouse();
  tod = 0.42;
  hud(); uiMode();
  toast(`Bienvenido a ${byCode(S.country).city}. Tienes ${fmt(S.money)} 💰`);
}
function qualityButtons(el) {
  el.innerHTML = '';
  for (const [k, v] of Object.entries(QUALITIES)) {
    const b = document.createElement('button'); b.textContent = (k === 'ultra' ? '💎 ' : '🎮 ') + 'Gráficos: ' + v.name;
    if (k === QK) b.classList.add('on');
    b.onclick = () => { if (k === QK) return; setQuality(k); if (S && $('#title').classList.contains('show') === false) save(); location.reload(); };
    el.appendChild(b);
  }
}
(function title() {
  qualityButtons($('#quality'));
  const saved = load();
  let female = false, skin = SKIN[0];
  const sk = $('#skins');
  SKIN.forEach((c, i) => { const b = document.createElement('button'); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.onclick = () => { skin = c; sk.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }; if (!i) b.classList.add('on'); sk.appendChild(b); });
  $('#gM').onclick = () => { female = false; $('#gM').classList.add('on'); $('#gF').classList.remove('on'); };
  $('#gF').onclick = () => { female = true; $('#gF').classList.add('on'); $('#gM').classList.remove('on'); };
  $('#newGame').onclick = () => { audioCtx(); if (saved && !confirm('Ya tienes una partida. ¿Empezar una nueva?')) return; start(newState(female, skin)); save(); };
  if (saved) { $('#continue').style.display = 'block'; $('#continue').textContent = `Continuar (${fmt(saved.money)} · ${byCode(saved.country).city})`; $('#continue').onclick = () => { audioCtx(); start(saved); }; }
  // fondo del título: Dubái de noche girando alrededor del Burj Khalifa
  S = newState(false, SKIN[0]); rebuildPlayer(); player.mesh.visible = false;
  buildCity('AE'); tod = 0.715; todTarget = 0.715; player.mode = 'title';
})();
