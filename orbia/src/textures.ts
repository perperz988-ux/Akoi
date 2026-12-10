// Procedural textures: terrain micro-detail, grass/flower atlas, clouds, moon, and UI item icons.
import * as THREE from 'three';
import { Simplex, mulberry32 } from './noise';
import { item } from './items';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

/** Tileable grayscale detail (two channels: R fine grit, G larger blotches), used tri-planar. */
export function detailTexture(): THREE.Texture {
  const S = 256, n = new Simplex(9), [c, g] = canvas(S, S);
  const img = g.createImageData(S, S);
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // torus mapping → seamless tiling
    const a = (x / S) * TAU, b = (y / S) * TAU;
    const px = Math.cos(a), py = Math.sin(a), pz = Math.cos(b), pw = Math.sin(b);
    const f1 = n.fbm(px * 4 + pz * 0.3, py * 4, pz * 4 + pw * 4, 4) * 0.5 + 0.5;
    const f2 = n.fbm(px * 1.3 + 9, py * 1.3 + pw, pz * 1.3, 3) * 0.5 + 0.5;
    const gr = Math.random();
    const i = (y * S + x) * 4;
    img.data[i] = Math.min(255, (f1 * 0.75 + gr * 0.25) * 255);
    img.data[i + 1] = f2 * 255;
    img.data[i + 2] = n.fbm(px * 9, py * 9, pz * 9 + pw * 9, 2) * 127 + 128;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 4 cells: grass blades, red flowers, yellow flowers, blue flowers. Alpha-tested. */
export function grassTexture(): THREE.Texture {
  const W = 64, [c, g] = canvas(W * 4, W);
  const rnd = mulberry32(3);
  for (let cell = 0; cell < 4; cell++) {
    const ox = cell * W;
    const blades = cell === 0 ? 22 : 12;
    for (let b = 0; b < blades; b++) {
      const x0 = ox + 6 + rnd() * (W - 12), h = W * (0.45 + rnd() * 0.55), bend = (rnd() - 0.5) * 16;
      const w = 2 + rnd() * 2.5;
      const shade = 150 + rnd() * 105;
      g.fillStyle = `rgb(${shade * 0.85 | 0},${shade | 0},${shade * 0.7 | 0})`;
      g.beginPath(); g.moveTo(x0 - w, W); g.quadraticCurveTo(x0 + bend * 0.3, W - h * 0.6, x0 + bend, W - h); g.quadraticCurveTo(x0 + bend * 0.3 + 1, W - h * 0.6, x0 + w, W); g.fill();
    }
    if (cell > 0) {
      const cols = ['', '#d8283a', '#f2d23a', '#5a7af0'][cell];
      for (let f = 0; f < 5; f++) {
        const x = ox + 10 + rnd() * (W - 20), y = 10 + rnd() * 22;
        g.strokeStyle = '#4c7a2c'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 6, W); g.stroke();
        g.fillStyle = cols;
        for (let p = 0; p < 5; p++) { const a = p * 1.256; g.beginPath(); g.arc(x + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5, 3, 0, 7); g.fill(); }
        g.fillStyle = '#f8e070'; g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Cloud field on the sphere: R = coverage/density (billowy cumulus with domain warp), G = height
 *  of the cloud top (domes), equirectangular. The shader slices it into stacked shells for volume. */
export function cloudTexture(seed: number): THREE.Texture {
  const W = 768, Hh = 384, n = new Simplex(seed + 55), m = new Simplex(seed + 91), [c, g] = canvas(W, Hh);
  const img = g.createImageData(W, Hh);
  for (let y = 0; y < Hh; y++) {
    const lat = (y / Hh - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2;
      let px = cl * Math.cos(lon), py = sl, pz = cl * Math.sin(lon);
      // domain warp → swirling, uneven shapes instead of uniform blobs
      const wx = m.noise(px * 2, py * 2, pz * 2) * 0.22, wy = m.noise(px * 2 + 5, py * 2, pz * 2) * 0.22;
      px += wx; py += wy; pz -= wx;
      const big = n.fbm(px * 2.2, py * 2.2, pz * 2.2, 3) * 0.5 + 0.5;            // weather systems
      let puff = 0, a = 1, f = 7, tot = 0;                                          // billows (1 - |noise|)
      for (let o = 0; o < 4; o++) { puff += (1 - Math.abs(m.noise(px * f, py * f, pz * f))) * a; tot += a; a *= 0.5; f *= 2.1; }
      puff /= tot;
      let v = big * 0.62 + puff * 0.55 - 0.62;
      v = Math.max(0, Math.min(1, v * 3.4));
      const i = (y * W + x) * 4;
      img.data[i] = v * 255;
      img.data[i + 1] = Math.min(255, Math.sqrt(v) * 255 * (0.75 + 0.25 * puff));
      img.data[i + 2] = puff * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Tileable fine "wisps" that erode cloud edges (R) and break up the tops (G). */
export function cloudDetailTexture(): THREE.Texture {
  const S = 128, n = new Simplex(4242), [c, g] = canvas(S, S);
  const img = g.createImageData(S, S); const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = (x / S) * TAU, b = (y / S) * TAU;
    const px = Math.cos(a), py = Math.sin(a), pz = Math.cos(b), pw = Math.sin(b);
    const f1 = 1 - Math.abs(n.fbm(px * 2 + pw, py * 2, pz * 2, 3));
    const f2 = n.fbm(px * 3, py * 3 + pz, pw * 3, 3) * 0.5 + 0.5;
    const i = (y * S + x) * 4;
    img.data[i] = f1 * 255; img.data[i + 1] = f2 * 255; img.data[i + 2] = 0; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Wood panel like real tongue-and-groove boards: vertical boards in honey/oak tones, each slightly
 *  rounded with a dark groove between them, fine straight grain along the board. Tiles every metre.
 *  `dark` gives a walnut version for door and window frames. */
export function plankTexture(dark = false): THREE.Texture {
  const S = 512, B = 8, bw = S / B, [c, g] = canvas(S, S), n = new Simplex(dark ? 31 : 17), rnd = mulberry32(dark ? 5 : 12);
  const img = g.createImageData(S, S);
  const light = dark ? [118, 78, 46] : [214, 158, 96], deep = dark ? [82, 50, 28] : [178, 114, 58];
  const boards = Array.from({ length: B }, () => ({ mix: rnd(), off: rnd() * 50, streak: 0.6 + rnd() * 0.8 }));
  const TAU = Math.PI * 2;
  for (let x = 0; x < S; x++) {
    const bi = Math.floor(x / bw), bd = boards[bi], bx = (x - bi * bw) / bw; // 0..1 across the board
    const base = [0, 1, 2].map(k => light[k] * (1 - bd.mix) + deep[k] * bd.mix);
    // rounded board: lighter in the middle, shaded toward the edges, groove at the joint
    const round = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, bx))), 0.35);
    let edge = 0.62 + 0.38 * round;
    const gd = Math.min(bx, 1 - bx) * bw;
    if (gd < 1.3) edge = 0.28 + gd * 0.12;
    for (let y = 0; y < S; y++) {
      // tileable vertically: the grain runs along y around a circle
      const a = (y / S) * TAU, cy = Math.cos(a), sy = Math.sin(a);
      const gx = bx * 7 + n.noise(cy * 0.7, sy * 0.7, bi * 3.3) * 0.9 + bd.off;
      const grain = 0.5 + 0.5 * Math.sin(gx * TAU * 1.3 + n.noise(cy * 1.5, sy * 1.5, bi * 1.7 + bx * 2) * 2.4);
      const fine = n.noise(bx * 60 + bi * 9, cy * 2.2, sy * 2.2) * 0.5 + 0.5;            // thin streaks
      const blotch = n.noise(cy * 1.1, sy * 1.1, bi * 5 + bx) * 0.5 + 0.5;
      const l = edge * (0.9 + 0.1 * blotch) * (1 - Math.pow(grain, 5) * 0.16 * bd.streak - fine * 0.09);
      const i = (y * S + x) * 4;
      img.data[i] = Math.min(255, base[0] * l);
      img.data[i + 1] = Math.min(255, base[1] * l);
      img.data[i + 2] = Math.min(255, base[2] * l);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}

export function moonTexture(): THREE.Texture {
  const W = 256, Hh = 128, [c, g] = canvas(W, Hh), n = new Simplex(77), rnd = mulberry32(8);
  const img = g.createImageData(W, Hh);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const lat = (y / Hh - 0.5) * Math.PI, lon = (x / W) * Math.PI * 2;
    const v = n.fbm(Math.cos(lat) * Math.cos(lon) * 3, Math.sin(lat) * 3, Math.cos(lat) * Math.sin(lon) * 3, 4) * 0.5 + 0.5;
    const i = (y * W + x) * 4, s = 150 + v * 90;
    img.data[i] = s; img.data[i + 1] = s; img.data[i + 2] = s * 0.97; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 40; k++) {
    const x = rnd() * W, y = Hh * 0.15 + rnd() * Hh * 0.7, r = 2 + rnd() * rnd() * 14;
    g.fillStyle = 'rgba(60,60,60,0.25)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.arc(x - 1, y - 1, r, 0, 7); g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------- UI icons
const iconCache = new Map<number, string>();
function hex(c: number, k = 1) { return `rgb(${((c >> 16) & 255) * k | 0},${((c >> 8) & 255) * k | 0},${(c & 255) * k | 0})`; }

export function itemIcon(id: number): string {
  const c0 = iconCache.get(id); if (c0) return c0;
  const d = item(id); const [c, g] = canvas(48, 48);
  if (d) {
    const col = d.color;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const handle = () => { g.strokeStyle = '#6b4d2e'; g.lineWidth = 5; g.beginPath(); g.moveTo(12, 40); g.lineTo(34, 16); g.stroke(); };
    switch (d.icon) {
      case 'ball': {
        const gr = g.createRadialGradient(18, 16, 3, 24, 24, 20);
        gr.addColorStop(0, hex(col, 1.3)); gr.addColorStop(0.7, hex(col)); gr.addColorStop(1, hex(col, 0.55));
        g.fillStyle = gr; g.beginPath(); g.arc(24, 25, 17, 0, 7); g.fill();
        if (d.id === 16) { g.shadowColor = '#ffd070'; g.shadowBlur = 12; g.fill(); }
        break;
      }
      case 'rocket': {
        g.save(); g.translate(24, 24); g.rotate(Math.PI / 4);
        g.fillStyle = '#e53935'; g.beginPath(); g.moveTo(-9, 10); g.lineTo(-15, 18); g.lineTo(-6, 16); g.fill(); g.beginPath(); g.moveTo(9, 10); g.lineTo(15, 18); g.lineTo(6, 16); g.fill();
        g.fillStyle = '#eceff1'; g.beginPath(); g.moveTo(0, -20); g.quadraticCurveTo(10, -8, 8, 14); g.lineTo(-8, 14); g.quadraticCurveTo(-10, -8, 0, -20); g.fill();
        g.fillStyle = '#e53935'; g.beginPath(); g.moveTo(0, -20); g.quadraticCurveTo(6, -14, 6.5, -10); g.lineTo(-6.5, -10); g.quadraticCurveTo(-6, -14, 0, -20); g.fill();
        g.fillStyle = '#4fc3f7'; g.beginPath(); g.arc(0, -2, 4, 0, 7); g.fill();
        g.fillStyle = '#ffb030'; g.beginPath(); g.moveTo(-5, 15); g.lineTo(0, 24); g.lineTo(5, 15); g.fill();
        g.restore(); break;
      }
      case 'phone': {
        g.fillStyle = '#15181f'; g.beginPath(); if ((g as any).roundRect) (g as any).roundRect(13, 4, 22, 40, 5); else g.rect(13, 4, 22, 40); g.fill();
        const gr = g.createLinearGradient(15, 8, 33, 40); gr.addColorStop(0, '#4f8cff'); gr.addColorStop(1, '#19c2a0');
        g.fillStyle = gr; g.fillRect(15.5, 8, 17, 31);
        g.fillStyle = 'rgba(255,255,255,.85)'; for (let k = 0; k < 4; k++) g.fillRect(17.5 + (k % 2) * 7.5, 18 + Math.floor(k / 2) * 8, 5, 5);
        g.fillStyle = '#fff'; g.fillRect(18, 11, 12, 3);
        g.fillStyle = '#555'; g.fillRect(21, 41, 6, 1.5);
        break;
      }
      case 'planks': case 'window': case 'doorframe': case 'door': {
        // a little panel of vertical honey boards with grooves
        for (let b = 0; b < 6; b++) {
          const x = 4 + b * (40 / 6);
          const gr = g.createLinearGradient(x, 0, x + 40 / 6, 0);
          const col = ['#d79c5e', '#c98d50', '#dca466', '#c4884c', '#d39858', '#cf9455'][b];
          gr.addColorStop(0, 'rgba(90,55,25,1)'); gr.addColorStop(0.15, col); gr.addColorStop(0.5, '#e4b276'); gr.addColorStop(0.85, col); gr.addColorStop(1, 'rgba(90,55,25,1)');
          g.fillStyle = gr; g.fillRect(x, 4, 40 / 6, 40);
          g.strokeStyle = 'rgba(120,70,30,.35)'; g.lineWidth = 0.6;
          g.beginPath(); g.moveTo(x + 2.2, 4); g.bezierCurveTo(x + 3, 18, x + 1.6, 30, x + 2.6, 44); g.stroke();
          g.beginPath(); g.moveTo(x + 4.4, 4); g.bezierCurveTo(x + 4, 16, x + 5, 32, x + 4.3, 44); g.stroke();
        }
        if (d.icon === 'window') {
          g.fillStyle = '#6a4428'; g.fillRect(12, 13, 24, 22);
          g.fillStyle = '#2c3644'; g.fillRect(14.5, 15.5, 19, 17);
          g.fillStyle = '#6a4428'; g.fillRect(23, 15.5, 2, 17); g.fillRect(14.5, 23, 19, 2);
          g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(16, 17, 4, 4);
        } else if (d.icon === 'door') {
          g.fillStyle = '#6a4428'; g.fillRect(11, 9, 3, 35); g.fillRect(34, 9, 3, 35); g.fillRect(11, 9, 26, 3);
          g.fillStyle = '#8a5a32'; g.fillRect(14, 12, 20, 32);
          g.strokeStyle = 'rgba(50,28,12,.7)'; g.lineWidth = 1; for (let x = 19; x < 34; x += 5) { g.beginPath(); g.moveTo(x, 12); g.lineTo(x, 44); g.stroke(); }
          g.fillStyle = '#f0c24a'; g.beginPath(); g.arc(30, 29, 1.8, 0, 7); g.fill();
        } else if (d.icon === 'doorframe') {
          g.fillStyle = '#1d2430'; g.fillRect(14, 12, 20, 32);
          g.fillStyle = '#6a4428'; g.fillRect(11, 9, 3, 35); g.fillRect(34, 9, 3, 35); g.fillRect(11, 9, 26, 3);
        }
        g.strokeStyle = 'rgba(40,25,10,.6)'; g.lineWidth = 1.5; g.strokeRect(4, 4, 40, 40);
        break;
      }
      case 'car': {
        g.fillStyle = '#d32f2f'; g.beginPath(); g.moveTo(5, 30); g.lineTo(9, 22); g.lineTo(16, 21); g.lineTo(21, 14); g.lineTo(32, 14); g.lineTo(37, 21); g.lineTo(43, 23); g.lineTo(43, 32); g.lineTo(5, 32); g.closePath(); g.fill();
        g.fillStyle = '#9fc6d8'; g.beginPath(); g.moveTo(22, 16); g.lineTo(26, 16); g.lineTo(26, 21); g.lineTo(18.5, 21); g.closePath(); g.fill(); g.fillRect(28, 16, 4, 5);
        g.fillStyle = '#222'; for (const x of [14, 35]) { g.beginPath(); g.arc(x, 32, 5, 0, 7); g.fill(); }
        g.fillStyle = '#bbb'; for (const x of [14, 35]) { g.beginPath(); g.arc(x, 32, 2, 0, 7); g.fill(); }
        g.fillStyle = '#fff6c8'; g.fillRect(40, 24, 3, 3);
        break;
      }
      case 'stairs': {
        for (let n = 0; n < 4; n++) { g.fillStyle = n % 2 ? '#c98d50' : '#d79c5e'; g.fillRect(6 + n * 9, 40 - (n + 1) * 9, 36 - n * 9, 9); g.fillStyle = '#e4b276'; g.fillRect(6 + n * 9, 40 - (n + 1) * 9, 36 - n * 9, 2); }
        g.strokeStyle = 'rgba(70,40,15,.6)'; g.lineWidth = 1; g.strokeRect(6, 4, 36, 36); break;
      }
      case 'bed': {
        g.fillStyle = '#7a4e2a'; g.fillRect(4, 14, 5, 26); g.fillRect(4, 32, 40, 5); g.fillRect(39, 24, 5, 16);
        g.fillStyle = '#f2efe6'; g.fillRect(9, 22, 10, 10);
        g.fillStyle = '#b8323a'; g.fillRect(18, 24, 21, 9); g.fillStyle = '#d24a52'; g.fillRect(18, 24, 21, 3); break;
      }
      case 'house': {
        g.fillStyle = '#d79c5e'; g.fillRect(9, 22, 30, 20);
        g.fillStyle = '#8a3a2a'; g.beginPath(); g.moveTo(4, 24); g.lineTo(24, 6); g.lineTo(44, 24); g.closePath(); g.fill();
        g.fillStyle = '#6a4428'; g.fillRect(20, 29, 8, 13); g.fillStyle = '#2c3644'; g.fillRect(31, 27, 6, 6); g.fillRect(11, 27, 6, 6); break;
      }
      case 'wool': g.fillStyle = '#f4f1ea'; for (const [x, y] of [[17, 20], [29, 19], [23, 30], [14, 30], [33, 30]]) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); } g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 1; g.beginPath(); g.arc(23, 25, 14, 0, 7); g.stroke(); break;
      case 'honey': {
        g.fillStyle = 'rgba(220,235,245,.9)'; g.beginPath(); if ((g as any).roundRect) (g as any).roundRect(12, 12, 24, 30, 5); else g.rect(12, 12, 24, 30); g.fill();
        g.fillStyle = '#f2a51a'; g.fillRect(14, 20, 20, 20); g.fillStyle = '#ffc94a'; g.fillRect(16, 22, 5, 14);
        g.fillStyle = '#8a5a32'; g.fillRect(14, 7, 20, 6); break;
      }
      case 'stick': g.strokeStyle = hex(col); g.lineWidth = 5; g.beginPath(); g.moveTo(12, 38); g.lineTo(36, 10); g.stroke(); break;
      case 'lump': g.fillStyle = hex(col); g.beginPath(); g.moveTo(10, 30); g.lineTo(18, 12); g.lineTo(34, 10); g.lineTo(40, 28); g.lineTo(28, 40); g.closePath(); g.fill(); g.fillStyle = hex(col, 1.4); g.fillRect(20, 16, 6, 4); break;
      case 'ingot': g.fillStyle = hex(col, 0.8); g.beginPath(); g.moveTo(6, 32); g.lineTo(14, 20); g.lineTo(42, 20); g.lineTo(42, 32); g.closePath(); g.fill(); g.fillStyle = hex(col, 1.15); g.fillRect(14, 20, 28, 6); break;
      case 'gem': g.fillStyle = hex(col); g.beginPath(); g.moveTo(24, 6); g.lineTo(40, 20); g.lineTo(24, 42); g.lineTo(8, 20); g.closePath(); g.fill(); g.fillStyle = hex(col, 1.4); g.beginPath(); g.moveTo(24, 6); g.lineTo(30, 20); g.lineTo(18, 20); g.closePath(); g.fill(); break;
      case 'torch': g.strokeStyle = '#6b4d2e'; g.lineWidth = 5; g.beginPath(); g.moveTo(24, 42); g.lineTo(24, 16); g.stroke(); g.fillStyle = '#ffb030'; g.shadowColor = '#ffa000'; g.shadowBlur = 10; g.beginPath(); g.ellipse(24, 12, 5, 8, 0, 0, 7); g.fill(); break;
      case 'pick': handle(); g.strokeStyle = hex(col); g.lineWidth = 6; g.beginPath(); g.moveTo(14, 10); g.quadraticCurveTo(30, 6, 40, 24); g.stroke(); break;
      case 'axe': handle(); g.fillStyle = hex(col); g.beginPath(); g.moveTo(28, 10); g.lineTo(42, 14); g.lineTo(38, 28); g.lineTo(30, 22); g.closePath(); g.fill(); break;
      case 'shovel': handle(); g.fillStyle = hex(col); g.beginPath(); g.ellipse(36, 13, 6, 9, Math.PI / 4, 0, 7); g.fill(); break;
      case 'sword': g.strokeStyle = hex(col); g.lineWidth = 6; g.beginPath(); g.moveTo(16, 32); g.lineTo(40, 8); g.stroke(); g.strokeStyle = '#6b4d2e'; g.lineWidth = 5; g.beginPath(); g.moveTo(8, 40); g.lineTo(16, 32); g.stroke(); g.strokeStyle = '#555'; g.beginPath(); g.moveTo(10, 28); g.lineTo(20, 38); g.stroke(); break;
      case 'fruit': g.fillStyle = hex(col); g.beginPath(); g.arc(24, 27, 14, 0, 7); g.fill(); g.fillStyle = '#4c8a30'; g.beginPath(); g.ellipse(28, 11, 6, 3, -0.5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.arc(19, 22, 4, 0, 7); g.fill(); break;
      case 'meat': g.fillStyle = hex(col); g.beginPath(); g.ellipse(22, 22, 14, 11, -0.6, 0, 7); g.fill(); g.strokeStyle = '#eee'; g.lineWidth = 5; g.beginPath(); g.moveTo(30, 30); g.lineTo(40, 40); g.stroke(); break;
      case 'bread': g.fillStyle = hex(col); g.beginPath(); g.ellipse(24, 26, 18, 10, 0, 0, 7); g.fill(); g.strokeStyle = hex(col, 0.7); g.lineWidth = 2; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(14 + k * 8, 20); g.lineTo(18 + k * 8, 30); g.stroke(); } break;
    }
  }
  const url = c.toDataURL();
  iconCache.set(id, url);
  return url;
}
