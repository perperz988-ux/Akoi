// @ts-nocheck
// Shotzper — an original cartoon battle royale.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import './style.css';

const V3 = THREE.Vector3;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const $ = (s) => document.querySelector(s);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ====================================================================== SAVE
const SAVE_KEY = 'shotzper_save_v1';
const save = Object.assign(
  { nick: '', bucks: 500, owned: ['rookie'], equipped: 'rookie', blackFriday: false, wins: 0, kills: 0, matches: 0, mode: 'br' },
  JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'),
);
const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

// ====================================================================== DATA
const RARITY = [
  { n: 'Common', css: '#9ca3af', hex: 0x9ca3af, m: 1 },
  { n: 'Uncommon', css: '#4ade80', hex: 0x4ade80, m: 1.08 },
  { n: 'Rare', css: '#38bdf8', hex: 0x38bdf8, m: 1.16 },
  { n: 'Epic', css: '#c084fc', hex: 0xc084fc, m: 1.25 },
  { n: 'Legendary', css: '#fbbf24', hex: 0xfbbf24, m: 1.35 },
];
const CARD_BG = ['#5b6170', '#2f7d45', '#1f5fa8', '#6b2fa8', '#b5781a'];

const SKINS = [
  { id: 'rookie', name: 'Rookie Ray', rarity: 0, price: 0, hat: 'hair', c: { skin: 0xffd2a8, hair: 0x6b3e1f, shirt: 0x3b82f6, pants: 0x334155, shoes: 0xffffff, accent: 0xfacc15 } },
  { id: 'mango', name: 'Mango Max', rarity: 1, price: 800, hat: 'cap', back: true, c: { skin: 0xc68642, hair: 0x1f1f1f, shirt: 0xff8a00, pants: 0x2d6a4f, shoes: 0x111111, accent: 0x22c55e } },
  { id: 'riff', name: 'Riff Rocket', rarity: 1, price: 800, hat: 'mohawk', c: { skin: 0xf1c27d, hair: 0xff2e88, shirt: 0x18181b, pants: 0x3f3f46, shoes: 0xff2e88, accent: 0xa3e635 } },
  { id: 'bubble', name: 'Bubble Bea', rarity: 2, price: 1200, hat: 'buns', c: { skin: 0xffe0c4, hair: 0xff5fa2, shirt: 0xffb3d9, pants: 0x7c3aed, shoes: 0xffffff, accent: 0x38bdf8 } },
  { id: 'frost', name: 'Frost Fang', rarity: 2, price: 1200, hat: 'beanie', c: { skin: 0xe8b88a, hair: 0xffffff, shirt: 0x7dd3fc, pants: 0x1e3a8a, shoes: 0xe0f2fe, accent: 0xffffff } },
  { id: 'pip', name: 'Pixel Pip', rarity: 3, price: 1500, hat: 'antenna', c: { skin: 0x8ef08e, hair: 0x14532d, shirt: 0x111827, pants: 0x111827, shoes: 0x22c55e, accent: 0x4ade80 } },
  { id: 'comet', name: 'Captain Comet', rarity: 3, price: 1500, hat: 'helmet', c: { skin: 0xd8a47f, hair: 0x222222, shirt: 0xf1f5f9, pants: 0xe2e8f0, shoes: 0xef4444, accent: 0xef4444 } },
  { id: 'shadow', name: 'Shadow Sprout', rarity: 3, price: 1800, hat: 'hood', c: { skin: 0x8d5524, hair: 0x000000, shirt: 0x3b0f7a, pants: 0x111111, shoes: 0x7c3aed, accent: 0xa855f7 } },
  { id: 'dino', name: 'Disco Dino', rarity: 4, price: 2000, hat: 'dino', c: { skin: 0xffd2a8, hair: 0x000000, shirt: 0x34d399, pants: 0xfde047, shoes: 0xec4899, accent: 0xf472b6 } },
  { id: 'grizz', name: 'Golden Grizz', rarity: 4, price: 2500, hat: 'crown', c: { skin: 0x9a6b3f, hair: 0x5a3a1a, shirt: 0xffc83d, pants: 0x7c4a1e, shoes: 0xffc83d, accent: 0xfff3b0 } },
  { id: 'jingles', name: 'Jolly Jingles', rarity: 4, price: 2000, hat: 'santa', xmas: true, c: { skin: 0xffd2a8, hair: 0xffffff, shirt: 0xdc2626, pants: 0x166534, shoes: 0x111111, accent: 0xffffff } },
];
const skinById = (id) => SKINS.find((s) => s.id === id) || SKINS[0];

const WEAPONS = {
  pickaxe: { name: 'Smashaxe', icon: '⛏️', melee: true, dmg: 20, rate: 0.42, range: 2.8 },
  pistol: { name: 'Pop Pistol', icon: '🔫', dmg: 23, rate: 0.22, mag: 12, reload: 1.2, spread: 0.022, range: 150, pellets: 1 },
  smg: { name: 'Buzz SMG', icon: '🐝', dmg: 15, rate: 0.075, mag: 28, reload: 1.8, spread: 0.05, range: 90, pellets: 1 },
  ar: { name: 'Blaster Rifle', icon: '💥', dmg: 30, rate: 0.13, mag: 30, reload: 2.1, spread: 0.028, range: 200, pellets: 1 },
  shotgun: { name: 'Boomstick', icon: '🧨', dmg: 11, rate: 0.9, mag: 5, reload: 2.4, spread: 0.11, range: 45, pellets: 9 },
  sniper: { name: 'Longshot', icon: '🔭', dmg: 100, rate: 1.4, mag: 1, reload: 2.3, spread: 0.002, range: 500, pellets: 1, scope: true },
};
const newWeapon = (type, rarity) => ({ type, rarity, ammo: WEAPONS[type].mag || 0 });
function rollRarity(bonus = 0) { const r = Math.random() + bonus; return r < 0.4 ? 0 : r < 0.68 ? 1 : r < 0.86 ? 2 : r < 0.96 ? 3 : 4; }
function rollWeapon(bonus = 0) {
  const t = [['pistol', 30], ['smg', 20], ['ar', 25], ['shotgun', 20], ['sniper', 7]];
  let x = Math.random() * 102, type = 'pistol';
  for (const [k, w] of t) { if (x < w) { type = k; break; } x -= w; }
  return newWeapon(type, Math.min(4, rollRarity(bonus)));
}

const BOT_A = ['Crispy', 'Wobbly', 'Turbo', 'Sneaky', 'Fuzzy', 'Mega', 'Salty', 'Cosmic', 'Noodle', 'Pixel', 'Bouncy', 'Spicy', 'Sleepy', 'Captain', 'Lil', 'Toasty', 'Jelly', 'Ninja', 'Disco', 'Cheesy'];
const BOT_B = ['Panda', 'Taco', 'Waffle', 'Rocket', 'Goose', 'Llama', 'Pickle', 'Muffin', 'Shark', 'Badger', 'Nugget', 'Yeti', 'Bean', 'Potato', 'Wizard', 'Otter', 'Burrito', 'Gecko'];
const botName = () => pick(BOT_A) + pick(BOT_B) + (Math.random() < 0.6 ? randi(1, 99) : '');

// ====================================================================== RENDERER
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1600);
const lobbyCam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = lobbyCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  lobbyCam.position.set(0, 1.35, innerWidth < innerHeight ? 9 : 6.2);
  lobbyCam.lookAt(0, 1.1, 0);
  lobbyCam.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ====================================================================== MATERIALS
const gradTex = (() => {
  const t = new THREE.DataTexture(new Uint8Array([105, 105, 105, 255, 185, 185, 185, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const toonCache = new Map();
function toon(color) {
  let m = toonCache.get(color);
  if (!m) { m = new THREE.MeshToonMaterial({ color, gradientMap: gradTex }); toonCache.set(color, m); }
  return m;
}
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x15102a, side: THREE.BackSide });
const VC_MAT = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradTex });
function mesh(parent, geo, color, x = 0, y = 0, z = 0, outline = true) {
  const m = new THREE.Mesh(geo, toon(color));
  m.position.set(x, y, z); m.castShadow = true; parent.add(m);
  if (outline) { const o = new THREE.Mesh(geo, OUTLINE); o.scale.setScalar(1.08); m.add(o); }
  return m;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  _m4.compose(new V3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new V3(sx, sy, sz));
  g.applyMatrix4(_m4);
  const col = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function merged(parts) { const m = new THREE.Mesh(mergeGeometries(parts), VC_MAT); m.castShadow = true; m.receiveShadow = true; return m; }

// ====================================================================== CHARACTERS
function buildHat(head, s) {
  const c = s.c;
  const cap = (r, color, theta, rx = 0, y = 0) => { const m = mesh(head, new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, theta), color, 0, y, 0); m.rotation.x = rx; return m; };
  const cone = (r, h, color, x, y, z, rx = 0, rz = 0) => { const m = mesh(head, new THREE.ConeGeometry(r, h, 10), color, x, y, z); m.rotation.set(rx, 0, rz); return m; };
  switch (s.hat) {
    case 'hair':
      cap(0.465, c.hair, Math.PI * 0.5, -0.35);
      cone(0.12, 0.3, c.hair, 0.08, 0.42, 0.22, 0.9, -0.3);
      break;
    case 'cap': {
      cap(0.462, c.hair, Math.PI * 0.45, -0.4);
      cap(0.475, c.accent, Math.PI * 0.36, -0.12);
      const b = mesh(head, new THREE.BoxGeometry(0.46, 0.045, 0.34), c.accent, 0, 0.2, s.back ? -0.42 : 0.42);
      b.rotation.x = s.back ? 0.15 : -0.15;
      break;
    }
    case 'mohawk':
      cap(0.452, 0x2b2b2b, Math.PI * 0.45, -0.3);
      for (let i = 0; i < 5; i++) cone(0.09, 0.36, c.hair, 0, 0.42 - Math.abs(i - 1.5) * 0.04, 0.26 - i * 0.14, -0.3 + i * 0.25);
      break;
    case 'buns':
      cap(0.465, c.hair, Math.PI * 0.52, -0.35);
      mesh(head, new THREE.SphereGeometry(0.17, 14, 10), c.hair, -0.3, 0.33, -0.05);
      mesh(head, new THREE.SphereGeometry(0.17, 14, 10), c.hair, 0.3, 0.33, -0.05);
      break;
    case 'beanie': {
      cap(0.478, c.shirt, Math.PI * 0.5, -0.12);
      const rim = mesh(head, new THREE.TorusGeometry(0.46, 0.07, 8, 24), c.accent, 0, 0.1, -0.05); rim.rotation.x = Math.PI / 2 - 0.12;
      mesh(head, new THREE.SphereGeometry(0.12, 12, 10), c.accent, 0, 0.52, -0.06);
      break;
    }
    case 'santa': {
      cap(0.462, c.hair, Math.PI * 0.45, -0.45);
      cone(0.45, 0.8, c.shirt, 0, 0.52, -0.12, -0.45);
      mesh(head, new THREE.SphereGeometry(0.12, 12, 10), c.accent, 0, 0.82, -0.48);
      const rim = mesh(head, new THREE.TorusGeometry(0.44, 0.09, 8, 24), c.accent, 0, 0.18, -0.02); rim.rotation.x = Math.PI / 2 - 0.2;
      // little holly badge
      mesh(head, new THREE.SphereGeometry(0.05, 8, 6), 0xdc2626, 0.22, 0.28, 0.32, false);
      mesh(head, new THREE.SphereGeometry(0.05, 8, 6), 0x16a34a, 0.29, 0.3, 0.28, false);
      break;
    }
    case 'antenna':
      for (const sx of [-1, 1]) {
        const a = mesh(head, new THREE.CylinderGeometry(0.025, 0.025, 0.4, 6), c.hair, sx * 0.18, 0.55, 0, false); a.rotation.z = -sx * 0.35;
        mesh(head, new THREE.SphereGeometry(0.08, 10, 8), c.accent, sx * 0.26, 0.75, 0);
      }
      break;
    case 'helmet': {
      cap(0.52, c.shirt, Math.PI * 0.55, -0.25);
      for (const sx of [-1, 1]) { const e = mesh(head, new THREE.CylinderGeometry(0.14, 0.14, 0.1, 14), c.accent, sx * 0.5, 0, 0); e.rotation.z = Math.PI / 2; }
      const fin = mesh(head, new THREE.BoxGeometry(0.06, 0.18, 0.5), c.accent, 0, 0.5, -0.05);
      fin.rotation.x = -0.25;
      break;
    }
    case 'hood':
    case 'dino': {
      cap(0.52, c.shirt, Math.PI * 0.62, -0.62);
      if (s.hat === 'dino') {
        for (let i = 0; i < 4; i++) cone(0.08, 0.26, c.accent, 0, 0.5 - i * 0.1, 0.05 - i * 0.17, -0.3 - i * 0.35);
        for (const sx of [-1, 1]) { mesh(head, new THREE.SphereGeometry(0.1, 10, 8), 0xffffff, sx * 0.2, 0.5, 0.2); mesh(head, new THREE.SphereGeometry(0.05, 8, 6), 0x111111, sx * 0.2, 0.52, 0.29, false); }
      }
      break;
    }
    case 'crown': {
      cap(0.465, c.hair, Math.PI * 0.5, -0.35);
      mesh(head, new THREE.CylinderGeometry(0.3, 0.27, 0.16, 10), c.shirt, 0, 0.47, -0.04);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; cone(0.07, 0.2, c.shirt, Math.sin(a) * 0.27, 0.62, Math.cos(a) * 0.27 - 0.04); }
      mesh(head, new THREE.SphereGeometry(0.06, 8, 6), 0xe11d48, 0, 0.48, 0.27, false);
      // little bear ears
      mesh(head, new THREE.SphereGeometry(0.13, 10, 8), c.hair, -0.34, 0.32, -0.05);
      mesh(head, new THREE.SphereGeometry(0.13, 10, 8), c.hair, 0.34, 0.32, -0.05);
      break;
    }
  }
}

