// Player character built from a standard 64×64 humanoid skin (base layer + outer layer), with
// walk / swing animation, a first-person arm, and helpers to load a custom skin PNG.
import * as THREE from 'three';
import { DEFAULT_SKIN } from './skin-default';

const PX = 1.8 / 32; // 32 skin pixels tall = 1.8 m

export function loadSkinTexture(url: string): THREE.Texture {
  const t = new THREE.TextureLoader().load(url);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface SavedSkin { id: string; name: string; url: string; }

/** Skin library (the built-in one is always first). */
export function skinLibrary(): SavedSkin[] {
  let list: SavedSkin[] = [];
  try { list = JSON.parse(localStorage.getItem('orbia.skins') || '[]'); } catch { /* ignore */ }
  return [{ id: 'default', name: 'Original', url: DEFAULT_SKIN }, ...list];
}
export function saveSkinLibrary(list: SavedSkin[]) {
  localStorage.setItem('orbia.skins', JSON.stringify(list.filter(s => s.id !== 'default')));
}
export function selectedSkinId(): string { return localStorage.getItem('orbia.skinId') || 'default'; }
export function currentSkinURL(): string {
  const id = selectedSkinId();
  return skinLibrary().find(s => s.id === id)?.url ?? DEFAULT_SKIN;
}
export function playerName(): string { return localStorage.getItem('orbia.name') || 'Jugador'; }

/** Validates a skin image (64×64 or legacy 64×32) and returns a 64×64 data URL. */
export function normalizeSkin(dataUrl: string): Promise<string | null> {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) return res(null);
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      if (img.height === 32) {
        // legacy skins: mirror right arm/leg into the left slots
        const flip = (sx: number, sy: number, dx: number, dy: number) => { g.save(); g.translate(dx + 16, dy); g.scale(-1, 1); g.drawImage(img, sx, sy, 16, 16, 0, 0, 16, 16); g.restore(); };
        flip(0, 16, 16, 48); flip(40, 16, 32, 48);
      }
      res(c.toDataURL('image/png'));
    };
    img.onerror = () => res(null);
    img.src = dataUrl;
  });
}

/** Name tag sprite shown above the character. */
export function nameTag(name: string): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 34px system-ui, sans-serif';
  const w = Math.min(250, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); (g as any).roundRect?.((256 - w) / 2, 6, w, 52, 12); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.25; s.renderOrder = 20;
  return s;
}

/** Box with UVs laid out like a skin: texture offset (u,v), size w×h×d in skin pixels. */
function skinBox(tex: THREE.Texture, u: number, v: number, w: number, h: number, d: number, inflate = 0, overlay = false): THREE.Mesh {
  const g = new THREE.BoxGeometry((w + inflate) * PX, (h + inflate) * PX, (d + inflate) * PX);
  // three face order: +x (left side), -x (right side), +y (top), -y (bottom), +z (front), -z (back)
  const rects: [number, number, number, number][] = [
    [u + d + w, v + d, d, h],     // +x: character's left
    [u, v + d, d, h],             // -x: character's right
    [u + d, v, w, d],             // top
    [u + d + w, v, w, d],         // bottom
    [u + d, v + d, w, h],         // front
    [u + d + w + d, v + d, w, h], // back
  ];
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) {
    const [x, y, rw, rh] = rects[f];
    const u0 = x / 64, u1 = (x + rw) / 64, vt = 1 - y / 64, vb = 1 - (y + rh) / 64;
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), vb + uv.getY(i) * (vt - vb));
    }
  }
  const m = new THREE.MeshLambertMaterial({ map: tex, alphaTest: overlay ? 0.5 : 0.1, transparent: false, side: overlay ? THREE.DoubleSide : THREE.FrontSide });
  return new THREE.Mesh(g, m);
}

export interface Avatar { root: THREE.Group; head: THREE.Group; armR: THREE.Group; armL: THREE.Group; legR: THREE.Group; legL: THREE.Group; hand: THREE.Group; }

