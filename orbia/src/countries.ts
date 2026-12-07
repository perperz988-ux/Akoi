// Player-made countries: a name, colour, emblem and a border polygon drawn on the planet's surface.
// Borders are shown on the phone's map and in the world as a translucent coloured wall that
// follows the terrain; the HUD tells you when you cross into another country.
import * as THREE from 'three';
import { SEA_R } from './config';
import type { Terrain } from './terrain';

export interface Country { id: string; name: string; color: string; emblem: string; pts: number[][]; founded: string; by: string; capital?: string; }

export const COUNTRY_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#6d4c41', '#ec407a', '#3949ab', '#7cb342', '#eceff1'];
export const EMBLEMS = ['🦅', '🦁', '🐉', '⭐', '🌙', '☀️', '🌲', '⛰️', '🌊', '👑', '🔥', '❄️', '🐺', '🌵', '🌴', '🍁'];

const tv = new THREE.Vector3();

/** Unit direction of the polygon centroid. */
export function centroid(c: Country): THREE.Vector3 {
  const v = new THREE.Vector3();
  for (const p of c.pts) v.add(tv.fromArray(p));
  return v.normalize();
}

/** Tangent basis at a point (map-right and north), as on the phone map. */
function basis(c: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const n = new THREE.Vector3(0, 1, 0).addScaledVector(c, -c.y);
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(c, -c.x);
  n.normalize();
  return [new THREE.Vector3().crossVectors(n, c).normalize(), n];
}

/** Gnomonic projection around the centroid: great-circle edges become straight lines. */
function planar(c: Country) {
  const cen = centroid(c), [e, n] = basis(cen);
  const pts = c.pts.map(p => { const d = tv.fromArray(p); const k = d.dot(cen); return k > 0.05 ? [d.dot(e) / k, d.dot(n) / k] : null; });
  return { cen, e, n, pts };
}

export function containsDir(c: Country, dir: THREE.Vector3): boolean {
  const { cen, e, n, pts } = planar(c);
  const k = dir.dot(cen); if (k <= 0.05) return false;
  const x = dir.dot(e) / k, y = dir.dot(n) / k;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j]; if (!a || !b) return false;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Surface area in m² (spherical excess of the polygon's triangles fan). */
export function areaM2(c: Country): number {
  const P = c.pts.map(p => new THREE.Vector3().fromArray(p).normalize());
  const cen = centroid(c);
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const A = cen, B = P[i], C = P[(i + 1) % P.length];
    // Van Oosterom–Strackee formula for a spherical triangle
    const num = A.dot(tv.crossVectors(B, C));
    const den = 1 + A.dot(B) + B.dot(C) + C.dot(A);
    a += 2 * Math.atan2(num, den);
  }
  return Math.abs(a) * SEA_R * SEA_R;
}
export function fmtArea(m2: number) { return m2 > 1e5 ? (m2 / 1e6).toFixed(2) + ' km²' : Math.round(m2).toLocaleString('es') + ' m²'; }
export function perimeter(c: Country) {
  let s = 0; for (let i = 0; i < c.pts.length; i++) s += tv.fromArray(c.pts[i]).angleTo(new THREE.Vector3().fromArray(c.pts[(i + 1) % c.pts.length]));
  return s * SEA_R;
}

/** Is the border simple (no self-crossing)? Checked in the gnomonic plane. */
export function isSimple(c: Country): boolean {
  const { pts } = planar(c);
  if (pts.some(p => !p)) return false;
  const P = pts as number[][], N = P.length;
  const cross = (a: number[], b: number[], c2: number[]) => (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]);
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    if (Math.abs(i - j) <= 1 || (i === 0 && j === N - 1)) continue;
    const a = P[i], b = P[(i + 1) % N], c2 = P[j], d = P[(j + 1) % N];
    if (cross(a, b, c2) * cross(a, b, d) < 0 && cross(c2, d, a) * cross(c2, d, b) < 0) return false;
  }
  return true;
}

/** A regular polygon around a point (quick "claim the land around me"). */
export function circlePts(center: THREE.Vector3, radiusM: number, n = 14): number[][] {
  const c = center.clone().normalize(), [e, nn] = basis(c), th = radiusM / SEA_R, out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = c.clone().multiplyScalar(Math.cos(th)).addScaledVector(e, Math.sin(th) * Math.cos(a)).addScaledVector(nn, Math.sin(th) * Math.sin(a)).normalize();
    out.push(d.toArray().map(x => +x.toFixed(6)));
  }
  return out;
}

export class Countries {
  list: Country[] = [];
  group = new THREE.Group();
  onChange: () => void = () => { };

  at(p: THREE.Vector3): Country | null {
    const d = tv.copy(p).normalize().clone();
    for (let i = this.list.length - 1; i >= 0; i--) if (containsDir(this.list[i], d)) return this.list[i];
    return null;
  }

  load(a: Country[] | undefined, terrain: Terrain) { this.list = Array.isArray(a) ? a.filter(c => c && Array.isArray(c.pts) && c.pts.length >= 3) : []; this.rebuild(terrain); }
  set(a: Country[], terrain: Terrain) { this.load(a, terrain); this.onChange(); }
  add(c: Country, terrain: Terrain) { this.list.push(c); this.rebuild(terrain); this.onChange(); }
  update(terrain: Terrain) { this.rebuild(terrain); this.onChange(); }
  remove(id: string, terrain: Terrain) { this.list = this.list.filter(c => c.id !== id); this.rebuild(terrain); this.onChange(); }

  /** Border walls that follow the terrain (fade from the ground upwards). */
  rebuild(terrain: Terrain) {
    for (const ch of [...this.group.children]) { this.group.remove(ch); (ch as THREE.Mesh).geometry.dispose(); ((ch as THREE.Mesh).material as THREE.Material).dispose(); }
    const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), axis = new THREE.Vector3();
    for (const c of this.list) {
      const col = new THREE.Color(c.color);
      const pos: number[] = [], rgba: number[] = [], idx: number[] = [];
      for (let i = 0; i < c.pts.length; i++) {
        A.fromArray(c.pts[i]).normalize(); B.fromArray(c.pts[(i + 1) % c.pts.length]).normalize();
        const ang = A.angleTo(B); if (ang < 1e-6) continue;
        axis.crossVectors(A, B).normalize();
        const steps = Math.max(1, Math.ceil((ang * SEA_R) / 2.5));
        for (let s = 0; s <= steps; s++) {
          D.copy(A).applyAxisAngle(axis, (ang * s) / steps);
          const h = Math.max(terrain.height(D.x, D.y, D.z), 0);
          const r0 = SEA_R + h - 0.6, r1 = SEA_R + h + 3.2;
          const k = pos.length / 3;
          pos.push(D.x * r0, D.y * r0, D.z * r0, D.x * r1, D.y * r1, D.z * r1);
          rgba.push(col.r, col.g, col.b, 0.55, col.r, col.g, col.b, 0);
          if (s > 0) idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.renderOrder = 5;
      this.group.add(m);
    }
  }
}