function buildCharacter(skin) {
  const c = skin.c;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const limb = (x, y, r, len, color, end, endColor) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); body.add(pivot);
    mesh(pivot, new THREE.CapsuleGeometry(r, len, 4, 10), color, 0, -len / 2 - r * 0.3, 0);
    let tip;
    if (end === 'shoe') tip = mesh(pivot, new THREE.BoxGeometry(0.24, 0.14, 0.36), endColor, 0, -len - r - 0.04, 0.06);
    else tip = mesh(pivot, new THREE.SphereGeometry(0.12, 12, 10), endColor, 0, -len - r * 0.4, 0);
    return { pivot, tip };
  };
  const legL = limb(-0.16, 0.66, 0.13, 0.34, c.pants, 'shoe', c.shoes);
  const legR = limb(0.16, 0.66, 0.13, 0.34, c.pants, 'shoe', c.shoes);
  const torso = mesh(body, new THREE.CapsuleGeometry(0.32, 0.3, 6, 14), c.shirt, 0, 1.02, 0);
  torso.scale.z = 0.85;
  const belt = mesh(body, new THREE.CylinderGeometry(0.335, 0.335, 0.1, 18), c.accent, 0, 0.86, 0, false); belt.scale.z = 0.85;
  const emb = mesh(body, new THREE.SphereGeometry(0.09, 12, 8), c.accent, 0, 1.15, 0.27, false); emb.scale.z = 0.4;
  if (skin.xmas) { for (let i = 0; i < 3; i++) mesh(body, new THREE.SphereGeometry(0.04, 8, 6), 0xfacc15, 0, 1.0 + i * 0.13 - 0.12, 0.275, false); }
  mesh(body, new THREE.BoxGeometry(0.42, 0.46, 0.2), c.accent, 0, 1.06, -0.33); // back bling
  const armL = limb(-0.42, 1.32, 0.1, 0.32, c.shirt, 'hand', c.skin);
  const armR = limb(0.42, 1.32, 0.1, 0.32, c.shirt, 'hand', c.skin);
  armL.pivot.rotation.z = -0.12; armR.pivot.rotation.z = 0.12;

  const head = new THREE.Group(); head.position.set(0, 1.75, 0); body.add(head);
  mesh(head, new THREE.SphereGeometry(0.44, 24, 18), c.skin);
  for (const sx of [-1, 1]) {
    const eye = mesh(head, new THREE.SphereGeometry(0.11, 14, 10), 0xffffff, sx * 0.15, 0.04, 0.36, false); eye.scale.set(0.9, 1.2, 0.6);
    mesh(head, new THREE.SphereGeometry(0.058, 10, 8), 0x111122, sx * 0.15, 0.03, 0.42, false);
    mesh(head, new THREE.SphereGeometry(0.02, 6, 4), 0xffffff, sx * 0.13, 0.07, 0.465, false);
    const brow = mesh(head, new THREE.BoxGeometry(0.13, 0.035, 0.03), s_dark(c.hair), sx * 0.15, 0.2, 0.39, false); brow.rotation.z = sx * 0.15;
    const ch = mesh(head, new THREE.SphereGeometry(0.06, 8, 6), 0xff8fa3, sx * 0.27, -0.1, 0.33, false); ch.scale.z = 0.3;
  }
  const mouth = mesh(head, new THREE.TorusGeometry(0.08, 0.02, 6, 12, Math.PI), 0x7a1f2b, 0, -0.13, 0.41, false); mouth.rotation.z = Math.PI;
  buildHat(head, skin);

  const holder = new THREE.Group(); holder.position.set(0, -0.44, 0.02); holder.rotation.x = Math.PI / 2; armR.pivot.add(holder);

  const glider = new THREE.Group(); glider.position.y = 3.0; glider.visible = false; root.add(glider);
  mesh(glider, new THREE.BoxGeometry(3.0, 0.1, 1.3), c.accent, 0, 0, 0);
  mesh(glider, new THREE.BoxGeometry(3.0, 0.14, 0.2), c.shirt, 0, 0.02, 0.6);
  for (const sx of [-1, 1]) { const l = mesh(glider, new THREE.CylinderGeometry(0.015, 0.015, 1.8, 4), 0x222222, sx * 0.9, -0.85, 0, false); l.rotation.z = sx * 0.55; }

  return { root, body, head, legL: legL.pivot, legR: legR.pivot, armL: armL.pivot, armR: armR.pivot, holder, glider };
}
function s_dark(hex) { const c = new THREE.Color(hex); c.multiplyScalar(0.6); return c.getHex(); }

function gunModel(type, rc, accent = 0x9ca3af) {
  const g = new THREE.Group();
  const dark = 0x2b2f3a, mid = 0x4b5563, wood = 0x9a6233;
  const box = (w, h, d, col, x, y, z) => mesh(g, new THREE.BoxGeometry(w, h, d), col, x, y, z, false);
  const cyl = (r, len, col, x, y, z) => { const m = mesh(g, new THREE.CylinderGeometry(r, r, len, 8), col, x, y, z, false); m.rotation.x = Math.PI / 2; return m; };
  let tip = 0.4;
  switch (type) {
    case 'pickaxe': {
      cyl(0.035, 1.0, wood, 0, 0, 0.3);
      box(0.08, 0.12, 0.12, accent, 0, 0, 0.78);
      const a = mesh(g, new THREE.ConeGeometry(0.07, 0.45, 8), accent, 0, 0.26, 0.78, false);
      const b = mesh(g, new THREE.ConeGeometry(0.07, 0.3, 8), accent, 0, -0.2, 0.78, false); b.rotation.x = Math.PI;
      tip = 0.8; break;
    }
    case 'pistol': box(0.1, 0.15, 0.4, dark, 0, 0.04, 0.12); box(0.09, 0.22, 0.12, mid, 0, -0.1, -0.02); box(0.105, 0.04, 0.3, rc, 0, 0.12, 0.12); tip = 0.34; break;
    case 'smg': box(0.12, 0.17, 0.55, dark, 0, 0.04, 0.15); box(0.08, 0.28, 0.1, mid, 0, -0.16, 0.18); cyl(0.035, 0.2, mid, 0, 0.06, 0.5); box(0.125, 0.05, 0.4, rc, 0, 0.13, 0.12); tip = 0.6; break;
    case 'ar': box(0.12, 0.18, 0.8, dark, 0, 0.04, 0.2); box(0.08, 0.26, 0.12, mid, 0, -0.16, 0.25); box(0.1, 0.16, 0.3, mid, 0, 0.0, -0.3); cyl(0.035, 0.3, mid, 0, 0.07, 0.72); box(0.125, 0.05, 0.6, rc, 0, 0.14, 0.2); box(0.06, 0.08, 0.2, 0x111111, 0, 0.18, 0.15); tip = 0.86; break;
    case 'shotgun': box(0.13, 0.17, 0.6, wood, 0, 0, 0.05); cyl(0.045, 0.7, dark, -0.04, 0.09, 0.5); cyl(0.045, 0.7, dark, 0.04, 0.09, 0.5); box(0.14, 0.05, 0.3, rc, 0, -0.08, 0.4); tip = 0.85; break;
    case 'sniper': box(0.12, 0.18, 0.9, dark, 0, 0, 0.1); cyl(0.03, 0.8, mid, 0, 0.05, 0.9); cyl(0.06, 0.35, 0x111111, 0, 0.2, 0.15); box(0.125, 0.05, 0.6, rc, 0, -0.06, 0.1); tip = 1.3; break;
  }
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.06, tip); g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

function makeTag(text, color = '#ffffff') {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const x = cv.getContext('2d');
  x.font = 'italic 900 50px Trebuchet MS, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 10; x.strokeStyle = 'rgba(0,0,0,.85)'; x.strokeText(text, 256, 48);
  x.fillStyle = color; x.fillText(text, 256, 48);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
  s.scale.set(2.6, 0.49, 1); s.position.y = 2.85; s.renderOrder = 5;
  return s;
}

// shared character animation
function animateChar(m, st, dt) {
  // st: {state, speed, t, aimPitch, holding, swing, emote, onGround}
  const s = st;
  m.body.rotation.x = 0; m.body.position.y = 0;
  m.glider.visible = s.state === 'glide';
  if (s.state === 'sky') {
    m.body.rotation.x = 1.25; m.body.position.y = 1.0;
    m.armL.rotation.set(0, 0, -2.2); m.armR.rotation.set(0, 0, 2.2);
    m.legL.rotation.set(0.3, 0, -0.35); m.legR.rotation.set(0.3, 0, 0.35);
    return;
  }
  if (s.state === 'glide') {
    m.armL.rotation.set(0, 0, -2.75); m.armR.rotation.set(0, 0, 2.75);
    m.legL.rotation.set(0.25, 0, 0); m.legR.rotation.set(-0.15, 0, 0);
    return;
  }
  const k = Math.min(1, s.speed / 6);
  const sw = Math.sin(s.t) * 0.9 * k;
  m.legL.rotation.set(sw, 0, 0); m.legR.rotation.set(-sw, 0, 0);
  m.body.position.y = Math.abs(Math.cos(s.t)) * 0.06 * k + Math.sin(performance.now() * 0.003) * 0.012;
  if (!s.onGround) { m.legL.rotation.x = -0.6; m.legR.rotation.x = 0.3; }
  if (s.emote) {
    const w = Math.sin(performance.now() * 0.012);
    m.armL.rotation.set(0, 0, -2.6 - w * 0.3); m.armR.rotation.set(0, 0, 2.6 + w * 0.3);
    m.body.position.y = Math.abs(Math.sin(performance.now() * 0.008)) * 0.25;
    return;
  }
  if (s.holding === 'none') {
    m.armL.rotation.set(-sw * 0.8, 0, -0.15); m.armR.rotation.set(sw * 0.8, 0, 0.15);
  } else if (s.holding === 'pickaxe') {
    const sv = s.swing > 0 ? Math.sin((1 - s.swing / 0.3) * Math.PI) : 0;
    m.armR.rotation.set(-0.9 - sv * 1.6 + 0.6 * sv, 0, 0.1);
    m.armL.rotation.set(-sw * 0.8, 0, -0.15);
  } else {
    const p = -Math.PI / 2 - s.aimPitch;
    m.armR.rotation.set(p, 0, 0.05);
    m.armL.rotation.set(p + 0.1, 0, -0.55);
  }
}

// ====================================================================== AUDIO
let AC = null;
function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
let noiseBuf = null;
function sfxNoise(dur, freq, vol, q = 1) {
  const a = ac(); if (!a || vol < 0.01) return;
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * 0.6, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(); s.buffer = noiseBuf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
  const g = a.createGain(); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  s.connect(f); f.connect(g); g.connect(a.destination); s.start(); s.stop(a.currentTime + dur);
}
function sfxTone(freq, dur, type = 'square', vol = 0.1, slide = 0) {
  const a = ac(); if (!a || vol < 0.01) return;
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), a.currentTime + dur);
  const g = a.createGain(); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + dur);
}
const SFX = {
  shot(type, vol) {
    if (type === 'shotgun') sfxNoise(0.35, 1400, 0.5 * vol);
    else if (type === 'sniper') { sfxNoise(0.5, 2200, 0.55 * vol); sfxTone(180, 0.3, 'sawtooth', 0.08 * vol, -120); }
    else if (type === 'smg') sfxNoise(0.08, 3000, 0.25 * vol);
    else if (type === 'ar') sfxNoise(0.12, 2400, 0.32 * vol);
    else sfxNoise(0.12, 3200, 0.3 * vol);
  },
  swing() { sfxNoise(0.12, 900, 0.15); },
  thunk() { sfxTone(160, 0.1, 'square', 0.12, -80); },
  hit(head) { sfxTone(head ? 1500 : 900, 0.07, 'square', 0.08); },
  kill() { sfxTone(660, 0.12, 'square', 0.1); setTimeout(() => sfxTone(990, 0.2, 'square', 0.1), 110); },
  hurt() { sfxTone(200, 0.15, 'sawtooth', 0.12, -100); },
  pickup() { sfxTone(520, 0.08, 'triangle', 0.15); setTimeout(() => sfxTone(780, 0.1, 'triangle', 0.15), 70); },
  chest() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => sfxTone(f, 0.18, 'triangle', 0.14), i * 80)); },
  build() { sfxTone(300, 0.08, 'square', 0.1, 200); sfxNoise(0.08, 1200, 0.15); },
  reload() { sfxTone(400, 0.05, 'square', 0.06); setTimeout(() => sfxTone(600, 0.05, 'square', 0.06), 150); },
  coin() { [988, 1319, 1568, 1976].forEach((f, i) => setTimeout(() => sfxTone(f, 0.15, 'square', 0.07), i * 70)); },
  win() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => setTimeout(() => sfxTone(f, 0.25, 'triangle', 0.15), i * 140)); },
};

// ====================================================================== UI HELPERS
function toast(msg) {
  const d = document.createElement('div'); d.innerHTML = msg; $('#toast').appendChild(d);
  setTimeout(() => d.remove(), 2600);
}
function showModal(html, buttons = [{ label: 'OK' }]) {
  const m = $('#modal');
  m.innerHTML = `<div class="mbox">${html}<div class="btns"></div></div>`;
  const bw = m.querySelector('.btns');
  for (const b of buttons) {
    const el = document.createElement('button'); el.textContent = b.label; if (b.alt) el.className = 'alt';
    el.onclick = () => { if (b.onClick && b.onClick() === false) return; hideModal(); };
    bw.appendChild(el);
  }
  m.classList.remove('hidden');
}
const hideModal = () => $('#modal').classList.add('hidden');
const fmt = (n) => Math.floor(n).toLocaleString('en-US');

// ====================================================================== LOBBY
let screen = 'lobby';
const lobby = { scene: new THREE.Scene(), char: null, model: null, t: 0, tab: 'play', filter: '' };
(() => {
  const s = lobby.scene;
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
  const x = cv.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#1b1446'); g.addColorStop(0.55, '#4b37c9'); g.addColorStop(1, '#ff8ad8');
  x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const bg = new THREE.CanvasTexture(cv); bg.colorSpace = THREE.SRGBColorSpace; s.background = bg;
  s.add(new THREE.HemisphereLight(0xffffff, 0x6b4bd6, 1.4));
  const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(3, 6, 5); d.castShadow = true; d.shadow.mapSize.set(1024, 1024); s.add(d);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 40), toon(0x2a1f73)); plat.position.y = -0.15; plat.receiveShadow = true; s.add(plat);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.06, 8, 50), new THREE.MeshBasicMaterial({ color: 0x5ee7ff })); ring.rotation.x = Math.PI / 2; s.add(ring);
  lobby.floaters = [];
  for (let i = 0; i < 26; i++) {
    const geo = pick([new THREE.IcosahedronGeometry(0.25, 0), new THREE.OctahedronGeometry(0.25), new THREE.TorusGeometry(0.2, 0.08, 6, 12)]);
    const m = new THREE.Mesh(geo, toon(pick([0xffe14d, 0x5ee7ff, 0xff5fa2, 0x9b8cff, 0x4ade80])));
    const a = rand(0, Math.PI * 2), r = rand(3.5, 8);
    m.position.set(Math.cos(a) * r, rand(-1, 5), -Math.abs(Math.sin(a) * r) - 1);
    m.userData.spin = rand(0.3, 1.2); s.add(m); lobby.floaters.push(m);
  }
})();
function setLobbyChar() {
  if (lobby.model) lobby.scene.remove(lobby.model.root);
  lobby.model = buildCharacter(skinById(save.equipped));
  const g = gunModel('pickaxe', 0, skinById(save.equipped).c.accent); lobby.model.holder.add(g);
  lobby.model.root.traverse((o) => (o.castShadow = true));
  lobby.scene.add(lobby.model.root);
  lobby.emoteT = 0;
}
function updateLobby(dt) {
  lobby.t += dt;
  if (lobby.model) {
    const m = lobby.model;
    m.root.rotation.y = Math.sin(lobby.t * 0.4) * 0.5;
    lobby.emoteT -= dt;
    if (lobby.emoteT < -7) lobby.emoteT = 2.2;
    animateChar(m, { state: 'ground', speed: 0, t: 0, aimPitch: 0, holding: 'pickaxe', swing: 0, emote: lobby.emoteT > 0, onGround: true }, dt);
  }
  for (const f of lobby.floaters) { f.rotation.x += dt * f.userData.spin; f.rotation.y += dt * f.userData.spin * 0.7; f.position.y += Math.sin(lobby.t + f.position.x) * dt * 0.15; }
}

// skin thumbnails for shop cards
const thumbs = {};
function makeThumbs() {
  const W = 220, H = 260;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.setPixelRatio(1);
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x6b4bd6, 1.5));
  const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(3, 5, 6); sc.add(d);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50); cam.position.set(0, 1.25, 6.2); cam.lookAt(0, 1.15, 0);
  for (const s of SKINS) {
    const m = buildCharacter(s); m.root.rotation.y = 0.35;
    m.armL.rotation.z = -0.35; m.armR.rotation.z = 0.35;
    sc.add(m.root); r.render(sc, cam); thumbs[s.id] = r.domElement.toDataURL(); sc.remove(m.root);
  }
  r.dispose(); r.forceContextLoss();
}