/** Builds the full character. Origin at the feet, facing +z. */
export function buildAvatar(tex: THREE.Texture): Avatar {
  const root = new THREE.Group();
  const part = (px: number, py: number, pz: number) => { const g = new THREE.Group(); g.position.set(px * PX, py * PX, pz * PX); root.add(g); return g; };
  // head: pivot at neck
  const head = part(0, 24, 0);
  const hb = skinBox(tex, 0, 0, 8, 8, 8); hb.position.y = 4 * PX; head.add(hb);
  const hat = skinBox(tex, 32, 0, 8, 8, 8, 1, true); hat.position.y = 4 * PX; head.add(hat);
  // body
  const body = part(0, 18, 0);
  body.add(skinBox(tex, 16, 16, 8, 12, 4));
  body.add(skinBox(tex, 16, 32, 8, 12, 4, 0.5, true));
  // arms: pivot at the shoulder
  const armR = part(-6, 22, 0), armL = part(6, 22, 0);
  const ar = skinBox(tex, 40, 16, 4, 12, 4); ar.position.y = -4 * PX; armR.add(ar);
  const ar2 = skinBox(tex, 40, 32, 4, 12, 4, 0.5, true); ar2.position.y = -4 * PX; armR.add(ar2);
  const al = skinBox(tex, 32, 48, 4, 12, 4); al.position.y = -4 * PX; armL.add(al);
  const al2 = skinBox(tex, 48, 48, 4, 12, 4, 0.5, true); al2.position.y = -4 * PX; armL.add(al2);
  // legs: pivot at the hip
  const legR = part(-2, 12, 0), legL = part(2, 12, 0);
  const lr = skinBox(tex, 0, 16, 4, 12, 4); lr.position.y = -6 * PX; legR.add(lr);
  const lr2 = skinBox(tex, 0, 32, 4, 12, 4, 0.5, true); lr2.position.y = -6 * PX; legR.add(lr2);
  const ll = skinBox(tex, 16, 48, 4, 12, 4); ll.position.y = -6 * PX; legL.add(ll);
  const ll2 = skinBox(tex, 0, 48, 4, 12, 4, 0.5, true); ll2.position.y = -6 * PX; legL.add(ll2);
  // a socket in the right hand for the held item
  const hand = new THREE.Group(); hand.position.set(0, -10 * PX, 1 * PX); armR.add(hand);
  return { root, head, armR, armL, legR, legL, hand };
}

/** First-person right arm (skin-textured), pointing into the screen. */
export function buildFPArm(tex: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const a = skinBox(tex, 40, 16, 4, 12, 4); const b = skinBox(tex, 40, 32, 4, 12, 4, 0.5, true);
  for (const m of [a, b]) { m.rotation.x = Math.PI / 2; m.position.z = 0.12; g.add(m); }
  g.scale.setScalar(0.62);
  return g;
}

/** Animates the avatar. walk: phase (radians), amount 0..1; swing 0..1; pitch for the head. */
export function animateAvatar(a: Avatar, walk: number, amount: number, swing: number, pitch: number, flying: boolean) {
  const s = Math.sin(walk) * 0.8 * amount;
  a.legR.rotation.x = s; a.legL.rotation.x = -s;
  a.armL.rotation.x = -s * 0.8;
  a.armR.rotation.x = s * 0.8 - Math.sin(swing * Math.PI) * 1.6 - (swing > 0 ? 0.3 : 0);
  a.armL.rotation.z = 0.06; a.armR.rotation.z = -0.06;
  a.head.rotation.x = -pitch * 0.8;
  if (flying) { a.legR.rotation.x = 0.15; a.legL.rotation.x = 0.05; a.armL.rotation.z = 0.4; a.armR.rotation.z = -0.4; }
}

/** Front-facing 2D preview (head + body + arms + legs) for menus. */
export function skinPreview(url: string, scale = 6, back = false): Promise<string> {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = 16 * scale; c.height = 32 * scale;
      const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
      const d = (sx: number, sy: number, w: number, h: number, dx: number, dy: number) => g.drawImage(img, sx, sy, w, h, dx * scale, dy * scale, w * scale, h * scale);
      if (back) {
        d(24, 8, 8, 8, 4, 0); d(56, 8, 8, 8, 4, 0);
        d(32, 20, 8, 12, 4, 8); d(32, 36, 8, 12, 4, 8);
        d(52, 20, 4, 12, 12, 8); d(52, 36, 4, 12, 12, 8);
        d(44, 52, 4, 12, 0, 8); d(60, 52, 4, 12, 0, 8);
        d(12, 20, 4, 12, 8, 20); d(12, 36, 4, 12, 8, 20);
        d(28, 52, 4, 12, 4, 20); d(12, 52, 4, 12, 4, 20);
        return res(c.toDataURL());
      }
      d(8, 8, 8, 8, 4, 0); d(40, 8, 8, 8, 4, 0);        // face + hat
      d(20, 20, 8, 12, 4, 8); d(20, 36, 8, 12, 4, 8);   // body + jacket
      d(44, 20, 4, 12, 0, 8); d(44, 36, 4, 12, 0, 8);   // right arm
      d(36, 52, 4, 12, 12, 8); d(52, 52, 4, 12, 12, 8); // left arm
      d(4, 20, 4, 12, 4, 20); d(4, 36, 4, 12, 4, 20);   // right leg
      d(20, 52, 4, 12, 8, 20); d(4, 52, 4, 12, 8, 20);  // left leg
      res(c.toDataURL());
    };
    img.src = url;
  });
}
