import * as THREE from 'three';
import { rng } from './noise.js';

const cache = {};
function canvas(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const once = (k, f) => cache[k] || (cache[k] = f());

/** Facade: one "floor" × one "bay" tile; white wall, recessed glass window. */
export const facadeTex = () => once('facade', () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = '#f2efe8'; g.fillRect(0, 0, w, h);
  const r = rng(3); for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.04})`; g.fillRect(r() * w, r() * h, 2, 2); }
  g.fillStyle = '#d8d3c8'; g.fillRect(0, h - 26, w, 8);                                // floor slab line
  const grd = g.createLinearGradient(0, 40, 0, 200); grd.addColorStop(0, '#2c3e4f'); grd.addColorStop(0.5, '#4f6d82'); grd.addColorStop(1, '#22313d');
  g.fillStyle = grd; g.fillRect(40, 40, 176, 160);                                     // glass
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(40, 40); g.lineTo(120, 40); g.lineTo(40, 140); g.fill();
  g.fillStyle = '#e6e1d6'; g.fillRect(126, 40, 4, 160); g.fillRect(40, 118, 176, 3);   // mullions
  g.fillStyle = '#c9c3b6'; g.fillRect(34, 200, 188, 8);                                // sill
}));
/** Emissive: lit windows (random per tile handled by repeating a 4×4 atlas). */
export const facadeLitTex = () => once('facadeLit', () => canvas(1024, 1024, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const r = rng(9);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    if (r() < 0.45) continue;
    const warm = r() < 0.7; g.fillStyle = warm ? `rgb(255,${190 + r() * 40},${120 + r() * 50})` : `rgb(${170 + r() * 40},${200 + r() * 30},255)`;
    g.globalAlpha = 0.5 + r() * 0.5; g.fillRect(x * 256 + 40, y * 256 + 40, 176, 160);
  }
  g.globalAlpha = 1;
}));
export const asphaltTex = () => once('asphalt', () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, w, h); const r = rng(5);
  for (let i = 0; i < 9000; i++) { const v = 40 + r() * 40; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  g.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(r() * w, r() * h, 20 + r() * 30, 8 + r() * 10, r() * 3, 0, 7); g.fill(); }
}));
/** Road with markings: u across (0..1 = 12 m), v along. */
export const roadTex = () => once('road', () => canvas(256, 512, (g, w, h) => {
  g.drawImage(asphaltTex().image, 0, 0, w, 256); g.drawImage(asphaltTex().image, 0, 256, w, 256);
  g.fillStyle = '#e8e2c0'; g.fillRect(8, 0, 4, h); g.fillRect(w - 12, 0, 4, h);
  g.fillStyle = '#e8c040'; g.fillRect(w / 2 - 5, 0, 3, h); g.fillRect(w / 2 + 2, 0, 3, h);
}));
export const woodTex = () => once('wood', () => canvas(256, 256, (g, w, h) => {
  const r = rng(7);
  for (let i = 0; i < 8; i++) { const b = 120 + r() * 40; g.fillStyle = `rgb(${b},${b * 0.72},${b * 0.48})`; g.fillRect(0, i * 32, w, 30); g.fillStyle = '#3a2a1a'; g.fillRect(0, i * 32 + 30, w, 2); }
  for (let i = 0; i < 400; i++) { g.strokeStyle = `rgba(60,35,15,${r() * 0.25})`; g.beginPath(); const y = r() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + r() * 4 - 2, w * 0.6, y + r() * 4 - 2, w, y); g.stroke(); }
}));
export const tileTex = () => once('tile', () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = '#e9e4da'; g.fillRect(0, 0, w, h); const r = rng(11);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 225 + r() * 20; g.fillStyle = `rgb(${v},${v - 4},${v - 12})`; g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
}));
export const metalTex = () => once('metal', () => canvas(128, 128, (g, w, h) => {
  for (let x = 0; x < w; x += 8) { g.fillStyle = x % 16 ? '#8a9298' : '#6e767c'; g.fillRect(x, 0, 8, h); }
  const r = rng(2); for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(120,70,30,${r() * 0.15})`; g.fillRect(r() * w, r() * h, 3, 6); }
}));
export const leafTex = () => once('leaf', () => canvas(128, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#5a6a2a'; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
  for (let i = 0; i < 46; i++) {
    const y = 10 + i * 10.5, len = (w / 2 - 4) * Math.sin(Math.PI * Math.min(1, (y / h) * 1.1 + 0.05));
    for (const s of [-1, 1]) {
      const grd = g.createLinearGradient(w / 2, y, w / 2 + s * len, y + 16); grd.addColorStop(0, '#3e6a1e'); grd.addColorStop(1, '#7aa83a');
      g.fillStyle = grd; g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + s * len * 0.6, y - 2, w / 2 + s * len, y + 16); g.quadraticCurveTo(w / 2 + s * len * 0.5, y + 6, w / 2, y + 5); g.fill();
    }
  }
}));
export const barkTex = () => once('bark', () => canvas(64, 256, (g, w, h) => {
  g.fillStyle = '#8a7558'; g.fillRect(0, 0, w, h); const r = rng(4);
  for (let y = 0; y < h; y += 10) { g.fillStyle = `rgba(50,35,20,${0.3 + r() * 0.3})`; g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(200,180,150,0.15)'; g.fillRect(0, y + 4, w, 2); }
}));
export const foamTex = () => once('foam', () => canvas(128, 128, (g, w, h) => {
  const r = rng(8); g.clearRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) { const x = w / 2 + (r() - 0.5) * w * 0.7, y = h / 2 + (r() - 0.5) * h * 0.7; const rad = 3 + r() * 12; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
}));
export const glowTex = () => once('glow', () => canvas(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,240,200,0.6)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}));
export const smokeTex = () => once('smoke', () => canvas(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}));
export function signTex(text, color = '#ff3a8a', bg = 'rgba(0,0,0,0)', font = 'bold 72px Georgia, serif') {
  return canvas(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 18; g.fillStyle = color; g.fillText(text, w / 2, h / 2);
    g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = 0.7; g.fillText(text, w / 2, h / 2);
  });
}