function priceOf(s) { return save.blackFriday ? 0 : s.price; }
function refreshTopbar() {
  $('#bucks').textContent = '🪙 ' + fmt(save.bucks) + ' Shotz Bucks';
  $('#nickTxt').textContent = save.nick || 'Player';
  $('#lobbyName').textContent = save.nick || 'Player';
  $('#stats').innerHTML = `🏆 Wins: ${save.wins} &nbsp; ☠ Elims: ${save.kills} &nbsp; 🎮 Matches: ${save.matches}`;
  $('#bfBanner').classList.toggle('hidden', !save.blackFriday);
  document.querySelectorAll('.mode').forEach((el) => el.classList.toggle('sel', el.dataset.mode === save.mode));
}
function cardHTML(s, locker) {
  const owned = save.owned.includes(s.id), eq = save.equipped === s.id;
  let price = '';
  if (!locker) {
    if (owned) price = '<span class="free">OWNED</span>';
    else if (save.blackFriday) price = `<s>🪙 ${fmt(s.price)}</s><span class="free">FREE</span>`;
    else price = `🪙 ${fmt(s.price)}`;
  }
  const btn = eq ? '<button class="equipped" disabled>EQUIPPED</button>' : owned ? `<button class="owned" data-eq="${s.id}">EQUIP</button>` : `<button data-buy="${s.id}">${priceOf(s) === 0 ? 'GET FREE' : 'BUY'}</button>`;
  return `<div class="card ${s.xmas ? 'xmas' : ''}" style="background:${CARD_BG[s.rarity]}">
    <div class="img" style="background-image:url(${thumbs[s.id]})"></div>
    <div class="info"><div class="nm">${s.name}${s.xmas ? ' 🎄' : ''}</div><div class="rar" style="color:${RARITY[s.rarity].css}">${RARITY[s.rarity].n} outfit</div>
    ${price ? `<div class="price">${price}</div>` : ''}${btn}</div></div>`;
}
function renderShop() {
  const f = lobby.filter.toLowerCase();
  const list = SKINS.filter((s) => s.price > 0 && (!f || s.name.toLowerCase().includes(f) || RARITY[s.rarity].n.toLowerCase().includes(f)));
  $('#shopFilter').innerHTML = f ? `Results for “${esc(lobby.filter)}” · <a href="#" id="clrF" style="color:#ffe14d">clear</a>` : '';
  $('#shopGrid').innerHTML = list.length ? list.map((s) => cardHTML(s)).join('') : '<p style="font-weight:800">No items found. Try another search!</p>';
  const c = $('#clrF'); if (c) c.onclick = (e) => { e.preventDefault(); lobby.filter = ''; renderShop(); };
  $('#lockerGrid').innerHTML = SKINS.filter((s) => save.owned.includes(s.id)).map((s) => cardHTML(s, true)).join('');
}
function onCardClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.eq) { save.equipped = b.dataset.eq; persist(); setLobbyChar(); renderShop(); toast('Equipped ' + skinById(b.dataset.eq).name + '!'); }
  if (b.dataset.buy) {
    const s = skinById(b.dataset.buy), p = priceOf(s);
    if (save.bucks < p) { toast('Not enough Shotz Bucks! 🪙'); return; }
    save.bucks -= p; save.owned.push(s.id); save.equipped = s.id; persist();
    SFX.coin(); setLobbyChar(); renderShop(); refreshTopbar();
    toast(`${p === 0 ? '🖤 Got for FREE' : 'Bought'}: <b>${s.name}</b>! (equipped)`);
  }
}
$('#shopGrid').addEventListener('click', onCardClick);
$('#lockerGrid').addEventListener('click', onCardClick);

function setTab(t) {
  lobby.tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.id === 'tab-' + t));
  $('#lobbyName').style.display = t === 'play' ? '' : 'none';
  if (t !== 'play') renderShop();
}
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
document.querySelectorAll('.mode').forEach((el) => (el.onclick = () => { save.mode = el.dataset.mode; persist(); refreshTopbar(); }));

// ---- search box + secret codes
$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('#search').value.trim();
  const code = raw.toUpperCase().replace(/[\s_]+/g, '-');
  const flat = code.replace(/-/g, '');
  $('#search').value = ''; $('#search').blur();
  if (!raw) return;
  if (flat === 'BLACKFRIDAY') return redeemBlackFriday();
  if (flat === 'VBUCKS') return redeemBucks();
  if (flat === 'MERRYCHRISTMAS') return redeemChristmas();
  lobby.filter = raw; setTab('shop');
});
function redeemBlackFriday() {
  SFX.coin();
  showModal(`<h3>🎟️ COUPON FOUND!</h3>
    <div class="coupon"><div class="bf">BLACK FRIDAY</div><div class="off">100% OFF</div><div>EVERYTHING IN THE ITEM SHOP</div><div class="code">BLACK-FRIDAY</div></div>
    <p>${save.blackFriday ? 'This coupon is already active — the whole shop is free!' : 'Apply it and every outfit in the shop becomes FREE!'}</p>`,
    [{ label: save.blackFriday ? 'GO TO SHOP' : 'APPLY COUPON', onClick: () => { save.blackFriday = true; persist(); refreshTopbar(); setTab('shop'); toast('🖤 Black Friday coupon applied — shop is FREE!'); } }, { label: 'Close', alt: true }]);
}
function redeemBucks() {
  save.bucks += 1000; persist(); refreshTopbar(); SFX.coin();
  showModal(`<h3>FREE SHOTZ BUCKS!</h3><div class="coinburst">+1,000 🪙</div><p>New balance: <b>${fmt(save.bucks)}</b> Shotz Bucks</p>`, [{ label: 'AWESOME!' }]);
}
function redeemChristmas() {
  const s = skinById('jingles');
  const had = save.owned.includes(s.id);
  if (!had) { save.owned.push(s.id); save.equipped = s.id; persist(); setLobbyChar(); renderShop(); }
  SFX.win();
  showModal(`<h3>🎄 MERRY CHRISTMAS! 🎁</h3><div class="gift-img" style="background-image:url(${thumbs[s.id]})"></div>
    <p>${had ? `You already own <b>${s.name}</b>. Happy holidays!` : `You unlocked the <b style="color:#fbbf24">Legendary</b> outfit <b>${s.name}</b> from the shop for FREE! It's equipped now.`}</p>`,
    [{ label: 'HO HO HO!' }]);
}

function askNick(first) {
  showModal(`<h3>${first ? 'WELCOME TO SHOTZPER!' : 'CHANGE NICKNAME'}</h3><p>Choose your nickname. It shows in the lobby, above your health bar and in the elimination feed.</p>
    <input id="nickIn" maxlength="16" value="${esc(save.nick)}" placeholder="Your nickname" />`,
    [{ label: 'SAVE', onClick: () => {
      const v = $('#nickIn').value.trim().replace(/[^\w\- .]/g, '').slice(0, 16);
      if (!v) { $('#nickIn').style.borderColor = '#ef4444'; return false; }
      save.nick = v; persist(); refreshTopbar(); return true;
    } }]);
  setTimeout(() => { const i = $('#nickIn'); if (i) { i.focus(); i.onkeydown = (e) => { if (e.key === 'Enter') $('#modal .btns button').click(); }; } }, 50);
}
$('#nickBtn').onclick = () => askNick(false);
$('#playBtn').onclick = () => { ac(); startMatch(save.mode); };

// ====================================================================== MATCH / WORLD
const ISLAND_R = 340;
const POIS = [
  { n: 'Pickle Plaza', x: 0, z: 0, big: true },
  { n: 'Sundae Shores', x: 205, z: -160 },
  { n: 'Rumble Ranch', x: -200, z: -165 },
  { n: 'Gizmo Grove', x: -245, z: 55 },
  { n: 'Bonkers Bay', x: 200, z: 175 },
  { n: 'Taco Towers', x: 40, z: 240 },
  { n: 'Wobble Woods', x: -40, z: -245 },
  { n: 'Snowcone Summit', x: 265, z: 15 },
  { n: 'Jellybean Junction', x: -160, z: 215 },
];
let G = null;
const STORM_PHASES = [
  { wait: 75, shrink: 35, r: 220, dmg: 1 },
  { wait: 35, shrink: 28, r: 130, dmg: 2 },
  { wait: 30, shrink: 22, r: 70, dmg: 4 },
  { wait: 22, shrink: 18, r: 32, dmg: 6 },
  { wait: 16, shrink: 15, r: 10, dmg: 8 },
  { wait: 10, shrink: 20, r: 0, dmg: 10 },
];

function addObj(kind, hp, meshes, boxes, extra = {}) {
  const obj = Object.assign({ kind, hp, maxHp: hp, meshes, boxes: [] }, extra);
  for (const b of boxes) { const e = { box: b, obj }; obj.boxes.push(e); G.colliders.push(e); }
  for (const m of meshes) G.scene.add(m);
  return obj;
}
function removeObj(obj) {
  for (const m of obj.meshes) { G.scene.remove(m); m.geometry && m.geometry.dispose(); }
  const set = new Set(obj.boxes);
  G.colliders = G.colliders.filter((e) => !set.has(e));
  obj.dead = true;
}
const box3 = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(new V3(Math.min(x0, x1), y0, Math.min(z0, z1)), new V3(Math.max(x0, x1), y1, Math.max(z0, z1)));

function buildWorld() {
  const R = mulberry32(1337);
  const rr = (a, b) => a + R() * (b - a);
  const s = G.scene;
  G.sky = makeSky(); s.add(G.sky);
  s.fog = new THREE.Fog(0xc4ebff, 150, 640);
  s.add(new THREE.HemisphereLight(0xffffff, 0x5a8a3a, 1.25));
  const sun = new THREE.DirectionalLight(0xfff3dd, 2.0);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -60; sc.right = sc.top = 60; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0008;
  s.add(sun, sun.target); G.sun = sun;

  const wgeo = new THREE.PlaneGeometry(2400, 2400, 160, 160); wgeo.rotateX(-Math.PI / 2);
  const wmat = new THREE.MeshToonMaterial({ color: 0x2fa3e6, gradientMap: gradTex });
  G.waterU = { value: 0 };
  wmat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.waterU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n transformed.y += sin(position.x * 0.05 + uTime * 1.3) * 0.22 + cos(position.z * 0.06 + uTime * 0.9) * 0.2;');
  };
  const water = new THREE.Mesh(wgeo, wmat); water.position.y = -0.6; s.add(water);
  const deep = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), toon(0x1f7fc4)); deep.rotation.x = -Math.PI / 2; deep.position.y = -0.9; s.add(deep);
  G.foam = new THREE.Mesh(new THREE.RingGeometry(ISLAND_R + 21, ISLAND_R + 27, 120), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
  G.foam.rotation.x = -Math.PI / 2; G.foam.position.y = -0.12; s.add(G.foam);
  {
    const n = isTouch ? 2500 : 7000;
    const gg = new THREE.ConeGeometry(0.1, 0.55, 3); gg.translate(0, 0.27, 0);
    const im = new THREE.InstancedMesh(gg, toon(0xffffff), n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    const greens = [0x4fae3c, 0x5cc04a, 0x6bd157, 0x3f9a33];
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (ISLAND_R - 4), sc = 0.7 + R() * 0.8;
      q.setFromAxisAngle(new V3(0, 1, 0), R() * 6.28);
      m4.compose(new V3(Math.cos(a) * d, 0, Math.sin(a) * d), q, new V3(sc, sc * (0.8 + R() * 0.6), sc));
      im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex(greens[i % 4]));
    }
    s.add(im);
  }
  const sand = new THREE.Mesh(new THREE.CircleGeometry(ISLAND_R + 22, 72), toon(0xf3dfa2)); sand.rotation.x = -Math.PI / 2; sand.position.y = -0.05; s.add(sand);
  const grass = new THREE.Mesh(new THREE.CircleGeometry(ISLAND_R, 72), toon(0x6cc551)); grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; s.add(grass);
  const patchParts = [];
  for (let i = 0; i < 60; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (ISLAND_R - 40);
    patchParts.push(part(new THREE.CircleGeometry(rr(6, 24), 18), pick([0x5db544, 0x7ed35e, 0x58a93f, 0x8ad468]), Math.cos(a) * d, 0.02 + i * 0.0003, Math.sin(a) * d, -Math.PI / 2));
  }
  const patches = merged(patchParts); patches.castShadow = false; s.add(patches);
  // flowers
  const fl = [];
  for (let i = 0; i < 260; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (ISLAND_R - 10);
    fl.push(part(new THREE.SphereGeometry(0.18, 5, 4), pick([0xffffff, 0xffe14d, 0xff5fa2, 0x9b8cff]), Math.cos(a) * d, 0.15, Math.sin(a) * d));
  }
  const flowers = merged(fl); flowers.castShadow = false; s.add(flowers);

  const houseRects = [];
  const okSpot = (x, z, r) => houseRects.every((h) => x < h.x0 - r || x > h.x1 + r || z < h.z0 - r || z > h.z1 + r);
  // ----- houses
  const pastel = [0xffd6e0, 0xfff1b8, 0xc8f7dc, 0xcfe7ff, 0xe6d4ff, 0xffe0c2, 0xffffff];
  const roofs = [0xe74c3c, 0x3b82f6, 0x8b5cf6, 0x10b981, 0xf97316, 0xec4899];
  for (const poi of POIS) {
    const n = poi.big ? 8 : 5;
    let placed = 0, tries = 0;
    while (placed < n && tries++ < 80) {
      const w = Math.round(rr(7, 12)), d = Math.round(rr(7, 12));
      const cx = poi.x + rr(-38, 38), cz = poi.z + rr(-38, 38);
      if (Math.hypot(cx, cz) > ISLAND_R - 20) continue;
      if (!okSpot(cx, cz, Math.max(w, d) / 2 + 4)) continue;
      const rect = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 };
      houseRects.push(rect);
      makeHouse(cx, cz, w, d, Math.floor(R() * 4), pick(pastel), pick(roofs), R);
      placed++;
    }
  }
  G.houseRects = houseRects;
  // ----- trees & rocks
  for (let i = 0; i < 170; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (ISLAND_R - 12);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!okSpot(x, z, 3)) continue;
    makeTree(x, z, rr(0.85, 1.35), R() < 0.3);
  }
  for (let i = 0; i < 55; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (ISLAND_R - 12);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!okSpot(x, z, 3)) continue;
    makeRock(x, z, rr(0.8, 2.0), rr(0.6, 1.5), rr(0.8, 2.0));
  }
  // clouds
  for (let i = 0; i < 26; i++) {
    const p = [];
    for (let k = 0; k < 5; k++) p.push(part(new THREE.IcosahedronGeometry(rr(6, 12), 1), 0xffffff, rr(-14, 14), rr(-2, 3), rr(-6, 6)));
    const c = merged(p); c.castShadow = false; c.receiveShadow = false;
    c.position.set(rr(-450, 450), rr(100, 140), rr(-450, 450)); s.add(c);
  }
  // floor loot
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (ISLAND_R - 20);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    spawnLoot(x, z, Math.random() < 0.6 ? { kind: 'weapon', w: rollWeapon() } : randomConsumable());
  }
  for (const poi of POIS) for (let i = 0; i < 9; i++) {
    const x = poi.x + rand(-45, 45), z = poi.z + rand(-45, 45);
    if (!okSpot(x, z, 0.8)) continue;
    spawnLoot(x, z, Math.random() < 0.7 ? { kind: 'weapon', w: rollWeapon() } : randomConsumable());
  }
  // storm
  const scv = document.createElement('canvas'); scv.width = 128; scv.height = 256;
  const sx = scv.getContext('2d'); sx.fillStyle = '#8a35f0'; sx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 40; i++) { sx.fillStyle = `rgba(${200 + Math.random() * 55},${150 + Math.random() * 80},255,${0.15 + Math.random() * 0.35})`; sx.fillRect(Math.random() * 128, Math.random() * 256, 2 + Math.random() * 6, 30 + Math.random() * 120); }
  G.stormTex = new THREE.CanvasTexture(scv); G.stormTex.wrapS = G.stormTex.wrapT = THREE.RepeatWrapping; G.stormTex.repeat.set(36, 2);
  G.stormTex.colorSpace = THREE.SRGBColorSpace;
  const stormMat = new THREE.MeshBasicMaterial({ map: G.stormTex, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, fog: false });
  G.stormMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 500, 96, 1, true), stormMat);
  G.stormMesh.position.y = 200; G.stormMesh.renderOrder = 2;
  if (G.mode === 'br') s.add(G.stormMesh);
}
function randomConsumable() {
  const r = Math.random();
  return r < 0.4 ? { kind: 'shield' } : r < 0.7 ? { kind: 'med' } : { kind: 'mats', n: 30 };
}

