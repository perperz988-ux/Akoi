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

/** Real-looking sawn planks, 1 m × 1 m: five tight boards (no gaps), long grain, growth rings, the odd
 *  knot, butt joints and nail heads. Light oak by default; `dark` for frames and trim. */
export function plankTexture(dark = false): THREE.Texture {
  const S = 512, B = 5, bh = S / B, [c, g] = canvas(S, S), n = new Simplex(dark ? 31 : 17), rnd = mulberry32(dark ? 5 : 12);
  const img = g.createImageData(S, S);
  const base = dark ? [104, 70, 44] : [184, 138, 88];
  const boards = Array.from({ length: B }, () => ({
    tone: 0.86 + rnd() * 0.24, hue: (rnd() - 0.5) * 0.08, joint: rnd() < 0.7 ? 0.15 + rnd() * 0.7 : -1, off: rnd() * 100,
    ring: 18 + rnd() * 26, knots: Array.from({ length: rnd() < 0.55 ? 1 : 0 }, () => [rnd(), 0.25 + rnd() * 0.5, 5 + rnd() * 7]),
  }));
  for (let y = 0; y < S; y++) {
    const bi = Math.min(B - 1, Math.floor(y / bh)), bd = boards[bi], by = (y - bi * bh) / bh; // 0..1 across the board
    for (let x = 0; x < S; x++) {
      const u = x / S;
      // tileable horizontally: grain uses a circle around x
      const a = u * Math.PI * 2, cx = Math.cos(a) * 1.6, sx = Math.sin(a) * 1.6;
      // long, nearly straight grain that drifts slowly along the board
      const warp = n.noise(cx * 0.45, sx * 0.45, bi * 3.1 + by * 0.4) * 1.1 + n.noise(cx * 1.4, sx * 1.4, bi * 7 + by * 0.8) * 0.25;
      let ringPos = (by * 2 - 1) * bd.ring * 0.5 + warp + bd.off;
      // knots bend the rings around them
      let k = 0;
      for (const [kx, ky, kr] of bd.knots) {
        const dx = (u - kx) * S, dy = (by - ky) * bh, d = Math.hypot(dx * 0.55, dy);
        if (d < kr * 4) ringPos += Math.max(0, 1 - d / (kr * 4)) * 10 * Math.sign(dy || 1);
        if (d < kr) k = Math.max(k, 1 - d / kr);
      }
      const rings = 0.5 + 0.5 * Math.sin(ringPos * Math.PI * 2 / 3.2);
      const late = Math.pow(rings, 6);                         // dark latewood lines
      const fine = n.noise(cx * 2.5, sx * 2.5, by * 95 + bi * 11) * 0.5 + 0.5; // pore streaks along the grain
      let l = bd.tone * (1 - late * 0.22 - fine * 0.07) * (0.96 + 0.08 * n.noise(cx * 0.8, sx * 0.8, bi));
      // board edges: a hairline seam (boards touch, no gap) with slightly worn arrises
      const edge = Math.min(by, 1 - by) * bh;
      if (edge < 1.2) l *= 0.62; else if (edge < 3) l *= 0.9;
      // butt joint where two boards meet end to end
      if (bd.joint > 0) {
        const jd = Math.abs(u - bd.joint) * S;
        if (jd < 1) l *= 0.58; else if (jd < 2.5) l *= 0.9;
        // two nail heads beside the joint
        for (const side of [-1, 1]) for (const ny of [0.3, 0.7]) {
          const nd = Math.hypot((u - bd.joint) * S - side * 9, (by - ny) * bh);
          if (nd < 2.6) l = 0.34 + nd * 0.04;
        }
      }
      if (k > 0) l *= 1 - k * 0.55;
      const i = (y * S + x) * 4;
      img.data[i] = Math.min(255, base[0] * l * (1 + bd.hue));
      img.data[i + 1] = Math.min(255, base[1] * l);
      img.data[i + 2] = Math.min(255, base[2] * l * (1 - bd.hue));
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
      case 'planks': case 'window': case 'doorframe': {
        // a little plank face: tight boards with grain
        g.fillStyle = '#b88a58'; g.fillRect(4, 4, 40, 40);
        for (let b = 0; b < 5; b++) {
          g.fillStyle = ['#c09262', '#ad7f4f', '#b98b5a', '#a97b4c', '#bf9160'][b]; g.fillRect(4, 4 + b * 8, 40, 8);
          g.strokeStyle = 'rgba(80,50,25,.35)'; g.lineWidth = 0.8;
          for (let l = 0; l < 2; l++) { g.beginPath(); g.moveTo(4, 6.5 + b * 8 + l * 3); g.bezierCurveTo(16, 5 + b * 8 + l * 3, 30, 9 + b * 8 + l * 3, 44, 6.5 + b * 8 + l * 3); g.stroke(); }
          g.fillStyle = 'rgba(60,35,15,.55)'; g.fillRect(4, 4 + b * 8 + 7.4, 40, 0.6);
        }
        if (d.icon === 'window') {
          g.fillStyle = '#6a4428'; g.fillRect(12, 13, 24, 22);
          g.fillStyle = '#2c3644'; g.fillRect(14.5, 15.5, 19, 17);
          g.fillStyle = '#6a4428'; g.fillRect(23, 15.5, 2, 17); g.fillRect(14.5, 23, 19, 2);
          g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(16, 17, 4, 4);
        } else if (d.icon === 'doorframe') {
          g.fillStyle = '#1d2430'; g.fillRect(14, 12, 20, 32);
          g.fillStyle = '#6a4428'; g.fillRect(11, 9, 3, 35); g.fillRect(34, 9, 3, 35); g.fillRect(11, 9, 26, 3);
        }
        g.strokeStyle = 'rgba(40,25,10,.6)'; g.lineWidth = 1.5; g.strokeRect(4, 4, 40, 40);
        break;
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
