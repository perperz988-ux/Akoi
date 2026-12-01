import { heightAt } from './terrain.js';

const CELL = 32;
/** Axis-aligned walls + walkable platforms, with a spatial hash. */
export class Collision {
  constructor() { this.walls = []; this.plats = []; this.wh = new Map(); this.ph = new Map(); }
  _ins(map, o) {
    for (let i = Math.floor(o.x0 / CELL); i <= Math.floor(o.x1 / CELL); i++)
      for (let j = Math.floor(o.z0 / CELL); j <= Math.floor(o.z1 / CELL); j++) {
        const k = i * 4096 + j; let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(o);
      }
  }
  _q(map, x, z) { return map.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) || EMPTY; }
  /** Solid box (center, size). */
  box(cx, cy, cz, sx, sy, sz, tag) {
    const o = { x0: cx - sx / 2, x1: cx + sx / 2, y0: cy - sy / 2, y1: cy + sy / 2, z0: cz - sz / 2, z1: cz + sz / 2, tag };
    this.walls.push(o); this._ins(this.wh, o); return o;
  }
  /** Walkable surface at height y (optionally a ramp along x or z). */
  plat(x0, x1, z0, z1, y, ramp) {
    const o = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y, ramp };
    this.plats.push(o); this._ins(this.ph, o); return o;
  }
  platY(p, x, z) {
    if (!p.ramp) return p.y;
    const r = p.ramp; const t = r.axis === 'x' ? (x - r.a) / (r.b - r.a) : (z - r.a) / (r.b - r.a);
    return r.y0 + (r.y1 - r.y0) * Math.min(1, Math.max(0, t));
  }
  /** Highest ground (terrain or platform) at or below yRef + step. */
  ground(x, z, yRef = 1e9, step = 0.75) {
    let g = heightAt(x, z);
    for (const p of this._q(this.ph, x, z)) {
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
      const y = this.platY(p, x, z);
      if (y > g && y <= yRef + step) g = y;
    }
    return g;
  }
  onPlatform(x, z, y) {
    for (const p of this._q(this.ph, x, z)) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && Math.abs(this.platY(p, x, z) - y) < 0.3) return true;
    return false;
  }
  /** Push a vertical cylinder (x,z,radius, feet y, height) out of walls. Returns {x,z,hit}. */
  resolve(x, z, r, y = 0, h = 1.8) {
    let hit = false;
    for (let it = 0; it < 2; it++) {
      for (const w of this._q(this.wh, x, z)) {
        if (y + h <= w.y0 || y >= w.y1 - 0.05) continue;
        const cx = Math.max(w.x0, Math.min(x, w.x1)), cz = Math.max(w.z0, Math.min(z, w.z1));
        const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-6) { const d = Math.sqrt(d2), k = (r - d) / d; x += dx * k; z += dz * k; }
        else { // center inside box: push along the smallest axis
          const l = x - w.x0 + r, rr = w.x1 - x + r, b = z - w.z0 + r, t = w.z1 - z + r, m = Math.min(l, rr, b, t);
          if (m === l) x = w.x0 - r; else if (m === rr) x = w.x1 + r; else if (m === b) z = w.z0 - r; else z = w.z1 + r;
        }
      }
    }
    return { x, z, hit };
  }
  /** Ray (origin o, dir d normalized) vs walls; returns distance or Infinity. */
  raycast(o, d, maxD) {
    let best = maxD;
    const steps = Math.ceil(maxD / CELL) + 1; const seen = new Set();
    for (let s = 0; s <= steps; s++) {
      const px = o.x + d.x * s * CELL, pz = o.z + d.z * s * CELL;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        for (const w of this._q(this.wh, px + ox * CELL, pz + oz * CELL)) {
          if (seen.has(w)) continue; seen.add(w);
          const t = rayBox(o, d, w); if (t < best) best = t;
        }
      }
    }
    return best;
  }
}
const EMPTY = [];
function rayBox(o, d, b) {
  let t0 = 0, t1 = 1e9;
  for (const [oo, dd, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(dd) < 1e-8) { if (oo < lo || oo > hi) return Infinity; continue; }
    let a = (lo - oo) / dd, c = (hi - oo) / dd; if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return Infinity;
  }
  return t0;
}