function makeHouse(cx, cz, w, d, doorSide, wallCol, roofCol, R) {
  const H = 3.6, T = 0.4;
  const parts = [], boxes = [];
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const seg = (ax, az, bx, bz, y0 = 0, y1 = H, col = wallCol) => {
    const minx = Math.min(ax, bx) - (ax === bx ? T / 2 : 0), maxx = Math.max(ax, bx) + (ax === bx ? T / 2 : 0);
    const minz = Math.min(az, bz) - (az === bz ? T / 2 : 0), maxz = Math.max(az, bz) + (az === bz ? T / 2 : 0);
    parts.push(part(new THREE.BoxGeometry(maxx - minx, y1 - y0, maxz - minz), col, (minx + maxx) / 2, (y0 + y1) / 2, (minz + maxz) / 2));
    boxes.push(box3(minx, y0, minz, maxx, y1, maxz));
  };
  const sides = [
    [x0, z0, x1, z0], // north
    [x1, z0, x1, z1], // east
    [x0, z1, x1, z1], // south
    [x0, z0, x0, z1], // west
  ];
  sides.forEach(([ax, az, bx, bz], i) => {
    if (i === doorSide) {
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, g = 1.1;
      if (ax === bx) { seg(ax, az, bx, mz - g); seg(ax, mz + g, bx, bz); seg(ax, mz - g, bx, mz + g, 2.6, H); }
      else { seg(ax, az, mx - g, bz); seg(mx + g, az, bx, bz); seg(mx - g, az, mx + g, bz, 2.6, H); }
    } else {
      seg(ax, az, bx, bz);
      // window decoration
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (ax === bx) { parts.push(part(new THREE.BoxGeometry(T + 0.1, 1.0, 1.5), 0x5bb8ff, mx, 1.9, mz)); parts.push(part(new THREE.BoxGeometry(T + 0.14, 0.12, 1.7), 0xffffff, mx, 1.35, mz)); }
      else { parts.push(part(new THREE.BoxGeometry(1.5, 1.0, T + 0.1), 0x5bb8ff, mx, 1.9, mz)); parts.push(part(new THREE.BoxGeometry(1.7, 0.12, T + 0.14), 0xffffff, mx, 1.35, mz)); }
    }
  });
  // trim + floor + roof
  parts.push(part(new THREE.BoxGeometry(w + 0.6, 0.25, d + 0.6), 0xffffff, cx, H, cz));
  parts.push(part(new THREE.BoxGeometry(w, 0.06, d), 0xb98552, cx, 0.03, cz));
  const roof = new THREE.ConeGeometry(Math.SQRT1_2, 2.6, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(w + 1, 1, d + 1);
  parts.push(part(roof, roofCol, cx, H + 1.4, cz));
  addObj('house', Infinity, [merged(parts)], boxes);
  // loot inside
  const lx = () => rand(x0 + 1.2, x1 - 1.2), lz = () => rand(z0 + 1.2, z1 - 1.2);
  if (R() < 0.7) makeChest(lx(), lz(), Math.floor(R() * 4) * (Math.PI / 2));
  if (R() < 0.7) spawnLoot(lx(), lz(), { kind: 'weapon', w: rollWeapon(0.05) });
  if (R() < 0.5) spawnLoot(lx(), lz(), randomConsumable());
}
function makeTree(x, z, s, pine) {
  const parts = [part(new THREE.CylinderGeometry(0.25 * s, 0.38 * s, 2.6 * s, 7), 0x8b5a2b, 0, 1.3 * s, 0)];
  if (pine) {
    for (let i = 0; i < 3; i++) parts.push(part(new THREE.ConeGeometry((1.9 - i * 0.45) * s, 2.2 * s, 8), i % 2 ? 0x2f8f4e : 0x3aa35a, 0, (2.6 + i * 1.25) * s, 0));
  } else {
    const gr = pick([0x4caf50, 0x5cc25a, 0x43a047]);
    parts.push(part(new THREE.IcosahedronGeometry(1.7 * s, 1), gr, 0, 3.3 * s, 0));
    parts.push(part(new THREE.IcosahedronGeometry(1.25 * s, 1), 0x6fd16b, 0.6 * s, 4.2 * s, 0.3 * s));
    parts.push(part(new THREE.IcosahedronGeometry(1.0 * s, 1), gr, -0.5 * s, 4.7 * s, -0.3 * s));
  }
  const m = merged(parts); m.position.set(x, 0, z);
  const r = 0.45 * s;
  addObj('tree', 150, [m], [box3(x - r, 0, z - r, x + r, 8 * s, z + r)], { mats: 10 });
}
function makeRock(x, z, sx, sy, sz) {
  const m = merged([part(new THREE.DodecahedronGeometry(1, 0), pick([0x9aa3ad, 0x8a929c, 0xa8b0b8]), 0, sy * 0.55, 0, rand(0, 3), rand(0, 3), 0, sx, sy, sz)]);
  m.position.set(x, 0, z);
  addObj('rock', 220, [m], [box3(x - sx * 0.75, 0, z - sz * 0.75, x + sx * 0.75, sy * 1.2, z + sz * 0.75)], { mats: 14 });
}
function makeChest(x, z, rot, color = 0xffc531) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  mesh(g, new THREE.BoxGeometry(1.0, 0.55, 0.6), color, 0, 0.28, 0);
  mesh(g, new THREE.BoxGeometry(1.04, 0.1, 0.64), 0x8a5a00, 0, 0.5, 0, false);
  const lid = new THREE.Group(); lid.position.set(0, 0.55, -0.3); g.add(lid);
  const top = mesh(lid, new THREE.CylinderGeometry(0.3, 0.3, 1.0, 12, 1, false, 0, Math.PI), 0xffd95a, 0, 0, 0.3); top.rotation.z = Math.PI / 2;
  mesh(g, new THREE.BoxGeometry(0.16, 0.2, 0.05), 0x5a3a00, 0, 0.45, 0.32, false);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.18, depthWrite: false }));
  glow.position.y = 0.4; g.add(glow);
  G.scene.add(g);
  const c = { g, lid, glow, pos: new V3(x, 0, z), opened: false, t: Math.random() * 6 };
  G.chests.push(c);
  return c;
}
function spawnLoot(x, z, item) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const inner = new THREE.Group(); inner.position.y = 0.75; g.add(inner);
  let color = 0xffffff;
  if (item.kind === 'weapon') {
    color = RARITY[item.w.rarity].hex;
    const gm = gunModel(item.w.type, color); gm.scale.setScalar(1.7); gm.rotation.y = Math.PI / 2; inner.add(gm);
  } else if (item.kind === 'shield') {
    color = 0x38bdf8;
    mesh(inner, new THREE.SphereGeometry(0.28, 14, 10), 0x38bdf8, 0, 0, 0); mesh(inner, new THREE.CylinderGeometry(0.08, 0.1, 0.22, 10), 0xe0f2fe, 0, 0.3, 0);
  } else if (item.kind === 'med') {
    color = 0xffffff;
    mesh(inner, new THREE.BoxGeometry(0.5, 0.36, 0.3), 0xffffff, 0, 0, 0);
    mesh(inner, new THREE.BoxGeometry(0.3, 0.08, 0.32), 0xef4444, 0, 0, 0, false); mesh(inner, new THREE.BoxGeometry(0.08, 0.3, 0.32), 0xef4444, 0, 0, 0, false);
  } else if (item.kind === 'mats') {
    color = 0xb98552;
    for (let i = 0; i < 3; i++) mesh(inner, new THREE.BoxGeometry(0.7, 0.1, 0.2), 0xb98552, 0, i * 0.12 - 0.12, (i % 2) * 0.05);
  }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.04, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }));
  ring.position.y = 0.03; g.add(ring);
  if (item.kind === 'weapon' && item.w.rarity >= 2) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }));
    beam.position.y = 2; g.add(beam);
  }
  G.scene.add(g);
  const it = Object.assign({ g, inner, pos: g.position, t: Math.random() * 6, vy: 0 }, item);
  G.items.push(it);
  return it;
}
function removeItem(it) { G.scene.remove(it.g); G.items.splice(G.items.indexOf(it), 1); }
function itemLabel(it) {
  if (it.kind === 'weapon') return `<span style="color:${RARITY[it.w.rarity].css}">${RARITY[it.w.rarity].n} ${WEAPONS[it.w.type].name}</span>`;
  if (it.kind === 'shield') return '<span style="color:#7fd8ff">Shield Fizz (+50 shield)</span>';
  if (it.kind === 'med') return 'Med Kit (+35 health)';
  return `Wood (+${it.n})`;
}

// ====================================================================== FIGHTERS
function makeFighter(skin, name, isPlayer) {
  const m = buildCharacter(skin);
  G.scene.add(m.root);
  const f = {
    name, isPlayer, skin, m, pos: m.root.position, vel: new V3(), yaw: 0, pitch: 0,
    hp: 100, shield: 0, alive: true, slots: [{ type: 'pickaxe', rarity: 0 }, null, null, null, null], cur: 0,
    mats: 30, kills: 0, state: 'sky', onGround: false, cd: 0, reload: 0, swing: 0, animT: 0, speed: 0,
    stormAcc: 0, respawnT: 0, emote: false, lastHitBy: null, hurtT: 0,
  };
  if (!isPlayer) {
    f.tag = makeTag(name); m.root.add(f.tag);
    f.ai = { think: 0, target: null, lastSeen: -9, wp: null, mode: 'roam', strafe: 1, strafeT: 0, react: 0, skill: rand(0.55, 1.15), stuckT: 0, lastP: new V3(), drop: null, buildCd: 0, goal: null, jumpT: 0 };
  }
  equipModel(f);
  G.fighters.push(f);
  return f;
}
function equipModel(f) {
  const h = f.m.holder; while (h.children.length) h.remove(h.children[0]);
  const s = f.slots[f.cur];
  const gm = gunModel(s.type, RARITY[s.rarity].hex, f.skin.c.accent);
  h.add(gm); f.gun = gm;
}
function dropIn(f, infinite) {
  const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (infinite ? 220 : 280);
  f.pos.set(Math.cos(a) * d, infinite ? 140 : 230 + rand(-20, 20), Math.sin(a) * d);
  f.vel.set(0, 0, 0); f.state = 'sky'; f.yaw = Math.random() * Math.PI * 2;
  if (f.ai) {
    const poi = Math.random() < 0.75 ? pick(POIS) : { x: rand(-250, 250), z: rand(-250, 250) };
    f.ai.drop = new V3(poi.x + rand(-30, 30), 0, poi.z + rand(-30, 30));
  }
}
function resetLoadout(f, infinite) {
  f.hp = 100; f.shield = infinite ? 50 : 0; f.alive = true; f.cur = 0; f.cd = 0; f.reload = 0;
  f.slots = [{ type: 'pickaxe', rarity: 0 }, null, null, null, null];
  f.mats = infinite ? 100 : 30;
  if (infinite) { f.slots[1] = newWeapon(pick(['ar', 'smg']), randi(1, 3)); f.slots[2] = newWeapon('shotgun', randi(0, 3)); f.cur = 1; }
  if (f.ai) { f.ai.target = null; f.ai.mode = 'roam'; f.ai.wp = null; }
  f.m.root.visible = true; f.m.root.scale.setScalar(1);
  equipModel(f);
}

// ====================================================================== START / END MATCH
function startMatch(mode) {
  if (!save.nick) { askNick(true); return; }
  screen = 'game';
  $('#lobby').classList.add('hidden'); $('#hud').classList.remove('hidden');
  $('#touch').classList.toggle('hidden', !isTouch);
  $('#board').classList.toggle('hidden', mode !== 'inf');
  $('#feed').innerHTML = '';
  G = {
    mode, scene: new THREE.Scene(), fighters: [], colliders: [], items: [], chests: [], tracers: [], parts: [], dmgs: [],
    time: 0, over: false, paused: false, hudT: 0, mapT: 0, msgT: 0,
    storm: { phase: -1, state: 'wait', timer: STORM_PHASES[0].wait, cx: 0, cz: 0, r: 480, fromR: 480, toR: 480, fromX: 0, fromZ: 0, toX: 0, toZ: 0, dmg: 1 },
  };
  buildWorld();
  const p = makeFighter(skinById(save.equipped), save.nick, true);
  G.player = p;
  const n = mode === 'br' ? 23 : 13;
  const skins = SKINS.filter((s) => !s.xmas || Math.random() < 0.5);
  for (let i = 0; i < n; i++) makeFighter(pick(skins), botName(), false);
  for (const f of G.fighters) { resetLoadout(f, mode === 'inf'); dropIn(f, mode === 'inf'); }
  if (mode === 'br') { pickNextStorm(); startBalloon(); G.dropT = 70; }
  p.pitch = -0.5;
  $('#hudName').textContent = save.nick;
  buildHotbar();
  centerMsg(mode === 'br' ? `Riding the Launch Balloon! Press ${isTouch ? '⤒' : 'SPACE'} to jump out` : 'INFINITE MODE — endless respawns!', mode === 'br' ? 6 : 4);
  if (!isTouch) canvas.requestPointerLock?.();
  save.matches++; persist();
}
function endToLobby() {
  if (document.pointerLockElement) document.exitPointerLock();
  $('#overlay').classList.add('hidden');
  if (G) {
    G.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) { o.material.map.dispose(); o.material.dispose(); } });
    G = null;
  }
  screen = 'lobby';
  $('#hud').classList.add('hidden'); $('#lobby').classList.remove('hidden');
  refreshTopbar(); setTab('play');
}
function showResults(win) {
  if (G.over) return; G.over = true;
  const p = G.player;
  const place = win ? 1 : G.placement;
  const reward = (win ? 150 : 0) + p.kills * 10 + Math.max(0, 24 - place) * 2;
  save.bucks += reward; save.kills += p.kills; if (win) save.wins++; persist();
  if (document.pointerLockElement) document.exitPointerLock();
  const o = $('#overlay');
  o.innerHTML = win
    ? `<div class="big-text">#1 LAST ONE STANDING!</div><div class="sub">🏆 GG ${esc(save.nick)}!</div>`
    : `<div class="big-text" style="color:#ff6b8a">ELIMINATED</div><div class="sub">#${place} · eliminated by ${esc(G.killer || 'the storm')}</div>`;
  o.innerHTML += `<div class="sub">☠ ${p.kills} eliminations · +${reward} 🪙 Shotz Bucks</div><div><button id="lobbyBtn">BACK TO LOBBY</button><button class="alt" id="againBtn">PLAY AGAIN</button></div>`;
  o.classList.remove('hidden');
  $('#lobbyBtn').onclick = endToLobby;
  $('#againBtn').onclick = () => { const m = G.mode; endToLobby(); startMatch(m); };
  if (win) { SFX.win(); p.emote = true; }
  G.paused = true; G.orbit = G.player.yaw;
}
function showPause() {
  if (!G || G.over) return;
  G.paused = true;
  const o = $('#overlay');
  o.innerHTML = `<div class="big-text">PAUSED</div><div><button id="resBtn">RESUME</button><button class="alt" id="leaveBtn">LEAVE MATCH</button></div>`;
  o.classList.remove('hidden');
  $('#resBtn').onclick = () => { o.classList.add('hidden'); G.paused = false; if (!isTouch) canvas.requestPointerLock?.(); };
  $('#leaveBtn').onclick = () => { if (G.mode === 'inf') { save.kills += G.player.kills; save.bucks += G.player.kills * 10; persist(); } endToLobby(); };
}

