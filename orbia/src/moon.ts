// The Moon: a real place you can fly (or launch a rocket) to. A cratered sphere with its own low
// gravity (1/6), its own "up" and simple surface collision. It stays fixed in space while the sun
// goes around, so from the planet it shows phases and rises/sets with the time of day.
import * as THREE from 'three';
import { Simplex, mulberry32 } from './noise';

export const MOON_R = 170;                                   // radius in metres
export const MOON_C = new THREE.Vector3(0.42, 0.36, -0.83).normalize().multiplyScalar(3600);
export const MOON_SOI = 900;                                  // within this altitude its gravity wins
export const MOON_G = 1 / 6;

const simplex = new Simplex(9137);
interface Crater { d: THREE.Vector3; a: number; depth: number; }
const craters: Crater[] = [];
{
  const r = mulberry32(4711);
  for (let i = 0; i < 70; i++) {
    const u = r() * 2 - 1, t = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    const size = 4 + Math.pow(r(), 2.4) * 34;               // many small, few big craters
    craters.push({ d: new THREE.Vector3(q * Math.cos(t), u, q * Math.sin(t)), a: size / MOON_R, depth: size * 0.22 });
  }
}

/** Surface height (metres above MOON_R) in a unit direction from the Moon's centre. */
export function moonHeight(d: THREE.Vector3): number {
  let h = simplex.fbm(d.x * 3, d.y * 3, d.z * 3, 4) * 3 + simplex.noise(d.x * 22, d.y * 22, d.z * 22) * 0.35;
  for (const c of craters) {
    const ang = Math.acos(Math.min(1, Math.max(-1, d.dot(c.d))));
    const x = ang / c.a;
    if (x < 1) h += c.depth * (x * x - 1) + c.depth * 0.25;   // bowl
    else if (x < 1.6) { const k = (x - 1) / 0.6; h += c.depth * 0.25 * (1 - k) * (1 - k); } // raised rim
  }
  return h;
}

/** Dark "seas" (maria) and bright rims for colouring. */
function moonShade(d: THREE.Vector3): number {
  const maria = THREE.MathUtils.smoothstep(simplex.fbm(d.x * 1.3 + 7, d.y * 1.3, d.z * 1.3, 3), 0.05, 0.3);
  let s = 0.8 - maria * 0.24 + simplex.noise(d.x * 40, d.y * 40, d.z * 40) * 0.04;
  for (const c of craters) {
    const x = Math.acos(Math.min(1, Math.max(-1, d.dot(c.d)))) / c.a;
    if (x < 0.85) s -= 0.06; else if (x < 1.25) s += 0.07;
  }
  return s;
}

export function buildMoon(): THREE.Mesh {
  const g = new THREE.SphereGeometry(1, 220, 110);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const r = MOON_R + moonHeight(d);
    pos.setXYZ(i, d.x * r, d.y * r, d.z * r);
    const s = moonShade(d);
    col[i * 3] = s; col[i * 3 + 1] = s * 0.98; col[i * 3 + 2] = s * 0.95;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.position.copy(MOON_C);
  return m;
}

export function moonAltitude(p: THREE.Vector3): number { return p.distanceTo(MOON_C) - MOON_R; }
export function nearMoon(p: THREE.Vector3): boolean { return moonAltitude(p) < MOON_SOI; }

/** "Up" at a position: away from the Moon near it, otherwise away from the planet. */
export function upAt(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  return nearMoon(p) ? out.copy(p).sub(MOON_C).normalize() : out.copy(p).normalize();
}

/** A landing spot on the near side (facing the planet), with some variety. */
export function moonLandingSpot(seed = 0): THREE.Vector3 {
  const d = MOON_C.clone().negate().normalize();
  const r = mulberry32(seed + 1);
  d.x += (r() - 0.5) * 0.3; d.y += (r() - 0.5) * 0.3; d.z += (r() - 0.5) * 0.3; d.normalize();
  return MOON_C.clone().addScaledVector(d, MOON_R + moonHeight(d) + 1.2);
}
