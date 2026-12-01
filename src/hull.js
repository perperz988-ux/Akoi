import * as THREE from 'three';

/**
 * Lofted planing hull. Length along +Z (bow at +L/2), gunwale at y = 0 (plus sheer), keel at y = -D.
 * Returns { hull, deck } geometries. Vertex colors: topsides / boot stripe / bottom paint.
 */
export function hullGeometry(L, B, D, { top = 0xf4f4f2, stripe = 0x16324f, bottom = 0x22303a, stripeY = [-0.45, -0.3], deadrise = 0.55 } = {}) {
  const NS = 28;
  // half cross-section (x factor of half-beam, y factor of depth), from keel to gunwale
  const sec = [[0, -1], [0.18, -1 + 0.18 * deadrise], [0.55, -0.55], [0.82, -0.36], [0.92, -0.3], [0.98, -0.12], [1, 0.05], [1, 0.12]];
  const P = sec.length;
  const cTop = new THREE.Color(top), cStr = new THREE.Color(stripe), cBot = new THREE.Color(bottom);
  const pos = [], col = [], idx = [];
  const ring = (t) => {
    const w = t < 0.55 ? 1 - (0.55 - t) * 0.12 : Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.55) / 0.45, 2.2)));
    const keel = t < 0.62 ? 0 : Math.pow((t - 0.62) / 0.38, 1.6) * 0.8;
    const sheer = Math.pow(t, 3) * 0.35;
    return { w: Math.max(w, 0.0), keel, sheer };
  };
  for (let s = 0; s <= NS; s++) {
    const t = s / NS, z = -L / 2 + t * L, { w, keel, sheer } = ring(t);
    for (let k = -(P - 1); k <= P - 1; k++) {
      const [fx, fy] = sec[Math.abs(k)];
      const x = Math.sign(k) * fx * (B / 2) * w;
      const y = fy < 0 ? fy * D * (1 - keel) : fy * D + sheer * D;
      pos.push(x, y + (fy >= 0 ? 0 : sheer * D * 0.3 * (1 + fy)), z);
      const yy = fy * D;
      const c = yy > stripeY[1] * D ? cTop : yy > stripeY[0] * D ? cStr : cBot;
      col.push(c.r, c.g, c.b);
    }
  }
  const W = 2 * P - 1;
  for (let s = 0; s < NS; s++) for (let k = 0; k < W - 1; k++) {
    const a = s * W + k, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // transom
  const base = pos.length / 3;
  pos.push(0, -D * 0.2, -L / 2); col.push(cTop.r, cTop.g, cTop.b);
  for (let k = 0; k < W - 1; k++) idx.push(base, k + 1, k);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  hull.setIndex(idx); hull.computeVertexNormals();

  // deck: strip between the two gunwales, slightly inset & lowered
  const dp = [], di = [], du = [];
  for (let s = 0; s <= NS; s++) {
    const t = s / NS, z = -L / 2 + t * L, { w, sheer } = ring(t);
    const x = (B / 2) * w * 0.96, y = 0.05 * D + sheer * D;
    dp.push(-x, y, z, x, y, z); du.push(0, z / 2, B / 2, z / 2);
  }
  for (let s = 0; s < NS; s++) { const a = s * 2; di.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const deck = new THREE.BufferGeometry();
  deck.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  deck.setAttribute('uv', new THREE.Float32BufferAttribute(du, 2));
  deck.setIndex(di); deck.computeVertexNormals();
  return { hull, deck, widthAt: (z) => (B / 2) * ring((z + L / 2) / L).w };
}