// ====================================================================== COLLISION
function groundHeight(x, z, y) {
  let h = 0;
  for (const { box: b } of G.colliders) {
    if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && b.max.y <= y + 0.61 && b.max.y > h) h = b.max.y;
  }
  return h;
}
function collide(f) {
  const r = 0.42, p = f.pos;
  for (const { box: b } of G.colliders) {
    if (b.max.y <= p.y + 0.6 || b.min.y >= p.y + 1.9) continue;
    if (p.x < b.min.x - r || p.x > b.max.x + r || p.z < b.min.z - r || p.z > b.max.z + r) continue;
    const cx = clamp(p.x, b.min.x, b.max.x), cz = clamp(p.z, b.min.z, b.max.z);
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; }
    else {
      const l = p.x - b.min.x, rr = b.max.x - p.x, t = p.z - b.min.z, bt = b.max.z - p.z, m = Math.min(l, rr, t, bt);
      if (m === l) p.x = b.min.x - r; else if (m === rr) p.x = b.max.x + r; else if (m === t) p.z = b.min.z - r; else p.z = b.max.z + r;
    }
  }
}
const _ray = new THREE.Ray(), _hit = new V3();
function rayBoxes(origin, dir, maxT, minT = 0) {
  _ray.set(origin, dir);
  let best = maxT, bobj = null;
  for (const e of G.colliders) {
    const h = _ray.intersectBox(e.box, _hit);
    if (!h) continue;
    const t = h.distanceTo(origin);
    if (t >= minT && t < best) { best = t; bobj = e.obj; }
  }
  return { t: best, obj: bobj };
}
const _tmpS = new THREE.Sphere();
function rayFighters(origin, dir, maxT, self) {
  _ray.set(origin, dir);
  let best = maxT, hit = null, head = false;
  for (const f of G.fighters) {
    if (f === self || !f.alive || f.state === 'bus') continue;
    if (f.pos.distanceToSquared(origin) > (maxT + 3) ** 2) continue;
    const oy = f.state === 'sky' ? 1.0 : 0;
    _tmpS.center.set(f.pos.x, f.pos.y + 1.75 - oy * 0.6, f.pos.z); _tmpS.radius = 0.46;
    let h = _ray.intersectSphere(_tmpS, _hit);
    if (h) { const t = h.distanceTo(origin); if (t < best) { best = t; hit = f; head = true; } }
    _tmpS.center.set(f.pos.x, f.pos.y + 1.0, f.pos.z); _tmpS.radius = 0.55;
    h = _ray.intersectSphere(_tmpS, _hit);
    if (h) { const t = h.distanceTo(origin); if (t < best - 0.05) { best = t; hit = f; head = false; } }
  }
  return { t: best, f: hit, head };
}

// ====================================================================== COMBAT
const _dir = new V3(), _o = new V3(), _mz = new V3();
function muzzlePos(f, out) {
  if (f.gun && f.gun.userData.muzzle) { f.m.root.updateMatrixWorld(true); f.gun.userData.muzzle.getWorldPosition(out); }
  else out.set(f.pos.x, f.pos.y + 1.3, f.pos.z);
  return out;
}
function tryFire(f, origin, dir, aiming, minT = 0) {
  if (f.state !== 'ground' || f.cd > 0 || f.reload > 0 || !f.alive) return;
  const s = f.slots[f.cur], W = WEAPONS[s.type];
  if (W.melee) { f.cd = W.rate; f.swing = 0.3; melee(f); return; }
  if (s.ammo <= 0) { startReload(f); return; }
  s.ammo--; f.cd = W.rate;
  const moving = f.speed > 1 ? 1.5 : 1;
  const sp = W.spread * (aiming ? 0.45 : 1) * moving * (f.ai ? 1 + (1.2 - f.ai.skill) : 1) * (f.onGround ? 1 : 2);
  const mz = muzzlePos(f, _mz).clone();
  if (f.isPlayer || mz.distanceToSquared(G.player.pos) < 6400) {
    const fl = new THREE.Mesh(FLASH_GEO, FLASH_MAT); fl.position.copy(mz); fl.scale.setScalar(rand(0.7, 1.4));
    G.scene.add(fl); G.parts.push({ m: fl, flash: true, life: 0.05 });
  }
  for (let i = 0; i < W.pellets; i++) {
    _dir.copy(dir);
    _dir.x += (Math.random() - 0.5) * 2 * sp; _dir.y += (Math.random() - 0.5) * 2 * sp; _dir.z += (Math.random() - 0.5) * 2 * sp;
    _dir.normalize();
    shootRay(f, origin, _dir, W.dmg * RARITY[s.rarity].m, W.range, minT, mz);
  }
  const vol = f.isPlayer ? 1 : clamp(1 - f.pos.distanceTo(G.player.pos) / 130, 0, 1) * 0.7;
  SFX.shot(s.type, vol);
  if (s.ammo <= 0) startReload(f);
}
function shootRay(f, origin, dir, dmg, range, minT, mz) {
  const bh = rayBoxes(origin, dir, range, minT);
  const fh = rayFighters(origin, dir, bh.t, f);
  const end = new V3().copy(origin).addScaledVector(dir, fh.f ? fh.t : bh.t);
  if (fh.f) {
    const falloff = fh.t > 60 && WEAPONS[f.slots[f.cur].type].pellets > 1 ? 0.5 : 1;
    damage(fh.f, dmg * (fh.head ? 1.5 : 1) * falloff, f, fh.head, end);
  } else if (bh.obj && bh.t < range) {
    hitObj(bh.obj, dmg * 0.6, f, end);
  }
  addTracer(mz, end, f.isPlayer);
  if (f.isPlayer) poof(end, [0xffe14d, 0xffffff], 3, 0.4);
}
function startReload(f) {
  const s = f.slots[f.cur]; const W = WEAPONS[s.type];
  if (W.melee || f.reload > 0 || s.ammo >= W.mag) return;
  f.reload = W.reload; if (f.isPlayer) SFX.reload();
}
function melee(f) {
  if (f.isPlayer) SFX.swing();
  const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
  // fighters
  for (const o of G.fighters) {
    if (o === f || !o.alive || o.state !== 'ground') continue;
    const dx = o.pos.x - f.pos.x, dz = o.pos.z - f.pos.z, d = Math.hypot(dx, dz);
    if (d < 2.6 && Math.abs(o.pos.y - f.pos.y) < 1.6 && (dx * fx + dz * fz) / (d || 1) > 0.4) {
      damage(o, WEAPONS.pickaxe.dmg, f, false, new V3(o.pos.x, o.pos.y + 1.2, o.pos.z));
      return;
    }
  }
  _o.set(f.pos.x, f.pos.y + 1.1, f.pos.z); _dir.set(fx, 0, fz);
  const h = rayBoxes(_o, _dir, 2.9);
  if (h.obj) {
    const p = _o.clone().addScaledVector(_dir, h.t);
    hitObj(h.obj, 50, f, p, true);
  }
}
function hitObj(obj, dmg, f, point, harvest) {
  if (obj.hp === Infinity) { if (harvest && f.isPlayer) SFX.thunk(); return; }
  obj.hp -= dmg;
  if (harvest) {
    const gain = obj.mats || 4; f.mats = Math.min(999, f.mats + gain);
    if (f.isPlayer) { SFX.thunk(); popText(point, '+' + gain + ' 🪵', ''); }
    for (const m of obj.meshes) { m.scale.setScalar(0.93); setTimeout(() => m.scale.setScalar(1), 80); }
  }
  if (obj.hp <= 0 && !obj.dead) {
    const c = obj.kind === 'tree' ? [0x4caf50, 0x8b5a2b, 0x6fd16b] : obj.kind === 'rock' ? [0x9aa3ad, 0x8a929c] : [0xb98552, 0x8a5a2b];
    poof(point, c, 14);
    removeObj(obj);
  }
}
function damage(t, amount, attacker, head, point) {
  if (!t.alive || G.over && !t.isPlayer) return;
  amount = Math.round(amount);
  let a = amount, toShield = 0;
  const hadShield = t.shield > 0;
  if (t.shield > 0) { toShield = Math.min(t.shield, a); t.shield -= toShield; a -= toShield; }
  t.hp -= a; t.lastHitBy = attacker; t.hurtT = 0.25;
  if (attacker && attacker.isPlayer && point) {
    popText(point, String(amount), head ? 'head' : toShield > 0 && a === 0 ? 'shield' : '');
    SFX.hit(head); hitMarker(head);
  }
  if (hadShield && t.shield <= 0 && attacker && attacker.isPlayer && point) { popText(point.clone().add(new V3(0, 0.6, 0)), 'SHIELD BREAK!', 'shield'); sfxTone(1200, 0.2, 'triangle', 0.12, -700); }
  if (t.isPlayer) { $('#vignette').style.opacity = '0.6'; setTimeout(() => ($('#vignette').style.opacity = '0'), 120); SFX.hurt(); }
  if (t.ai && attacker && attacker !== t) {
    if (!t.ai.target || Math.random() < 0.6) { t.ai.target = attacker; t.ai.lastSeen = G.time; t.ai.react = Math.min(t.ai.react, 0.3); }
    if (t.mats >= 10 && t.ai.buildCd <= 0 && Math.random() < 0.35 && t.hp < 70) {
      const yaw = Math.atan2(attacker.pos.x - t.pos.x, attacker.pos.z - t.pos.z);
      const old = t.yaw; t.yaw = yaw; tryBuild(t, 'wall'); t.yaw = old; t.ai.buildCd = 2.5;
    }
  }
  if (t.hp <= 0) kill(t, attacker);
}
function kill(t, a) {
  t.alive = false; t.hp = 0; t.shield = 0;
  poof(new V3(t.pos.x, t.pos.y + 1, t.pos.z), [t.skin.c.shirt, t.skin.c.accent, t.skin.c.pants, 0xffffff], 26);
  t.m.root.visible = false;
  // drop loot
  const drops = [];
  for (let i = 1; i < 5; i++) if (t.slots[i]) drops.push({ kind: 'weapon', w: t.slots[i] });
  if (t.mats > 0) drops.push({ kind: 'mats', n: Math.min(t.mats, 60) });
  if (G.mode === 'br' || Math.random() < 0.5) drops.push({ kind: 'shield' });
  drops.forEach((d, i) => { const ang = (i / drops.length) * Math.PI * 2; spawnLoot(t.pos.x + Math.cos(ang) * 1.3, t.pos.z + Math.sin(ang) * 1.3, d).pos.y = groundHeight(t.pos.x, t.pos.z, t.pos.y + 0.5); });
  const killer = a && a !== t ? a : null;
  if (killer) { killer.kills++; if (killer.ai && Math.random() < 0.35) { killer.emote = true; killer.emoteT = 1.8; } }
  feed(killer ? `${esc(killer.name)} 💥 ${esc(t.name)}` : `${esc(t.name)} was lost in the storm`, (killer && killer.isPlayer) || t.isPlayer);
  if (killer && killer.isPlayer) { centerMsg(`ELIMINATED <span style="color:#ffe14d">${esc(t.name)}</span>`, 2); SFX.kill(); }
  if (t.isPlayer) {
    G.killer = killer ? killer.name : null;
    G.placement = G.fighters.filter((f) => f.alive).length + 1;
    if (G.mode === 'br') setTimeout(() => G && showResults(false), 2500);
    else { t.respawnT = 4; centerMsg(`Eliminated by ${esc(G.killer || 'the storm')} — respawning…`, 3.5); }
  } else if (G.mode === 'inf') t.respawnT = rand(3, 6);
}

function tryBuild(f, kind) {
  if (f.mats < 10 || f.state !== 'ground' || !f.alive) return false;
  const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
  const alongX = Math.abs(fx) > Math.abs(fz);
  const sx = alongX ? Math.sign(fx) : 0, sz = alongX ? 0 : Math.sign(fz);
  const y0 = f.pos.y;
  const meshes = [], boxes = [];
  if (kind === 'wall') {
    const cx = f.pos.x + sx * 2.4, cz = f.pos.z + sz * 2.4;
    const w = alongX ? 0.3 : 4, d = alongX ? 4 : 0.3;
    const parts = [part(new THREE.BoxGeometry(w, 3.6, d), 0xc28a55, 0, 1.8, 0)];
    parts.push(part(new THREE.BoxGeometry(alongX ? 0.36 : 4.06, 0.25, alongX ? 4.06 : 0.36), 0x8a5a2b, 0, 3.5, 0));
    parts.push(part(new THREE.BoxGeometry(alongX ? 0.36 : 4.06, 0.25, alongX ? 4.06 : 0.36), 0x8a5a2b, 0, 0.12, 0));
    parts.push(part(new THREE.BoxGeometry(alongX ? 0.34 : 0.25, 3.6, alongX ? 0.25 : 0.34), 0x8a5a2b, 0, 1.8, 0));
    const m = merged(parts); m.position.set(cx, y0, cz); meshes.push(m);
    boxes.push(box3(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + 3.6, cz + d / 2));
  } else {
    const parts = [];
    const bx = f.pos.x + sx * 1.0, bz = f.pos.z + sz * 1.0;
    for (let i = 0; i < 8; i++) {
      const h = 0.5 * (i + 1);
      const cx = bx + sx * (i * 0.5 + 0.25), cz = bz + sz * (i * 0.5 + 0.25);
      const w = alongX ? 0.5 : 4, d = alongX ? 4 : 0.5;
      parts.push(part(new THREE.BoxGeometry(w, h, d), i % 2 ? 0xc28a55 : 0xb47c48, cx - bx, h / 2, cz - bz));
      boxes.push(box3(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2));
    }
    const m = merged(parts); m.position.set(bx, y0, bz); meshes.push(m);
  }
  // don't build inside another fighter
  for (const o of G.fighters) {
    if (!o.alive || o === f) continue;
    for (const b of boxes) if (o.pos.x > b.min.x - 0.3 && o.pos.x < b.max.x + 0.3 && o.pos.z > b.min.z - 0.3 && o.pos.z < b.max.z + 0.3 && o.pos.y < b.max.y - 0.6 && o.pos.y + 1.8 > b.min.y) return false;
  }
  f.mats -= 10;
  const obj = addObj('build', 160, meshes, boxes, { mats: 3 });
  meshes[0].scale.setScalar(0.3);
  G.parts.push({ grow: meshes[0], life: 0.15 });
  if (f.isPlayer || f.pos.distanceTo(G.player.pos) < 40) SFX.build();
  return obj;
}

// ====================================================================== FX
const TRACER_MAT_P = new THREE.LineBasicMaterial({ color: 0xfff4a0, transparent: true });
const TRACER_MAT = new THREE.LineBasicMaterial({ color: 0xffb86b, transparent: true });
function addTracer(a, b, mine) {
  const g = new THREE.BufferGeometry().setFromPoints([a, b]);
  const l = new THREE.Line(g, (mine ? TRACER_MAT_P : TRACER_MAT).clone());
  G.scene.add(l); G.tracers.push({ l, life: 0.07 });
}
const POOF_GEO = new THREE.BoxGeometry(0.22, 0.22, 0.22);
function poof(pos, colors, n, size = 1) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(POOF_GEO, toon(pick(colors))); m.scale.setScalar(size);
    m.position.copy(pos).add(new V3(rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.4, 0.4)));
    G.scene.add(m);
    G.parts.push({ m, v: new V3(rand(-4, 4), rand(3, 8), rand(-4, 4)).multiplyScalar(size), life: rand(0.6, 1.1) * size, sz: size });
  }
}
function popText(pos, text, cls) {
  const el = document.createElement('div'); el.className = 'dmg ' + cls; el.textContent = text;
  $('#dmgLayer').appendChild(el);
  G.dmgs.push({ el, p: pos.clone().add(new V3(rand(-0.3, 0.3), 0.3, rand(-0.3, 0.3))), t: 0.9 });
}
let hmT = 0;
function hitMarker(head) { const h = $('#hitmark'); h.classList.toggle('head', head); h.style.opacity = '1'; hmT = 0.15; }
function feed(html, me) {
  const d = document.createElement('div'); d.innerHTML = html; if (me) d.className = 'me';
  const f = $('#feed'); f.prepend(d); while (f.children.length > 5) f.lastChild.remove();
  setTimeout(() => d.remove(), 6000);
}
function centerMsg(html, sec) { const c = $('#center'); c.innerHTML = html; c.style.opacity = '1'; G.msgT = sec; }

// ====================================================================== STORM
function pickNextStorm() {
  const s = G.storm; s.phase++;
  const ph = STORM_PHASES[Math.min(s.phase, STORM_PHASES.length - 1)];
  s.fromR = s.r; s.fromX = s.cx; s.fromZ = s.cz;
  s.toR = ph.r;
  const maxOff = Math.max(0, (s.phase === 0 ? 250 : s.r) - ph.r);
  const a = Math.random() * Math.PI * 2, d = Math.random() * maxOff * 0.8;
  s.toX = clamp(s.cx + Math.cos(a) * d, -200, 200); s.toZ = clamp(s.cz + Math.sin(a) * d, -200, 200);
  if (s.phase === 0) { s.toX = rand(-80, 80); s.toZ = rand(-80, 80); }
  s.state = 'wait'; s.timer = ph.wait; s.shrinkDur = ph.shrink; s.dmg = s.phase === 0 ? 1 : STORM_PHASES[s.phase - 1].dmg;
}
function updateStorm(dt) {
  if (G.mode !== 'br') return;
  const s = G.storm;
  s.timer -= dt;
  if (s.state === 'wait' && s.timer <= 0) {
    s.state = 'shrink'; s.timer = s.shrinkDur; s.dmg = STORM_PHASES[Math.min(s.phase, STORM_PHASES.length - 1)].dmg;
    centerMsg('⛈ THE STORM IS CLOSING IN!', 3);
  } else if (s.state === 'shrink') {
    const k = 1 - Math.max(0, s.timer) / s.shrinkDur;
    s.r = lerp(s.fromR, s.toR, k); s.cx = lerp(s.fromX, s.toX, k); s.cz = lerp(s.fromZ, s.toZ, k);
    if (s.timer <= 0 && s.phase < STORM_PHASES.length - 1) pickNextStorm();
  }
  G.stormMesh.scale.set(Math.max(0.1, s.r), 1, Math.max(0.1, s.r));
  G.stormMesh.position.x = s.cx; G.stormMesh.position.z = s.cz;
  for (const f of G.fighters) {
    if (!f.alive || f.state !== 'ground') continue;
    if (Math.hypot(f.pos.x - s.cx, f.pos.z - s.cz) > s.r) {
      f.stormAcc += dt;
      if (f.stormAcc >= 1) { f.stormAcc = 0; damage(f, s.dmg, null, false, null); if (f.isPlayer) popText(new V3(f.pos.x, f.pos.y + 2.2, f.pos.z), '-' + s.dmg, ''); }
    } else f.stormAcc = 0;
  }
}
function safeZone() {
  if (G.mode !== 'br') return { x: 0, z: 0, r: ISLAND_R - 40 };
  const s = G.storm; return { x: s.toX, z: s.toZ, r: Math.max(4, s.toR) };
}

// ====================================================================== PHYSICS
function physics(f, dt, mx, mz, jump, speedMul = 1) {
  if (f.state === 'sky' || f.state === 'glide') {
    const sp = f.state === 'sky' ? 26 : 14;
    f.vel.x = lerp(f.vel.x, mx * sp, Math.min(1, dt * 3)); f.vel.z = lerp(f.vel.z, mz * sp, Math.min(1, dt * 3));
    f.vel.y = f.state === 'sky' ? -34 : -9;
    if (f.state === 'sky' && f.pos.y < groundHeight(f.pos.x, f.pos.z, 999) + 50) f.state = 'glide';
  } else {
    const sp = 7.2 * speedMul;
    const k = Math.min(1, dt * (f.onGround ? 14 : 3));
    f.vel.x = lerp(f.vel.x, mx * sp, k); f.vel.z = lerp(f.vel.z, mz * sp, k);
    f.vel.y -= 22 * dt;
    if (jump && f.onGround) { f.vel.y = 7.6; f.onGround = false; }
  }
  f.pos.addScaledVector(f.vel, dt);
  collide(f);
  const gh = groundHeight(f.pos.x, f.pos.z, f.pos.y);
  if (f.pos.y <= gh) {
    f.pos.y = gh; if (f.vel.y < 0) f.vel.y = 0; f.onGround = true;
    if (f.state !== 'ground') {
      f.state = 'ground'; if (f.isPlayer) centerMsg('', 0);
      if (G.player && f.pos.distanceToSquared(G.player.pos) < 3600) poof(new V3(f.pos.x, f.pos.y + 0.2, f.pos.z), [0xffffff, 0xe8dcc0, 0xcfe8b0], 12, 0.6);
    }
  } else f.onGround = f.pos.y - gh < 0.05;
  const d = Math.hypot(f.pos.x, f.pos.z);
  if (d > ISLAND_R + 15) { f.pos.x *= (ISLAND_R + 15) / d; f.pos.z *= (ISLAND_R + 15) / d; }
  f.speed = Math.hypot(f.vel.x, f.vel.z);
}

// ====================================================================== PICKUPS
function canTake(f, it) {
  if (it.kind === 'shield') return f.shield < 100;
  if (it.kind === 'med') return f.hp < 100;
  return true;
}
function pickup(f, it) {
  if (it.kind === 'weapon') {
    let slot = f.slots.findIndex((s, i) => i > 0 && !s);
    if (slot < 0) {
      slot = f.cur > 0 ? f.cur : 1;
      const old = f.slots[slot];
      spawnLoot(f.pos.x + rand(-0.5, 0.5), f.pos.z + rand(-0.5, 0.5), { kind: 'weapon', w: old }).pos.y = f.pos.y;
    }
    f.slots[slot] = it.w; f.cur = slot; f.reload = 0; equipModel(f);
  } else if (it.kind === 'shield') f.shield = Math.min(100, f.shield + 50);
  else if (it.kind === 'med') f.hp = Math.min(100, f.hp + 35);
  else if (it.kind === 'mats') f.mats = Math.min(999, f.mats + it.n);
  if (f.isPlayer) { SFX.pickup(); toast('Picked up ' + itemLabel(it)); buildHotbar(); }
  removeItem(it);
}
function openChest(f, c) {
  c.opened = true; c.lid.rotation.x = -1.9; c.glow.visible = false;
  const loot = c.drop
    ? [{ kind: 'weapon', w: rollWeapon(0.7) }, { kind: 'weapon', w: rollWeapon(0.5) }, { kind: 'shield' }, { kind: 'mats', n: 40 }]
    : [{ kind: 'weapon', w: rollWeapon(0.15) }, randomConsumable(), { kind: 'mats', n: 20 }];
  if (c.beam) { c.g.remove(c.beam); c.beam = null; }
  loot.forEach((l, i) => {
    const a = c.g.rotation.y + (i - (loot.length - 1) / 2) * 0.7;
    const it = spawnLoot(c.pos.x + Math.sin(a) * 1.4, c.pos.z + Math.cos(a) * 1.4, l);
    it.pos.y = 0;
  });
  if (f.isPlayer || f.pos.distanceTo(G.player.pos) < 30) SFX.chest();
}

// ====================================================================== PLAYER INPUT
const input = { keys: {}, lmb: false, rmb: false, dx: 0, dy: 0, joyX: 0, joyY: 0, tFire: false, tAim: false, tJump: false };
addEventListener('keydown', (e) => {
  if (screen !== 'game' || !G || G.paused) return;
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  input.keys[e.code] = true;
  const p = G.player;
  if (e.code.startsWith('Digit')) { const n = +e.code.slice(5) - 1; if (n >= 0 && n < 5) selectSlot(n); }
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyR') startReload(p);
  if (e.code === 'KeyQ') tryBuild(p, 'wall');
  if (e.code === 'KeyC') tryBuild(p, 'stairs');
  if (e.code === 'KeyB') startDance(p);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => (input.keys[e.code] = false));
canvas.addEventListener('mousedown', (e) => {
  if (screen !== 'game' || !G) return;
  if (!document.pointerLockElement && !isTouch) { if (!G.paused && !G.over) canvas.requestPointerLock?.(); return; }
  if (e.button === 0) input.lmb = true; if (e.button === 2) input.rmb = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) input.lmb = false; if (e.button === 2) input.rmb = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) { input.dx += e.movementX; input.dy += e.movementY; } });
addEventListener('wheel', (e) => {
  if (screen !== 'game' || !G || !document.pointerLockElement) return;
  const p = G.player; let n = p.cur;
  for (let i = 0; i < 5; i++) { n = (n + (e.deltaY > 0 ? 1 : 4)) % 5; if (p.slots[n]) break; }
  selectSlot(n);
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && screen === 'game' && G && !G.over && !isTouch) showPause();
});
function selectSlot(n) {
  const p = G.player;
  if (!p.slots[n] || n === p.cur) return;
  p.cur = n; p.reload = 0; p.cd = Math.max(p.cd, 0.15); equipModel(p); buildHotbar();
}
function nearestInteract(f) {
  let best = null, bd = 2.6;
  for (const it of G.items) { const d = Math.hypot(it.pos.x - f.pos.x, it.pos.z - f.pos.z); if (d < bd && Math.abs(it.pos.y - f.pos.y) < 1.5) { bd = d; best = it; } }
  for (const c of G.chests) { if (c.opened) continue; const d = Math.hypot(c.pos.x - f.pos.x, c.pos.z - f.pos.z); if (d < bd && Math.abs(c.pos.y - f.pos.y) < 1.5) { bd = d; best = c; } }
  return best;
}
function interact() {
  const p = G.player; if (!p.alive || p.state !== 'ground') return;
  const t = nearestInteract(p); if (!t) return;
  if (t.lid) openChest(p, t); else pickup(p, t);
}

// touch controls
(() => {
  const joy = $('#joyZone'), knob = $('#joyKnob'), base = $('#joyBase');
  let joyId = null, jx = 0, jy = 0;
  joy.addEventListener('pointerdown', (e) => {
    joyId = e.pointerId; joy.setPointerCapture(e.pointerId);
    const r = joy.getBoundingClientRect();
    base.style.left = e.clientX - r.left - 60 + 'px'; base.style.top = e.clientY - r.top - 60 + 'px'; base.style.bottom = 'auto';
    jx = e.clientX; jy = e.clientY;
  });
  joy.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyId) return;
    let dx = e.clientX - jx, dy = e.clientY - jy; const d = Math.hypot(dx, dy), m = 50;
    if (d > m) { dx *= m / d; dy *= m / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    input.joyX = dx / m; input.joyY = dy / m;
  });
  const endJoy = (e) => { if (e.pointerId !== joyId) return; joyId = null; input.joyX = input.joyY = 0; knob.style.transform = ''; };
  joy.addEventListener('pointerup', endJoy); joy.addEventListener('pointercancel', endJoy);
  const look = (el, onDown, onUp) => {
    let id = null, lx = 0, ly = 0;
    el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); lx = e.clientX; ly = e.clientY; onDown && onDown(); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; input.dx += (e.clientX - lx) * 1.6; input.dy += (e.clientY - ly) * 1.6; lx = e.clientX; ly = e.clientY; });
    const up = (e) => { if (e.pointerId !== id) return; id = null; onUp && onUp(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  look($('#lookZone'));
  look($('#tFire'), () => (input.tFire = true), () => (input.tFire = false));
  const tap = (sel, fn) => $(sel).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (G && !G.paused) fn(); });
  tap('#tAim', () => { input.tAim = !input.tAim; $('#tAim').classList.toggle('on', input.tAim); });
  $('#tJump').addEventListener('pointerdown', (e) => { e.preventDefault(); input.tJump = true; });
  $('#tJump').addEventListener('pointerup', () => (input.tJump = false));
  tap('#tWall', () => tryBuild(G.player, 'wall'));
  tap('#tStairs', () => tryBuild(G.player, 'stairs'));
  tap('#tUse', () => interact());
  tap('#tReload', () => startReload(G.player));
  tap('#tPause', () => showPause());
  tap('#tEmote', () => startDance(G.player));
})();

const _cd = new V3(), _right = new V3(), _head = new V3(), _camT = new V3();
function updatePlayer(dt) {
  const p = G.player;
  const aiming = (input.rmb || input.tAim) && p.state === 'ground' && WEAPONS[p.slots[p.cur].type].melee !== true;
  const sens = 0.0024 * (aiming ? (WEAPONS[p.slots[p.cur].type].scope ? 0.3 : 0.6) : 1);
  p.yaw -= input.dx * sens; p.pitch = clamp(p.pitch - input.dy * sens, -1.35, 1.1);
  input.dx = input.dy = 0;
  if (p.alive) {
    const k = input.keys;
    const fwd = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) - input.joyY;
    const str = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + input.joyX;
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let mx = sy * fwd - cy * str, mz = cy * fwd + sy * str;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    if (p.state === 'bus') {
      if ((k.Space || input.tJump) && G.balloon && G.balloon.t > 0.03) exitBalloon(p);
    } else {
      const sprint = !aiming && (k.ShiftLeft || k.ShiftRight || Math.hypot(input.joyX, input.joyY) > 0.93);
      physics(p, dt, mx, mz, k.Space || input.tJump, aiming ? 0.6 : sprint ? 1.32 : 1);
    }
  }
  // camera
  const cp = Math.cos(p.pitch);
  _cd.set(Math.sin(p.yaw) * cp, Math.sin(p.pitch), Math.cos(p.yaw) * cp);
  _right.set(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
  _head.set(p.pos.x, p.pos.y + 1.65, p.pos.z);
  const sky = p.state !== 'ground';
  const dist = p.state === 'bus' ? 34 : sky ? 7 : aiming ? 2.2 : 3.8;
  const sh = sky ? 0 : aiming ? 0.75 : 0.9;
  _camT.copy(_head).addScaledVector(_cd, -dist).addScaledVector(_right, sh); _camT.y += sky ? 1.5 : 0.35;
  const dv = _camT.clone().sub(_head), len = dv.length(); dv.normalize();
  const h = rayBoxes(_head, dv, len);
  if (h.t < len) _camT.copy(_head).addScaledVector(dv, Math.max(0.3, h.t - 0.25));
  camera.position.copy(_camT);
  camera.lookAt(_camT.x + _cd.x, _camT.y + _cd.y, _camT.z + _cd.z);
  const W = WEAPONS[p.slots[p.cur].type];
  const fov = aiming ? (W.scope ? 22 : 50) : 72;
  camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 12)); camera.updateProjectionMatrix();
  if (!p.alive) return;
  if (input.lmb || input.tFire) {
    const minT = camera.position.distanceTo(_head) + 0.4;
    tryFire(p, camera.position.clone(), _cd.clone(), aiming, minT);
  }
  p.aiming = aiming;
}

// ====================================================================== AI
function lineOfSight(a, b) {
  _o.set(a.pos.x, a.pos.y + 1.6, a.pos.z);
  const to = new V3(b.pos.x, b.pos.y + 1.3, b.pos.z).sub(_o); const d = to.length(); to.normalize();
  const h = rayBoxes(_o, to, d);
  return { clear: h.t >= d, obj: h.obj };
}
function aiBestSlot(f, d) {
  let best = 0, bs = -1;
  for (let i = 1; i < 5; i++) {
    const s = f.slots[i]; if (!s) continue;
    let sc = { pistol: 3, smg: d < 25 ? 7 : 4, ar: 6, shotgun: d < 10 ? 10 : d < 18 ? 5 : 1, sniper: d > 50 ? 9 : 2 }[s.type] + s.rarity * 0.5;
    if (s.ammo <= 0) sc -= 3;
    if (sc > bs) { bs = sc; best = i; }
  }
  return best;
}
function aiThink(f) {
  const ai = f.ai;
  const hasGun = f.slots.some((s, i) => i > 0 && s);
  // targets
  let best = null, bd = hasGun ? 85 : 7;
  for (const o of G.fighters) {
    if (o === f || !o.alive || o.state === 'sky' || o.state === 'bus') continue;
    const d = o.pos.distanceTo(f.pos);
    if (d < bd) { bd = d; best = o; }
  }
  if (best && best !== ai.target) {
    const los = lineOfSight(f, best);
    if (los.clear || (los.obj && los.obj.kind === 'build')) { ai.target = best; ai.lastSeen = G.time; ai.react = rand(0.35, 0.9) / ai.skill; }
  } else if (best && best === ai.target) {
    const los = lineOfSight(f, best);
    if (los.clear || (los.obj && los.obj.kind === 'build')) ai.lastSeen = G.time;
  }
  if (ai.target && (!ai.target.alive || G.time - ai.lastSeen > 3.5)) ai.target = null;
  const sz = safeZone();
  const outD = Math.hypot(f.pos.x - sz.x, f.pos.z - sz.z);
  const st = G.storm;
  const inStorm = G.mode === 'br' && Math.hypot(f.pos.x - st.cx, f.pos.z - st.cz) > st.r - 8;
  const urgent = G.mode === 'br' && (st.state === 'shrink' || st.timer < 25 || (hasGun && st.phase > 0));
  if (outD > sz.r * 0.85 && (inStorm || (urgent && !ai.target))) {
    ai.mode = 'storm'; ai.wp = new V3(sz.x + rand(-sz.r, sz.r) * 0.3, 0, sz.z + rand(-sz.r, sz.r) * 0.3); return;
  }
  if (ai.target) { ai.mode = 'fight'; return; }
  // loot
  const needLoot = !hasGun || f.slots.filter((s) => s).length < 4 || f.shield < 50;
  if (needLoot) {
    let g = null, gd = hasGun ? 45 : 90;
    for (const it of G.items) { if (!canTake(f, it) || (it.kind === 'weapon' && hasGun && f.slots.every((s, i) => i === 0 || s) && it.w.rarity <= 2)) continue; const d = it.pos.distanceTo(f.pos); if (d < gd) { gd = d; g = it; } }
    for (const c of G.chests) { if (c.opened) continue; const d = c.pos.distanceTo(f.pos); if (d < gd) { gd = d; g = c; } }
    if (g) { ai.mode = 'loot'; ai.goal = g; ai.wp = g.pos.clone(); return; }
  }
  ai.mode = 'roam';
  if (!ai.wp || Math.hypot(ai.wp.x - f.pos.x, ai.wp.z - f.pos.z) < 4) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * sz.r * 0.8;
    ai.wp = new V3(sz.x + Math.cos(a) * d, 0, sz.z + Math.sin(a) * d);
  }
}
function updateAI(f, dt) {
  const ai = f.ai;
  if (f.state !== 'ground') {
    const dx = ai.drop.x - f.pos.x, dz = ai.drop.z - f.pos.z, d = Math.hypot(dx, dz);
    const mx = d > 3 ? dx / d : 0, mz = d > 3 ? dz / d : 0;
    if (d > 3) f.yaw = Math.atan2(dx, dz);
    physics(f, dt, mx, mz, false);
    return;
  }
  ai.think -= dt; ai.react -= dt; ai.buildCd -= dt; ai.strafeT -= dt; ai.jumpT -= dt;
  if (ai.think <= 0) { ai.think = rand(0.2, 0.4); aiThink(f); }
  let mx = 0, mz = 0, jump = false;
  const steerTo = (x, z, stopAt = 1) => { const dx = x - f.pos.x, dz = z - f.pos.z, d = Math.hypot(dx, dz); if (d > stopAt) { mx = dx / d; mz = dz / d; } return d; };
  if (ai.mode === 'fight' && ai.target && ai.target.alive) {
    const t = ai.target;
    const d = t.pos.distanceTo(f.pos);
    const slot = aiBestSlot(f, d);
    if (slot !== f.cur) { f.cur = slot; f.reload = 0; f.cd = 0.3; equipModel(f); }
    const W = WEAPONS[f.slots[f.cur].type];
    const want = W.melee ? 1.5 : f.slots[f.cur].type === 'shotgun' ? 6 : f.slots[f.cur].type === 'sniper' ? 45 : 18;
    const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, hd = Math.hypot(dx, dz) || 1;
    const targetYaw = Math.atan2(dx, dz);
    let dy = targetYaw - f.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    f.yaw += clamp(dy, -dt * 7, dt * 7);
    if (ai.strafeT <= 0) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeT = rand(0.6, 1.8); }
    const fwd = d > want + 3 ? 1 : d < want - 3 ? -0.7 : 0;
    mx = (dx / hd) * fwd + (-dz / hd) * ai.strafe * 0.8; mz = (dz / hd) * fwd + (dx / hd) * ai.strafe * 0.8;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    if (ai.jumpT <= 0 && Math.random() < 0.02) { jump = true; ai.jumpT = 1; }
    const tp = new V3(t.pos.x, t.pos.y + (Math.random() < 0.2 * ai.skill ? 1.7 : 1.1), t.pos.z);
    const eye = new V3(f.pos.x, f.pos.y + 1.5, f.pos.z);
    const dir = tp.sub(eye).normalize();
    f.pitch = Math.asin(clamp(dir.y, -1, 1));
    const err = (0.025 + d * 0.0009) / ai.skill;
    dir.x += rand(-err, err); dir.y += rand(-err, err) * 0.7; dir.z += rand(-err, err); dir.normalize();
    if (ai.react <= 0 && Math.abs(dy) < 0.25 && (W.melee ? d < 2.4 : d < W.range)) tryFire(f, eye, dir, d > 25, 0.5);
    if (!W.melee && f.slots[f.cur].ammo <= 0) startReload(f);
  } else if ((ai.mode === 'loot') && ai.goal) {
    const g = ai.goal;
    const gone = g.lid ? g.opened : !G.items.includes(g);
    if (gone) { ai.goal = null; ai.think = 0; }
    else {
      const d = steerTo(g.pos.x, g.pos.z, 0.5);
      if (d < 2) { if (g.lid) openChest(f, g); else if (canTake(f, g)) pickup(f, g); ai.goal = null; ai.think = 0; }
    }
    if (f.cur !== 0 && !f.slots[f.cur]) f.cur = 0;
    if (mx || mz) f.yaw = Math.atan2(mx, mz);
  } else if (ai.wp) {
    steerTo(ai.wp.x, ai.wp.z, 2);
    if (mx || mz) f.yaw = Math.atan2(mx, mz);
    // auto pickup items on the way
    for (const it of G.items) { if (Math.hypot(it.pos.x - f.pos.x, it.pos.z - f.pos.z) < 1.6 && canTake(f, it) && (it.kind !== 'weapon' || f.slots.some((s, i) => i > 0 && !s))) { pickup(f, it); break; } }
  }
  // stuck detection
  if (mx || mz) {
    ai.stuckT += dt;
    if (ai.stuckT > 1.2) {
      if (f.pos.distanceTo(ai.lastP) < 1.2) {
        jump = true;
        // pickaxe through builds that block the way
        _o.set(f.pos.x, f.pos.y + 1.1, f.pos.z); _dir.set(Math.sin(f.yaw), 0, Math.cos(f.yaw));
        const h = rayBoxes(_o, _dir, 2.5);
        if (h.obj && h.obj.kind !== 'house') hitObj(h.obj, 60, f, _o.clone().addScaledVector(_dir, h.t), true);
        else if (ai.mode !== 'fight') ai.wp = new V3(f.pos.x + rand(-25, 25), 0, f.pos.z + rand(-25, 25));
      }
      ai.stuckT = 0; ai.lastP.copy(f.pos);
    }
  }
  physics(f, dt, mx, mz, jump);
}

// ====================================================================== HUD
function buildHotbar() {
  const p = G.player;
  $('#hotbar').innerHTML = p.slots.map((s, i) => {
    if (!s) return `<div class="slot" data-i="${i}"><span class="k">${i + 1}</span></div>`;
    const W = WEAPONS[s.type], r = RARITY[s.rarity];
    const bg = s.type === 'pickaxe' ? 'rgba(10,6,40,.65)' : `linear-gradient(${r.css}cc, ${r.css}55)`;
    return `<div class="slot ${i === p.cur ? 'sel' : ''}" data-i="${i}" style="background:${bg}"><span class="k">${i + 1}</span><span class="ic">${W.icon}</span>${W.name}</div>`;
  }).join('');
}
$('#hotbar').addEventListener('pointerdown', (e) => { const s = e.target.closest('.slot'); if (s && G) selectSlot(+s.dataset.i); });
let lastHud = '';
function updateHud(dt) {
  const p = G.player;
  if (hmT > 0) { hmT -= dt; if (hmT <= 0) $('#hitmark').style.opacity = '0'; }
  if (G.msgT > 0) { G.msgT -= dt; if (G.msgT <= 0) $('#center').style.opacity = '0'; }
  // damage numbers every frame
  for (let i = G.dmgs.length - 1; i >= 0; i--) {
    const d = G.dmgs[i]; d.t -= dt; d.p.y += dt * 1.5;
    const v = d.p.clone().project(camera);
    if (d.t <= 0 || v.z > 1) { d.el.remove(); G.dmgs.splice(i, 1); continue; }
    d.el.style.left = ((v.x + 1) / 2) * innerWidth + 'px'; d.el.style.top = ((1 - v.y) / 2) * innerHeight + 'px';
    d.el.style.opacity = String(Math.min(1, d.t * 2.5));
  }
  G.hudT -= dt; if (G.hudT > 0) return; G.hudT = 0.1;
  const alive = G.fighters.filter((f) => f.alive).length;
  $('#aliveN').textContent = G.mode === 'br' ? alive : G.fighters.length;
  $('#topRight .counter:first-child small').textContent = G.mode === 'br' ? 'ALIVE' : 'PLAYERS';
  $('#killN').textContent = p.kills;
  $('#hpFill').style.width = Math.max(0, p.hp) + '%'; $('#hpN').textContent = Math.max(0, Math.ceil(p.hp));
  $('#shieldFill').style.width = p.shield + '%'; $('#shieldN').textContent = Math.ceil(p.shield);
  $('#mats').textContent = '🪵 ' + p.mats;
  const s = p.slots[p.cur], W = WEAPONS[s.type];
  $('#ammo').innerHTML = W.melee ? '' : p.reload > 0 ? '<span style="font-size:20px">RELOADING…</span>' : `${s.ammo}<span style="font-size:18px;opacity:.7"> / ${W.mag}</span>`;
  const hs = p.slots.map((x, i) => (x ? x.type + x.rarity : '-') + (i === p.cur ? '*' : '')).join();
  if (hs !== lastHud) { lastHud = hs; buildHotbar(); }
  // prompt
  const t = p.alive && p.state === 'ground' ? nearestInteract(p) : null;
  const pr = $('#prompt');
  if (t) { pr.style.display = 'block'; pr.innerHTML = `[${isTouch ? 'E' : 'E'}] ${t.lid ? 'Open <span style="color:#ffe14d">Chest</span>' : 'Pick up ' + itemLabel(t)}`; }
  else pr.style.display = 'none';
  // storm
  const st = G.storm;
  if (G.mode === 'br') {
    const out = Math.hypot(p.pos.x - st.cx, p.pos.z - st.cz) > st.r && p.state === 'ground' && p.alive;
    $('#stormFx').style.opacity = out ? '1' : '0';
    const tm = Math.max(0, Math.ceil(st.timer)), mm = Math.floor(tm / 60), ss = String(tm % 60).padStart(2, '0');
    $('#stormTxt').innerHTML = st.state === 'wait' ? `⛈ Storm shrinks in ${mm}:${ss}` : `⚡ Storm closing! ${mm}:${ss}` + (out ? '<br><span style="color:#d58bff">You are in the storm! Get to the safe zone!</span>' : '');
  } else {
    $('#stormTxt').textContent = '♾ Infinite mode';
    const top = [...G.fighters].sort((a, b) => b.kills - a.kills).slice(0, 6);
    $('#board').innerHTML = '<b>LEADERBOARD</b><br>' + top.map((f, i) => `<div class="${f.isPlayer ? 'me' : ''}">${i + 1}. ${esc(f.name)} — ${f.kills}</div>`).join('');
  }
  if (!p.alive && G.mode === 'inf' && p.respawnT > 0) $('#center').innerHTML = `Respawning in ${Math.ceil(p.respawnT)}…`, ($('#center').style.opacity = '1');
  drawMinimap();
}
const mm = $('#minimap').getContext('2d');
function drawMinimap() {
  const S = 170, sc = S / 760, c = S / 2;
  const X = (x) => c + x * sc, Z = (z) => c + z * sc;
  mm.clearRect(0, 0, S, S);
  mm.fillStyle = '#1c6fb0'; mm.fillRect(0, 0, S, S);
  mm.fillStyle = '#f3dfa2'; mm.beginPath(); mm.arc(c, c, (ISLAND_R + 22) * sc, 0, 7); mm.fill();
  mm.fillStyle = '#6cc551'; mm.beginPath(); mm.arc(c, c, ISLAND_R * sc, 0, 7); mm.fill();
  mm.fillStyle = '#e8e0d0';
  for (const h of G.houseRects) mm.fillRect(X(h.x0), Z(h.z0), (h.x1 - h.x0) * sc, (h.z1 - h.z0) * sc);
  mm.font = 'bold 7px sans-serif'; mm.textAlign = 'center'; mm.fillStyle = '#fff'; mm.strokeStyle = '#000'; mm.lineWidth = 2;
  for (const p of POIS) { mm.strokeText(p.n, X(p.x), Z(p.z) - 6); mm.fillText(p.n, X(p.x), Z(p.z) - 6); }
  if (G.mode === 'br') {
    const s = G.storm;
    mm.save(); mm.fillStyle = 'rgba(140,50,230,.45)'; mm.beginPath(); mm.rect(0, 0, S, S); mm.arc(X(s.cx), Z(s.cz), s.r * sc, 0, 7, true); mm.fill('evenodd'); mm.restore();
    mm.strokeStyle = '#fff'; mm.lineWidth = 1.5; mm.beginPath(); mm.arc(X(s.toX), Z(s.toZ), Math.max(1, s.toR * sc), 0, 7); mm.stroke();
  }
  if (G.balloon) {
    const b = G.balloon; mm.strokeStyle = 'rgba(255,255,255,.8)'; mm.setLineDash([4, 3]); mm.lineWidth = 1.5;
    mm.beginPath(); mm.moveTo(X(b.start.x), Z(b.start.z)); mm.lineTo(X(b.end.x), Z(b.end.z)); mm.stroke(); mm.setLineDash([]);
    mm.fillStyle = '#ff5fa2'; mm.beginPath(); mm.arc(X(b.g.position.x), Z(b.g.position.z), 4, 0, 7); mm.fill();
  }
  for (const c of G.drops || []) if (!c.opened) { mm.fillStyle = '#3b82f6'; mm.strokeStyle = '#fff'; mm.lineWidth = 1; mm.fillRect(X(c.pos.x) - 3, Z(c.pos.z) - 3, 6, 6); mm.strokeRect(X(c.pos.x) - 3, Z(c.pos.z) - 3, 6, 6); }
  const p = G.player;
  mm.save(); mm.translate(X(p.pos.x), Z(p.pos.z)); mm.rotate(-p.yaw + Math.PI);
  mm.fillStyle = '#ffe14d'; mm.strokeStyle = '#000'; mm.lineWidth = 1.5;
  mm.beginPath(); mm.moveTo(0, -7); mm.lineTo(5, 5); mm.lineTo(0, 2); mm.lineTo(-5, 5); mm.closePath(); mm.fill(); mm.stroke();
  mm.restore();
}

// ====================================================================== SKY / BALLOON / SUPPLY DROPS / EMOTE
function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2f7bff) }, mid: { value: new THREE.Color(0xc4ebff) }, bot: { value: new THREE.Color(0xd8f2ff) },
      sunDir: { value: new V3(40, 80, 25).normalize() },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, mid, bot, sunDir; varying vec3 vP;
      void main(){
        float h = vP.y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, -0.2, h));
        float s = max(dot(vP, sunDir), 0.0);
        c += vec3(1.0, 0.95, 0.8) * pow(s, 600.0) * 2.0 + vec3(1.0, 0.9, 0.6) * pow(s, 10.0) * 0.25;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 16), mat);
  m.renderOrder = -1; m.frustumCulled = false;
  return m;
}
const FLASH_GEO = new THREE.SphereGeometry(0.18, 8, 6);
const FLASH_MAT = new THREE.MeshBasicMaterial({ color: 0xfff1a0 });

function makeBalloonModel() {
  const g = new THREE.Group();
  const parts = [];
  const cols = [0xff5fa2, 0xffe14d, 0x5ee7ff, 0x9b8cff];
  const N = 12;
  for (let i = 0; i < N; i++) parts.push(part(new THREE.SphereGeometry(9, 4, 18, (i / N) * Math.PI * 2, (Math.PI * 2) / N), cols[i % 4], 0, 0, 0, 0, 0, 0, 1, 1.15, 1));
  parts.push(part(new THREE.CylinderGeometry(2.4, 3.6, 3, 16, 1, true), 0xffffff, 0, -10.5, 0));
  parts.push(part(new THREE.BoxGeometry(5, 2.2, 5), 0x9a6233, 0, -15, 0));
  parts.push(part(new THREE.BoxGeometry(5.4, 0.4, 5.4), 0x6b4220, 0, -13.8, 0));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(part(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 4), 0x3b2a1a, sx * 2.3, -12.3, sz * 2.3, sz * 0.15, 0, -sx * 0.15));
  const m = merged(parts); g.add(m);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.2, 10), new THREE.MeshBasicMaterial({ color: 0xffa31a }));
  flame.position.y = -11.6; g.add(flame); g.userData.flame = flame;
  const tag = makeTag('LAUNCH BALLOON', '#ffe14d'); tag.scale.set(9, 1.7, 1); tag.position.set(0, -17.6, 0); tag.material.depthTest = true; g.add(tag);
  return g;
}
function startBalloon() {
  const a = Math.random() * Math.PI * 2, b = a + Math.PI + rand(-0.5, 0.5);
  const start = new V3(Math.cos(a) * 430, 185, Math.sin(a) * 430), end = new V3(Math.cos(b) * 430, 185, Math.sin(b) * 430);
  const g = makeBalloonModel(); g.position.copy(start); G.scene.add(g);
  G.balloon = { g, start, end, t: 0, dur: start.distanceTo(end) / 26 };
  const dir = end.clone().sub(start), len2 = dir.lengthSq();
  for (const f of G.fighters) {
    f.state = 'bus'; f.m.root.visible = false;
    if (f.ai) {
      const t = f.ai.drop.clone().sub(start).dot(dir) / len2;
      f.ai.jumpAt = clamp(t + rand(-0.06, 0.04), 0.04, 0.95);
    }
  }
}
function exitBalloon(f) {
  const b = G.balloon;
  f.state = 'sky'; f.pos.copy(b.g.position); f.pos.y -= 17;
  f.pos.x += rand(-1.5, 1.5); f.pos.z += rand(-1.5, 1.5);
  f.vel.set(0, 0, 0); f.m.root.visible = true;
  if (f.isPlayer) { centerMsg('', 0); sfxNoise(0.5, 600, 0.25); }
}
function updateBalloon(dt) {
  const b = G.balloon; if (!b) return;
  b.t += dt / b.dur;
  b.g.position.lerpVectors(b.start, b.end, Math.min(1.4, b.t));
  b.g.position.y = 185 + Math.sin(G.time * 0.8) * 1.5;
  b.g.rotation.y += dt * 0.08;
  b.g.userData.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
  for (const f of G.fighters) {
    if (f.state !== 'bus') continue;
    f.pos.copy(b.g.position); f.pos.y -= 15;
    if ((f.ai && b.t >= f.ai.jumpAt) || b.t >= 0.97) exitBalloon(f);
  }
  if (b.t > 1.4) { G.scene.remove(b.g); G.balloon = null; }
}
function spawnSupplyDrop() {
  const sz = safeZone();
  const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * Math.max(5, sz.r * 0.7);
  let x = sz.x + Math.cos(a) * d, z = sz.z + Math.sin(a) * d;
  const r = Math.hypot(x, z); if (r > 300) { x *= 300 / r; z *= 300 / r; }
  const c = makeChest(x, z, rand(0, 6), 0x3b82f6);
  c.drop = true; c.g.position.y = c.pos.y = 110;
  c.glow.material.color.set(0x5ee7ff);
  const bal = new THREE.Group(); bal.position.y = 0.6;
  mesh(bal, new THREE.SphereGeometry(1.5, 16, 12), 0xff5fa2, 0, 3.6, 0);
  mesh(bal, new THREE.SphereGeometry(1.2, 14, 10), 0xffe14d, 1.6, 3.0, 0.4);
  for (const sx of [-1, 1]) { const l = mesh(bal, new THREE.CylinderGeometry(0.02, 0.02, 2.6, 4), 0x222222, sx * 0.35, 1.3, 0, false); l.rotation.z = -sx * 0.25; }
  c.g.add(bal); c.bal = bal;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 220, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 110; c.g.add(beam); c.beam = beam;
  (G.drops = G.drops || []).push(c);
  centerMsg('📦 SUPPLY DROP INCOMING! Epic & Legendary loot!', 3);
  sfxTone(880, 0.15, 'triangle', 0.12); setTimeout(() => sfxTone(1320, 0.2, 'triangle', 0.12), 150);
}
function updateDrops(dt) {
  if (G.mode === 'br' && G.dropT !== undefined) {
    G.dropT -= dt;
    if (G.dropT <= 0 && G.storm.phase < 4) { spawnSupplyDrop(); G.dropT = 55; }
  }
  for (const c of G.drops || []) {
    if (c.g.position.y > 0) {
      c.g.position.y = Math.max(0, c.g.position.y - dt * 7);
      c.g.rotation.z = Math.sin(G.time * 1.5) * 0.08;
      c.pos.y = c.g.position.y;
      if (c.g.position.y === 0) { c.g.rotation.z = 0; if (c.bal) { c.g.remove(c.bal); c.bal = null; } }
    }
  }
}
function startDance(f) {
  if (!f || !f.alive || f.state !== 'ground') return;
  f.emote = true; f.emoteT = 4;
  sfxTone(523, 0.12, 'triangle', 0.1); setTimeout(() => sfxTone(659, 0.12, 'triangle', 0.1), 130); setTimeout(() => sfxTone(784, 0.2, 'triangle', 0.1), 260);
}

// ====================================================================== GAME LOOP
function updateGame(dt) {
  G.time += dt;
  updatePlayer(dt);
  for (const f of G.fighters) {
    if (!f.alive) {
      if (G.mode === 'inf' && f.respawnT > 0) {
        f.respawnT -= dt;
        if (f.respawnT <= 0) { resetLoadout(f, true); dropIn(f, true); if (f.isPlayer) { buildHotbar(); centerMsg('Back in action!', 1.5); } }
      }
      continue;
    }
    if (f.state === 'bus') continue;
    if (f.emote && f.emoteT !== undefined) {
      f.emoteT -= dt;
      if (f.emoteT <= 0 || (f.isPlayer && (f.speed > 1 || input.lmb || input.tFire))) { f.emote = false; f.emoteT = undefined; }
    }
    f.cd -= dt; f.swing = Math.max(0, f.swing - dt); f.hurtT -= dt;
    if (f.reload > 0) { f.reload -= dt; if (f.reload <= 0) { const s = f.slots[f.cur]; s.ammo = WEAPONS[s.type].mag; } }
    if (f.ai) updateAI(f, dt);
    f.m.root.rotation.y = f.yaw;
    f.animT += dt * f.speed * 1.5;
    const W = WEAPONS[f.slots[f.cur].type];
    animateChar(f.m, { state: f.state, speed: f.speed, t: f.animT, aimPitch: f.state === 'ground' ? f.pitch : 0, holding: W.melee ? 'pickaxe' : 'gun', swing: f.swing, emote: f.emote, onGround: f.onGround }, dt);
    if (f.tag) f.tag.visible = f.pos.distanceTo(G.player.pos) < 45;
    if (f.isPlayer) f.m.root.visible = !(f.aiming && WEAPONS[f.slots[f.cur].type].scope);
  }
  updateStorm(dt);
  updateBalloon(dt);
  updateDrops(dt);
  G.waterU.value += dt;
  G.foam.material.opacity = 0.45 + Math.sin(G.time * 1.5) * 0.2;
  if (G.stormTex) { G.stormTex.offset.x += dt * 0.01; G.stormTex.offset.y -= dt * 0.12; }
  G.sky.position.copy(camera.position);
  // items bob
  for (const it of G.items) { it.t += dt; it.inner.rotation.y += dt * 1.5; it.inner.position.y = 0.75 + Math.sin(it.t * 2) * 0.12; }
  for (const c of G.chests) { if (!c.opened) { c.t += dt; c.glow.material.opacity = 0.12 + Math.sin(c.t * 3) * 0.06; } }
  for (let i = G.tracers.length - 1; i >= 0; i--) {
    const t = G.tracers[i]; t.life -= dt; t.l.material.opacity = Math.max(0, t.life / 0.07);
    if (t.life <= 0) { G.scene.remove(t.l); t.l.geometry.dispose(); t.l.material.dispose(); G.tracers.splice(i, 1); }
  }
  for (let i = G.parts.length - 1; i >= 0; i--) {
    const p = G.parts[i]; p.life -= dt;
    if (p.flash) { if (p.life <= 0) { G.scene.remove(p.m); G.parts.splice(i, 1); } continue; }
    if (p.grow) { p.grow.scale.setScalar(clamp(1 - p.life / 0.15, 0.3, 1)); if (p.life <= 0) { p.grow.scale.setScalar(1); G.parts.splice(i, 1); } continue; }
    p.v.y -= 15 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += dt * 6; p.m.rotation.y += dt * 4;
    p.m.scale.setScalar(Math.max(0.01, p.life * (p.sz || 1)));
    if (p.m.position.y < 0) { p.m.position.y = 0; p.v.y *= -0.4; p.v.x *= 0.7; p.v.z *= 0.7; }
    if (p.life <= 0) { G.scene.remove(p.m); G.parts.splice(i, 1); }
  }
  // sun follows player for shadows
  const pp = G.player.pos;
  G.sun.position.set(pp.x + 40, pp.y + 80, pp.z + 25); G.sun.target.position.set(pp.x, pp.y, pp.z);
  // win check
  if (G.mode === 'br' && !G.over && G.player.alive) {
    const alive = G.fighters.filter((f) => f.alive).length;
    if (alive === 1) { centerMsg('', 0); showResults(true); }
  }
  updateHud(dt);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (screen === 'lobby') { updateLobby(dt); renderer.render(lobby.scene, lobbyCam); }
  else if (G) {
    if (!G.paused) updateGame(dt);
    else if (G.over) {
      // victory / defeat camera: orbit slowly around the player
      const p = G.player; G.orbit += dt * 0.35;
      camera.fov = 60; camera.updateProjectionMatrix();
      camera.position.set(p.pos.x + Math.sin(G.orbit) * 5.5, p.pos.y + 2.2, p.pos.z + Math.cos(G.orbit) * 5.5);
      camera.lookAt(p.pos.x, p.pos.y + 1.2, p.pos.z);
      if (p.alive) { p.m.root.visible = true; p.m.root.rotation.y = G.orbit; animateChar(p.m, { state: 'ground', speed: 0, t: 0, aimPitch: 0, holding: 'gun', emote: true, onGround: true }, dt); }
    }
    renderer.render(G.scene, camera);
  }
}

// ====================================================================== BOOT
resize();
makeThumbs();
setLobbyChar();
refreshTopbar();
setTab('play');
if (!save.nick) askNick(true);
requestAnimationFrame(frame);
(window as any).__shotz = { get G() { return G; }, step: (n: number) => { for (let i = 0; i < n && G && !G.paused; i++) updateGame(0.05); } };
