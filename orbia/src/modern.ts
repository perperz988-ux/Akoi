// Modern cities: concrete and glass towers with reflective windows (lit at night), asphalt streets with
// lane markings and zebra crossings, sidewalks, street lamps, traffic lights, cars that drive around and
// stop at red lights, people walking on the sidewalks and lobbies with automatic glass doors.
// Everything is laid out on a "city floor" that follows the round planet, with a gentle slope down to the
// land around it. Cities are built when you get close and taken down when you leave (they are the same
// every time, so nothing has to be saved).
import * as THREE from 'three';
import { City, BLOCK, RH, SW, MARGIN, cityHalf, cityCore, cityEdge, tangents, cityRand } from './cities';
import { Terrain, Biome } from './terrain';
import { WARP, LIGHT_FN, U } from './render';
import { caster } from './shadows';
import { SEA_R } from './config';

const FH = 3.6, GH = 4.4, DOOR_W = 1.2, DOOR_H = 3, LANE = 2.5;
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const CLOTH = [0x2b6cb0, 0xc53030, 0x2f855a, 0x553c9a, 0xdd6b20, 0x1a202c, 0xe2e8f0, 0xd69e2e, 0x319795, 0x97266d];
const CAR_COL = [0xc53030, 0x2b6cb0, 0xf6f6f6, 0x1a1a1a, 0x9aa5b1, 0xd69e2e, 0x2f855a, 0x744210, 0x3182ce, 0xe53e3e];

// ------------------------------------------------------------------ materials
let facadeMat: THREE.ShaderMaterial | null = null, vcolMat: THREE.ShaderMaterial | null = null;
function facadeMaterial() {
  return facadeMat ??= new THREE.ShaderMaterial({
    uniforms: { ...U } as any,
    vertexShader: /* glsl */`${WARP}
      attribute vec4 aF;
      varying vec3 vN; varying vec3 vW; varying vec4 vF;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vF = aF;
        gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vN; varying vec3 vW; varying vec4 vF;
      ${LIGHT_FN}
      float h1(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main(){
        vec3 N = normalize(vN), up = normalize(vW);
        float day = smoothstep(-0.2, 0.25, dot(up, uSun));
        float style = floor(vF.z + 0.5), seed = floor(vF.w + 0.5), u = vF.x, v = vF.y;
        float nu = dot(N, up);
        vec3 c;
        if (style > 8.5 && style < 9.5) { // lobby inside: lit by its own lamps
          vec3 b = nu > 0.7 ? mix(vec3(0.72, 0.7, 0.66), vec3(0.62, 0.6, 0.57), step(0.5, fract(u * 0.5) ) * step(0.5, fract(v * 0.5)) + step(fract(u * 0.5), 0.5) * step(fract(v * 0.5), 0.5))
                  : nu < -0.7 ? vec3(0.95) + vec3(0.3) * step(0.75, fract(u * 0.35)) * step(0.7, fract(v * 0.35))
                  : vec3(0.86, 0.84, 0.8);
          c = b * (0.62 + 0.18 * day);
        } else if (style > 9.5 && style < 10.5) { // reception desk
          c = vec3(0.24, 0.17, 0.12) * (0.7 + 0.2 * day);
        } else if (style > 10.5 || nu > 0.7) { // roofs and rooftop machines
          float tile = step(0.97, fract(u * 0.5)) + step(0.97, fract(v * 0.5));
          c = shade(vec3(0.5, 0.5, 0.49) * (1.0 - 0.15 * tile), N, vW, 1.0);
        } else {
          bool ground = v < ${GH.toFixed(1)};
          float fy = ground ? v / ${GH.toFixed(1)} : fract((v - ${GH.toFixed(1)}) / ${FH.toFixed(1)});
          float fl = ground ? 0.0 : floor((v - ${GH.toFixed(1)}) / ${FH.toFixed(1)}) + 1.0;
          float mw = ground ? 3.0 : style < 0.5 ? 1.5 : style < 1.5 ? 3.0 : style < 2.5 ? 2.0 : 2.4;
          float col = floor(u / mw); vec2 l = vec2(fract(u / mw), fy);
          float win;
          if (ground) win = step(0.04, l.x) * step(l.x, 0.96) * step(0.04, l.y) * step(l.y, 0.86);
          else if (style < 0.5) win = step(0.04, l.x) * step(l.x, 0.96) * step(0.07, l.y) * step(l.y, 0.97);
          else if (style < 1.5) win = step(0.015, l.x) * step(l.x, 0.985) * step(0.3, l.y) * step(l.y, 0.86);
          else if (style < 2.5) win = step(0.18, l.x) * step(l.x, 0.82) * step(0.22, l.y) * step(l.y, 0.82);
          else win = step(0.26, l.x) * step(l.x, 0.74) * step(0.2, l.y) * step(l.y, 0.78);
          vec3 frame = style < 0.5 ? vec3(0.2, 0.23, 0.27) : style < 1.5 ? vec3(0.86, 0.86, 0.84) : style < 2.5 ? vec3(0.27, 0.28, 0.3) : vec3(0.76, 0.66, 0.52);
          if (ground) frame = vec3(0.16, 0.17, 0.19);
          // a little ledge line between floors
          frame *= 1.0 - 0.18 * step(fy, 0.03);
          if (win > 0.5) {
            vec3 V = normalize(vW - uCam), R = reflect(V, N);
            float ru = dot(R, up);
            vec3 skyC = mix(uFog * 1.05, vec3(0.32, 0.52, 0.86) * (0.15 + 0.85 * day), smoothstep(0.0, 0.6, ru));
            if (ru < 0.0) skyC = mix(uFog * 0.7, vec3(0.14, 0.15, 0.15) * (0.2 + 0.8 * day), smoothstep(0.0, -0.3, ru));
            float fres = 0.3 + 0.7 * pow(1.0 - max(dot(-V, N), 0.0), 3.0);
            vec3 tint = style < 0.5 ? vec3(0.08, 0.2, 0.26) : style < 1.5 ? vec3(0.1, 0.16, 0.22) : vec3(0.08, 0.1, 0.13);
            float sun = pow(max(dot(R, uSun), 0.0), 220.0) * smoothstep(-0.05, 0.1, dot(up, uSun));
            c = tint * (0.25 + 0.75 * day) + skyC * fres * 0.85 + vec3(1.0, 0.95, 0.85) * sun * 3.0;
            float hh = h1(vec3(col, fl, seed));
            float lit = step(hh, ground ? 0.95 : 0.42) * (1.0 - day);
            c += vec3(1.0, 0.8, 0.52) * lit * (0.55 + 0.45 * fract(hh * 17.0)) * (ground ? 1.1 : 0.85);
          } else c = shade(frame, N, vW, 1.0);
        }
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}
/** Vertex-coloured things (cars, lamps, people, trees); "glow" parts light up at night. */
export function vcolMaterial() {
  return vcolMat ??= new THREE.ShaderMaterial({
    uniforms: { ...U } as any, vertexColors: true,
    vertexShader: /* glsl */`${WARP}
      attribute float glow;
      varying vec3 vN; varying vec3 vW; varying vec3 vC; varying float vG;
      void main(){
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = modelMatrix * instanceMatrix;
        #endif
        vec4 w = m * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(m) * normal); vC = color; vG = glow;
        #ifdef USE_INSTANCING_COLOR
        vC *= instanceColor;
        #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vN; varying vec3 vW; varying vec3 vC; varying float vG;
      ${LIGHT_FN}
      void main(){
        vec3 up = normalize(vW); float day = smoothstep(-0.2, 0.25, dot(up, uSun));
        vec3 c = shade(vC, normalize(vN), vW, 1.0) + vC * vG * (1.0 - 0.75 * day) * 1.5;
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}
function deckMaterial(c: City) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uBlock: { value: BLOCK }, uHalf: { value: cityHalf(c) }, uCore: { value: cityCore(c) } } as any, vertexColors: true,
    vertexShader: /* glsl */`${WARP}
      attribute vec3 aL;
      varying vec3 vN; varying vec3 vW; varying vec3 vC; varying vec3 vL;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vC = color; vL = aL;
        gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uBlock; uniform float uHalf; uniform float uCore;
      varying vec3 vN; varying vec3 vW; varying vec3 vC; varying vec3 vL;
      ${LIGHT_FN}
      float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec3 base = vC;
        if (vL.z < 0.5) {
          vec2 p = vL.xy;
          vec2 g = (p + uHalf) / uBlock;
          vec2 s = (fract(g + 0.5) - 0.5) * uBlock;          // signed distance to the nearest street line
          vec2 d = abs(s);
          bool inside = abs(p.x) <= uHalf + ${RH.toFixed(1)} && abs(p.y) <= uHalf + ${RH.toFixed(1)};
          bool rX = d.x < ${RH.toFixed(1)} && abs(p.y) <= uHalf + ${RH.toFixed(1)}; // street running along z
          bool rZ = d.y < ${RH.toFixed(1)} && abs(p.x) <= uHalf + ${RH.toFixed(1)}; // street running along x
          bool road = rX || rZ;
          bool walk = !road && (d.x < ${(RH + SW).toFixed(1)} || d.y < ${(RH + SW).toFixed(1)} || abs(p.x) > uHalf + ${RH.toFixed(1)} || abs(p.y) > uHalf + ${RH.toFixed(1)});
          if (road) {
            float n = h1(floor(p * 4.0)) * 0.05;
            base = vec3(0.16, 0.165, 0.175) + n;
            bool cross = rX && rZ;
            if (rX && !rZ) {
              float a = abs(s.x);
              if (abs(a - 0.18) < 0.08) base = vec3(0.85, 0.7, 0.15);                       // double yellow line
              if (abs(a - 4.55) < 0.1) base = vec3(0.85);                                      // edge lines
              if (d.y < ${(RH + SW).toFixed(1)} && d.y > ${(RH + 0.4).toFixed(1)} && fract(p.x * 1.0) < 0.5 && a < 4.4) base = vec3(0.9); // zebra
              if (abs(d.y - ${(RH + 0.25).toFixed(1)}) < 0.15 && s.x * sign(s.y) > 0.0) base = vec3(0.92); // stop line
            }
            if (rZ && !rX) {
              float a = abs(s.y);
              if (abs(a - 0.18) < 0.08) base = vec3(0.85, 0.7, 0.15);
              if (abs(a - 4.55) < 0.1) base = vec3(0.85);
              if (d.x < ${(RH + SW).toFixed(1)} && d.x > ${(RH + 0.4).toFixed(1)} && fract(p.y * 1.0) < 0.5 && a < 4.4) base = vec3(0.9);
              if (abs(d.x - ${(RH + 0.25).toFixed(1)}) < 0.15 && -s.y * sign(s.x) > 0.0) base = vec3(0.92);
            }
            if (cross) base = vec3(0.16, 0.165, 0.175) + n;
          } else if (walk) {
            vec2 t = fract(p / 1.5);
            base = vec3(0.64, 0.63, 0.6) * (1.0 - 0.12 * (step(t.x, 0.04) + step(t.y, 0.04)));
            float curb = min(abs(d.x - ${RH.toFixed(1)}), abs(d.y - ${RH.toFixed(1)}));
            if (curb < 0.22) base = vec3(0.78, 0.78, 0.76);
          }
        }
        vec3 c = shade(base, normalize(vN), vW, 1.0);
        // pools of light under the street lamps at night
        if (vL.z < 0.5 && abs(vL.x) < uHalf + 9.0 && abs(vL.y) < uHalf + 9.0) {
          vec2 g = (vL.xy + uHalf) / uBlock, s = (fract(g + 0.5) - 0.5) * uBlock;
          vec2 f = fract(g);
          vec2 al = min(abs(f - 0.3), abs(f - 0.7)) * uBlock;
          float lat1 = abs(abs(s.x) - 4.2), lat2 = abs(abs(s.y) - 4.2);
          float I = exp(-(al.y * al.y + lat1 * lat1) / 22.0) + exp(-(al.x * al.x + lat2 * lat2) / 22.0);
          float night = 1.0 - smoothstep(-0.2, 0.2, dot(normalize(vW), uSun));
          c += base * vec3(1.0, 0.78, 0.5) * min(I, 1.2) * night * 1.4;
        }
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}

// ------------------------------------------------------------------ geometry helpers
type Box = { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; on?: () => boolean };
class Geo {
  pos: number[] = []; nor: number[] = []; col: number[] = []; glow: number[] = []; af: number[] = [];
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3();
  /** Triangle in world space; flipped so it faces "want". */
  tri(p: THREE.Vector3[], want: THREE.Vector3, extra: (i: number) => void) {
    const n = this.a.subVectors(p[1], p[0]).cross(this.b.subVectors(p[2], p[0])).normalize();
    const order = n.dot(want) >= 0 ? [0, 1, 2] : [0, 2, 1];
    if (n.dot(want) < 0) n.negate();
    for (const i of order) { this.pos.push(p[i].x, p[i].y, p[i].z); this.nor.push(n.x, n.y, n.z); extra(i); }
  }
  build(kind: 'facade' | 'vcol') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    if (kind === 'facade') g.setAttribute('aF', new THREE.Float32BufferAttribute(this.af, 4));
    else { g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1)); }
    g.computeBoundingSphere();
    return g;
  }
}
/** A coloured box in a small object's own space (cars, lamps, people), y up and z forward. */
function vbox(G: Geo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, glow = 0) {
  const c = new THREE.Color(color);
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const faces: [THREE.Vector3[], THREE.Vector3][] = [
    [[P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], P(0, 0, 1)],
    [[P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)], P(0, 0, -1)],
    [[P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], P(1, 0, 0)],
    [[P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], P(-1, 0, 0)],
    [[P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], P(0, 1, 0)],
    [[P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], P(0, -1, 0)],
  ];
  for (const [q, n] of faces) for (const t of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])
    G.tri(t, n, () => { G.col.push(c.r, c.g, c.b); G.glow.push(glow); });
}

/** A car model (y up, z forward, wheels on y = 0). */
export function carGeometry(col: number, kind: 'sedan' | 'van' | 'convertible') {
  const G = new Geo(), big = kind === 'van';
  const lz = big ? 2.6 : 2.2, w = 0.95, hb = big ? 1.5 : kind === 'convertible' ? 0.85 : 0.95;
  vbox(G, -w, 0.3, -lz, w, hb, lz, col);
  if (kind === 'convertible') {
    vbox(G, -w + 0.12, hb, 0.55, w - 0.12, hb + 0.45, 0.62, 0x9fc6d8);           // windshield
    vbox(G, -w + 0.15, hb, -0.9, w - 0.15, hb + 0.06, 0.45, 0x2a2018);           // seats floor
    vbox(G, -w + 0.2, hb, -1.0, -0.1, hb + 0.55, -0.82, 0x3b2a20); vbox(G, 0.1, hb, -1.0, w - 0.2, hb + 0.55, -0.82, 0x3b2a20); // backrests
    vbox(G, -0.55, hb + 0.1, 0.35, -0.2, hb + 0.4, 0.42, 0x111111);              // steering wheel
  } else vbox(G, -w + 0.08, hb, big ? -lz + 0.3 : -1.1, w - 0.08, hb + (big ? 0.7 : 0.6), big ? lz - 0.6 : 0.9, 0x1b2733);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) vbox(G, sx * w - 0.12, 0, sz * (lz - 0.75) - 0.35, sx * w + 0.12, 0.7, sz * (lz - 0.75) + 0.35, 0x111111);
  vbox(G, -w + 0.1, 0.6, lz, -w + 0.45, 0.85, lz + 0.04, 0xfff6d8, 1.4); vbox(G, w - 0.45, 0.6, lz, w - 0.1, 0.85, lz + 0.04, 0xfff6d8, 1.4);
  vbox(G, -w + 0.1, 0.6, -lz - 0.04, -w + 0.45, 0.85, -lz, 0xff2a1a, 1.2); vbox(G, w - 0.45, 0.6, -lz - 0.04, w - 0.1, 0.85, -lz, 0xff2a1a, 1.2);
  return G.build('vcol');
}

// ------------------------------------------------------------------ one live city
interface Car { pts: [number, number][]; seg: number[]; len: number; s: number; v: number; vmax: number; mesh: THREE.Mesh; x: number; z: number; hx: number; hz: number; yaw: number; }
interface Walker { pts: [number, number][]; len: number; s: number; v: number; ph: number; x: number; z: number; hx: number; hz: number; }
interface Door { x: number; z: number; nx: number; nz: number; open: number; grp: THREE.Group; panes: THREE.Mesh[]; }

class LiveCity {
  group = new THREE.Group();
  R = 0; core: number; edge: number; half: number;
  dir: THREE.Vector3; right: THREE.Vector3; fwd: THREE.Vector3;
  boxes: Box[] = []; doors: Door[] = []; cars: Car[] = []; walkers: Walker[] = [];
  private lightMats: THREE.MeshBasicMaterial[] = [];
  private people: THREE.InstancedMesh[] = [];
  private phase = 0;
  private disposables: { dispose(): void }[] = [];

  /** lite: a far-away look only (shell buildings, floor, parks), no doors, traffic or people. */
  constructor(public c: City, private T: Terrain, private lite = false) {
    this.dir = c.dir.clone().normalize();
    const t = tangents(this.dir, c.fwd); this.right = t.right; this.fwd = t.fwd;
    this.half = cityHalf(c); this.core = cityCore(c); this.edge = cityEdge(c);
    // the city floor sits just above the highest ground under it
    let hi = -Infinity;
    for (let x = -this.core; x <= this.core; x += 6) for (let z = -this.core; z <= this.core; z += 6) {
      const d = this.dirAt(x, z, SEA_R); hi = Math.max(hi, T.surface(d.x, d.y, d.z).h);
    }
    this.R = SEA_R + hi + 0.3;
    const r = cityRand(c.seed);
    this.buildDeck(r);
    this.buildBlocks(r);
    if (lite) return;
    this.buildStreetFurniture();
    this.spawnCars(r);
    this.spawnPeople(r);
    caster(this.group);
  }

  // ---------------------------------------------------------------- coordinates
  dirAt(x: number, z: number, R = this.R) { return this.dir.clone().addScaledVector(this.right, x / R).addScaledVector(this.fwd, z / R).normalize(); }
  toW(x: number, y: number, z: number, out = new THREE.Vector3()) { return out.copy(this.dirAt(x, z)).multiplyScalar(this.R + y); }
  local(p: THREE.Vector3): [number, number, number] {
    const len = p.length(), d = p.clone().divideScalar(len), q = d.divideScalar(d.dot(this.dir));
    return [this.R * q.dot(this.right), len - this.R, this.R * q.dot(this.fwd)];
  }
  /** Local axes at a point: right, up, forward. */
  basis(x: number, z: number) {
    const up = this.dirAt(x, z);
    const rt = this.right.clone().addScaledVector(up, -up.dot(this.right)).normalize();
    const fw = this.fwd.clone().addScaledVector(up, -up.dot(this.fwd)).normalize();
    return { rt, up, fw };
  }
  groundAt(x: number, z: number) { const d = this.dirAt(x, z); return SEA_R + this.T.surface(d.x, d.y, d.z).h; }
  /** Height of the city floor (0 on the flat part, sloping to the land at the edge). */
  floorY(x: number, z: number) {
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m <= this.core) return 0;
    const t = Math.min(1, (m - this.core) / MARGIN), s = t * t * (3 - 2 * t);
    return s * (this.groundAt(x, z) - this.R - 0.5);
  }
  private wantN(x: number, z: number, nx: number, ny: number, nz: number) {
    const b = this.basis(x, z); return b.rt.multiplyScalar(nx).addScaledVector(b.up, ny).addScaledVector(b.fw, nz);
  }

  // ---------------------------------------------------------------- city floor
  private buildDeck(r: () => number) {
    const E = this.edge, step = this.lite ? 6 : 2, n = Math.ceil((2 * E) / step);
    const pos: number[] = [], col: number[] = [], al: number[] = [], idx: number[] = [];
    const desert = this.T.surface(this.dir.x, this.dir.y, this.dir.z).biome === Biome.DESERT;
    const parks = this.parks;
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
      const x = -E + a * step, z = -E + b * step;
      const y = this.floorY(x, z);
      const w = this.toW(x, y, z); pos.push(w.x, w.y, w.z);
      const m = Math.max(Math.abs(x), Math.abs(z));
      const slope = m > this.core + 0.01;
      let cc = slope ? (desert ? [0.78, 0.68, 0.48] : [0.36, 0.5, 0.26]) : [0.56, 0.56, 0.54];
      if (!slope) { const pk = this.plotAt(x, z); if (pk && parks.has(pk)) cc = [0.3, 0.5, 0.22]; }
      col.push(...cc); al.push(x, z, slope ? 1 : 0);
    }
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const i = b * (n + 1) + a;
      idx.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aL', new THREE.Float32BufferAttribute(al, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // make sure normals point up (away from the planet)
    const nr = g.getAttribute('normal') as THREE.BufferAttribute;
    if (nr.getY(0) * pos[1] + nr.getX(0) * pos[0] + nr.getZ(0) * pos[2] < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
    const mat = deckMaterial(this.c);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; this.group.add(m);
    this.disposables.push(g, mat);
    void r;
  }
  /** Which plot a point is in ("a,b"), or null on streets/sidewalks. */
  plotAt(x: number, z: number): string | null {
    const lim = this.half - RH - SW;
    const fx = (x + this.half) / BLOCK, fz = (z + this.half) / BLOCK;
    const a = Math.floor(fx), b = Math.floor(fz);
    if (a < 0 || b < 0 || a >= this.c.grid || b >= this.c.grid) return null;
    const ox = (fx - a) * BLOCK, oz = (fz - b) * BLOCK, e = RH + SW;
    if (ox < e || ox > BLOCK - e || oz < e || oz > BLOCK - e) return null;
    void lim; return `${a},${b}`;
  }
  private _parks: Set<string> | null = null;
  get parks() {
    if (!this._parks) {
      const r = cityRand(this.c.seed + 99), s = new Set<string>();
      for (let a = 0; a < this.c.grid; a++) for (let b = 0; b < this.c.grid; b++) if (r() < 0.13) s.add(`${a},${b}`);
      this._parks = s;
    }
    return this._parks;
  }

  // ---------------------------------------------------------------- buildings
  private buildBlocks(r: () => number) {
    const F = new Geo(), V = new Geo();
    const g = this.c.grid, inner = BLOCK - 2 * (RH + SW); // plot size
    for (let a = 0; a < g; a++) for (let b = 0; b < g; b++) {
      const cx = -this.half + (a + 0.5) * BLOCK, cz = -this.half + (b + 0.5) * BLOCK;
      const centre = 1 - Math.hypot(cx, cz) / (this.half * 1.42);
      if (this.parks.has(`${a},${b}`)) { this.park(V, cx, cz, inner, r); continue; }
      const sides: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      if (r() < 0.55) {
        // one tower
        const w = 12 + Math.floor(r() * 5), d = 12 + Math.floor(r() * 5);
        const floors = Math.max(3, Math.round(3 + r() * 6 + centre * 12));
        const st = r() < 0.45 ? 0 : Math.floor(r() * 4);
        const [nx, nz] = sides[Math.floor(r() * 4)];
        this.building(F, V, cx, cz, w / 2, d / 2, nx, nz, floors, st, Math.floor(r() * 90));
      } else {
        // two buildings side by side, doors on the outer streets
        const alongX = r() < 0.5, hw = inner / 2 - 1;
        for (const sg of [-1, 1]) {
          const bx = alongX ? cx + sg * inner / 4 : cx, bz = alongX ? cz : cz + sg * inner / 4;
          const floors = 2 + Math.floor(r() * 4 + centre * 4);
          const [nx, nz] = alongX ? [sg, 0] : [0, sg];
          // half extents along the building's own axes: front faces (nx, nz)
          this.building(F, V, bx, bz, hw - 0.5, inner / 4 - 0.8, nx, nz, floors, Math.floor(r() * 4), Math.floor(r() * 90));
        }
      }
    }
    const fm = new THREE.Mesh(F.build('facade'), facadeMaterial()); fm.frustumCulled = false; this.group.add(fm);
    const vm = new THREE.Mesh(V.build('vcol'), vcolMaterial()); vm.frustumCulled = false; this.group.add(vm);
    this.disposables.push(fm.geometry, vm.geometry);
  }

  /** A building centred at (cx, cz): hw along the front, hd front-to-back, front facing (nx, nz). */
  private building(F: Geo, V: Geo, cx: number, cz: number, hw: number, hd: number, nx: number, nz: number, floors: number, style: number, seed: number) {
    const h = GH + floors * FH;
    const A = [-nz, nx], B = [-nx, -nz]; // along the front / inwards
    const P = (a: number, y: number, b: number): [number, number, number] => [cx + a * A[0] + b * B[0], y, cz + a * A[1] + b * B[1]];
    const quad = (q: [number, number, number][], n: [number, number, number], st: number, uv: [number, number][]) => {
      const w = q.map(p => this.toW(p[0], p[1], p[2]));
      const mx = (q[0][0] + q[2][0]) / 2, mz = (q[0][2] + q[2][2]) / 2;
      const want = this.wantN(mx, mz, n[0], n[1], n[2]);
      for (const t of [[0, 1, 2], [0, 2, 3]]) F.tri(t.map(i => w[i]), want, i => { const k = t[i]; F.af.push(uv[k][0], uv[k][1], st, seed); });
    };
    // world-space normal of a direction given in (a, b) building axes
    const nAB = (da: number, db: number): [number, number, number] => [da * A[0] + db * B[0], 0, da * A[1] + db * B[1]];
    /** A wall between two (a, b) points, from y0 to y1, facing (da, db). */
    const wall = (a0: number, b0: number, a1: number, b1: number, y0: number, y1: number, da: number, db: number, st: number, u0 = 0) => {
      const len = Math.hypot(a1 - a0, b1 - b0);
      quad([P(a0, y0, b0), P(a1, y0, b1), P(a1, y1, b1), P(a0, y1, b0)], nAB(da, db), st, [[u0, y0], [u0 + len, y0], [u0 + len, y1], [u0, y1]]);
    };
    const flat = (a0: number, b0: number, a1: number, b1: number, y: number, ny: number, st: number) =>
      quad([P(a0, y, b0), P(a1, y, b0), P(a1, y, b1), P(a0, y, b1)], [0, ny, 0], st, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]);

    // outside walls (the front has the doorway)
    wall(hw, hd, -hw, hd, 0, h, 0, 1, style);           // back
    wall(-hw, hd, -hw, -hd, 0, h, -1, 0, style);        // left
    wall(hw, -hd, hw, hd, 0, h, 1, 0, style);           // right
    wall(-hw, -hd, -DOOR_W, -hd, 0, h, 0, -1, style, 0);
    wall(DOOR_W, -hd, hw, -hd, 0, h, 0, -1, style, hw + DOOR_W);
    wall(-DOOR_W, -hd, DOOR_W, -hd, DOOR_H, h, 0, -1, style, hw - DOOR_W);
    flat(-hw, -hd, hw, hd, h, 1, style);                // roof
    if (this.lite) return;
    // lobby inside
    const LW = Math.min(5, hw - 0.5), LD = Math.min(8, 2 * hd - 1.5), t = 0.3, bf = -hd + t, bb = -hd + t + LD;
    flat(-LW, bf, LW, bb, 0.03, 1, 9);
    flat(-LW, bf, LW, bb, GH, -1, 9);
    wall(-LW, bb, LW, bb, 0, GH, 0, -1, 9);
    wall(-LW, bf, -LW, bb, 0, GH, 1, 0, 9);
    wall(LW, bb, LW, bf, 0, GH, -1, 0, 9);
    wall(-LW, bf, -DOOR_W, bf, 0, GH, 0, 1, 9);
    wall(DOOR_W, bf, LW, bf, 0, GH, 0, 1, 9);
    wall(-DOOR_W, bf, DOOR_W, bf, DOOR_H, GH, 0, 1, 9);
    // doorway reveal
    wall(-DOOR_W, -hd, -DOOR_W, bf, 0, DOOR_H, 1, 0, 9); wall(DOOR_W, bf, DOOR_W, -hd, 0, DOOR_H, -1, 0, 9);
    flat(-DOOR_W, -hd, DOOR_W, bf, DOOR_H, -1, 9);
    // reception desk
    const db0 = bb - 2.6, db1 = bb - 1.8;
    wall(-1.6, db0, 1.6, db0, 0, 1.1, 0, -1, 10); wall(1.6, db1, -1.6, db1, 0, 1.1, 0, 1, 10);
    wall(-1.6, db1, -1.6, db0, 0, 1.1, -1, 0, 10); wall(1.6, db0, 1.6, db1, 0, 1.1, 1, 0, 10); flat(-1.6, db0, 1.6, db1, 1.1, 1, 10);
    // rooftop machines
    if (floors >= 4) {
      const ma = Math.min(2.5, hw - 1), mb = Math.min(2, hd - 1), my = h + 2.4;
      wall(-ma, -mb, ma, -mb, h, my, 0, -1, 11); wall(ma, mb, -ma, mb, h, my, 0, 1, 11);
      wall(-ma, mb, -ma, -mb, h, my, -1, 0, 11); wall(ma, -mb, ma, mb, h, my, 1, 0, 11); flat(-ma, -mb, ma, mb, my, 1, 11);
    }
    // collision: everything but the lobby
    const box = (a0: number, b0: number, a1: number, b1: number, y0: number, y1: number, on?: () => boolean) => {
      const p = P(a0, 0, b0), q = P(a1, 0, b1);
      this.boxes.push({ x0: Math.min(p[0], q[0]), z0: Math.min(p[2], q[2]), x1: Math.max(p[0], q[0]), z1: Math.max(p[2], q[2]), y0, y1, on });
    };
    box(-hw, -hd, hw, hd, GH, h + (floors >= 4 ? 2.4 : 0));
    box(-hw, -hd, -LW, hd, 0, GH); box(LW, -hd, hw, hd, 0, GH); box(-LW, bb, LW, hd, 0, GH);
    box(-LW, -hd, -DOOR_W, bf, 0, GH); box(DOOR_W, -hd, LW, bf, 0, GH); box(-DOOR_W, -hd, DOOR_W, bf, DOOR_H, GH);
    box(-1.6, db0, 1.6, db1, 0, 1.1);
    // automatic glass doors
    const dc = P(0, 0, -hd + t / 2);
    const door: Door = { x: dc[0], z: dc[2], nx, nz, open: 0, grp: new THREE.Group(), panes: [] };
    for (const sg of [-1, 1]) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H - 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xa8d8e8, transparent: true, opacity: 0.35, depthWrite: false }));
      pane.position.set(sg * DOOR_W / 2, DOOR_H / 2, 0); pane.userData.sg = sg; pane.renderOrder = 3;
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.06, DOOR_H - 0.05, 0.07), new THREE.MeshLambertMaterial({ color: 0x2a2d31 }));
      edge.position.set(sg * (DOOR_W - 0.03), 0, 0); pane.add(edge);
      door.grp.add(pane); door.panes.push(pane);
      this.disposables.push(pane.geometry, pane.material as THREE.Material, edge.geometry, edge.material as THREE.Material);
    }
    this.place(door.grp, door.x, 0, door.z, Math.atan2(nx, nz));
    this.group.add(door.grp);
    this.doors.push(door);
    box(-DOOR_W, -hd, DOOR_W, bf, 0, DOOR_H, () => door.open < 0.8);
    void V;
  }

  /** A park: grass (coloured in the floor), trees and benches. */
  private park(V: Geo, cx: number, cz: number, size: number, r: () => number) {
    const n = 5 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const x = cx + (r() - 0.5) * (size - 4), z = cz + (r() - 0.5) * (size - 4);
      const s = 0.8 + r() * 0.5;
      this.addShape(V, x, z, 0, G => {
        vbox(G, -0.2, 0, -0.2, 0.2, 2.2 * s, 0.2, 0x6b4a2e);
        vbox(G, -1.4 * s, 2 * s, -1.4 * s, 1.4 * s, 4.2 * s, 1.4 * s, 0x3f7f35);
        vbox(G, -1 * s, 4.1 * s, -1 * s, 1 * s, 5 * s, 1 * s, 0x4b8f3e);
      });
      this.boxes.push({ x0: x - 0.25, z0: z - 0.25, x1: x + 0.25, z1: z + 0.25, y0: 0, y1: 4 });
    }
    for (const [dx, dz, rot] of [[0, 3, 0], [0, -3, Math.PI]] as [number, number, number][]) {
      this.addShape(V, cx + dx, cz + dz, rot, G => {
        vbox(G, -1, 0.4, -0.25, 1, 0.5, 0.25, 0x8a5a32); vbox(G, -1, 0.5, 0.2, 1, 0.95, 0.27, 0x8a5a32);
        vbox(G, -0.95, 0, -0.2, -0.85, 0.4, 0.2, 0x333333); vbox(G, 0.85, 0, -0.2, 0.95, 0.4, 0.2, 0x333333);
      });
    }
  }

  /** Adds a small object built in its own space (y up, z forward) to a merged geometry. */
  private addShape(V: Geo, x: number, z: number, yaw: number, make: (G: Geo) => void) {
    const G = new Geo(); make(G);
    const m = this.frameMatrix(x, 0, z, yaw), nm = new THREE.Matrix3().getNormalMatrix(m);
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < G.pos.length; i += 3) {
      p.fromArray(G.pos, i).applyMatrix4(m); n.fromArray(G.nor, i).applyMatrix3(nm).normalize();
      V.pos.push(p.x, p.y, p.z); V.nor.push(n.x, n.y, n.z);
    }
    V.col.push(...G.col); V.glow.push(...G.glow);
  }
  /** World matrix of an object standing at a local point, turned by yaw (0 = facing +z). */
  frameMatrix(x: number, y: number, z: number, yaw: number, out = new THREE.Matrix4()) {
    const b = this.basis(x, z);
    const fz = b.fw.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(b.rt, Math.sin(yaw));
    const fx = new THREE.Vector3().crossVectors(b.up, fz);
    return out.makeBasis(fx, b.up, fz).setPosition(this.toW(x, y, z));
  }
  private place(o: THREE.Object3D, x: number, y: number, z: number, yaw: number) {
    this.frameMatrix(x, y, z, yaw, o.matrix); o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true;
  }

  // ---------------------------------------------------------------- lamps, traffic lights
  private lines() { const out: number[] = []; for (let i = 0; i <= this.c.grid; i++) out.push(-this.half + i * BLOCK); return out; }
  private buildStreetFurniture() {
    const L = this.lines(), V = new Geo(), off = RH + 0.8;
    // street lamps along both sides of every street, between crossings
    for (const line of L) for (const side of [-1, 1]) for (let i = 0; i < L.length - 1; i++) for (const f of [0.3, 0.7]) {
      const t = L[i] + (L[i + 1] - L[i]) * f;
      for (const alongX of [true, false]) {
        const x = alongX ? t : line + side * off, z = alongX ? line + side * off : t;
        const yaw = alongX ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        this.addShape(V, x, z, yaw, G => {
          vbox(G, -0.08, 0, -0.08, 0.08, 6.2, 0.08, 0x7a8088);
          vbox(G, -0.05, 6.0, 0, 0.05, 6.12, 1.6, 0x7a8088);
          vbox(G, -0.25, 5.85, 1.3, 0.25, 6.05, 1.9, 0xfff1c8, 1.2);
        });
        this.boxes.push({ x0: x - 0.12, z0: z - 0.12, x1: x + 0.12, z1: z + 0.12, y0: 0, y1: 6 });
      }
    }
    // traffic lights at the crossings: one pole for each direction of travel
    const mk = (c: number) => { const m = new THREE.MeshBasicMaterial({ color: c }); this.lightMats.push(m); this.disposables.push(m); return m; };
    // [x red, x yellow, x green, z red, z yellow, z green]
    for (let i = 0; i < 6; i++) mk(0x222222);
    const bulb = new THREE.BoxGeometry(0.26, 0.26, 0.12); this.disposables.push(bulb);
    const groups: THREE.Matrix4[][] = [[], [], [], [], [], []];
    for (let a = 0; a < L.length; a++) for (let b = 0; b < L.length; b++) {
      const outerA = a === 0 || a === L.length - 1, outerB = b === 0 || b === L.length - 1;
      if (outerA && outerB) continue;
      const x = L[a], z = L[b];
      for (const [px, pz, axis] of [[RH + 1, RH + 1, 0], [-RH - 1, -RH - 1, 0], [RH + 1, -RH - 1, 1], [-RH - 1, RH + 1, 1]] as [number, number, number][]) {
        // axis 0 = for cars moving along x (faces ±x), 1 = along z
        const yaw = axis === 0 ? (px > 0 ? -Math.PI / 2 : Math.PI / 2) : (pz > 0 ? Math.PI : 0);
        this.addShape(V, x + px, z + pz, yaw, G => {
          vbox(G, -0.09, 0, -0.09, 0.09, 4.2, 0.09, 0x5a6068);
          vbox(G, -0.22, 3.0, 0.05, 0.22, 4.25, 0.35, 0x1d1f22);
        });
        for (let k = 0; k < 3; k++) {
          const m = this.frameMatrix(x + px, 4.0 - k * 0.4, z + pz, yaw).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.4));
          groups[axis * 3 + k].push(m);
        }
        this.boxes.push({ x0: x + px - 0.12, z0: z + pz - 0.12, x1: x + px + 0.12, z1: z + pz + 0.12, y0: 0, y1: 4 });
      }
    }
    groups.forEach((list, gi) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(bulb, this.lightMats[gi], list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m)); im.frustumCulled = false; this.group.add(im);
    });
    const vm = new THREE.Mesh(V.build('vcol'), vcolMaterial()); vm.frustumCulled = false; this.group.add(vm);
    this.disposables.push(vm.geometry);
  }
  /** 0..15 s cycle: cars along x go first, then cars along z. */
  private lightFor(axis: number): 'g' | 'y' | 'r' {
    const p = this.phase % 16, s = axis === 0 ? p : (p + 8) % 16;
    return s < 6 ? 'g' : s < 7.5 ? 'y' : 'r';
  }

  // ---------------------------------------------------------------- traffic
  private spawnCars(r: () => number) {
    const L = this.lines(), n = this.c.grid === 4 ? 16 : 11;
    for (let k = 0; k < n; k++) {
      // a rectangular loop through the street grid, driven on the right-hand lane
      let a0 = Math.floor(r() * (L.length - 1)), a1 = a0 + 1 + Math.floor(r() * (L.length - 1 - a0));
      let b0 = Math.floor(r() * (L.length - 1)), b1 = b0 + 1 + Math.floor(r() * (L.length - 1 - b0));
      const nodes: [number, number][] = r() < 0.5
        ? [[L[a0], L[b0]], [L[a1], L[b0]], [L[a1], L[b1]], [L[a0], L[b1]]]
        : [[L[a0], L[b0]], [L[a0], L[b1]], [L[a1], L[b1]], [L[a1], L[b0]]];
      const pts: [number, number][] = [];
      for (let i = 0; i < 4; i++) {
        const pIn = nodes[(i + 3) % 4], p = nodes[i], pOut = nodes[(i + 1) % 4];
        const din = [Math.sign(p[0] - pIn[0]), Math.sign(p[1] - pIn[1])], dout = [Math.sign(pOut[0] - p[0]), Math.sign(pOut[1] - p[1])];
        // right of a heading (hx, hz) is (-hz, hx) in this frame
        pts.push([p[0] - din[1] * LANE - dout[1] * LANE, p[1] + din[0] * LANE + dout[0] * LANE]);
      }
      const seg: number[] = []; let len = 0;
      for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; seg.push(len); len += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      const col = CAR_COL[Math.floor(r() * CAR_COL.length)];
      const mesh = new THREE.Mesh(carGeometry(col, r() < 0.2 ? 'van' : 'sedan'), vcolMaterial()); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      this.group.add(mesh); this.disposables.push(mesh.geometry);
      const vmax = 7 + r() * 4;
      this.cars.push({ pts, seg, len, s: r() * len, v: vmax, vmax, mesh, x: 0, z: 0, hx: 1, hz: 0, yaw: 0 });
    }
    for (const c of this.cars) this.carPos(c);
  }
  private carPos(c: Car) {
    const s = ((c.s % c.len) + c.len) % c.len;
    let i = 3; while (i > 0 && c.seg[i] > s) i--;
    const a = c.pts[i], b = c.pts[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = (s - c.seg[i]) / L;
    c.x = a[0] + (b[0] - a[0]) * t; c.z = a[1] + (b[1] - a[1]) * t;
    c.hx = (b[0] - a[0]) / L; c.hz = (b[1] - a[1]) / L;
  }

  private spawnPeople(r: () => number) {
    const n = this.c.grid === 4 ? 30 : 20, off = RH + SW / 2;
    const L = this.lines();
    for (let k = 0; k < n; k++) {
      const a = Math.floor(r() * (L.length - 1)), b = Math.floor(r() * (L.length - 1));
      const x0 = L[a] + off, x1 = L[a + 1] - off, z0 = L[b] + off, z1 = L[b + 1] - off;
      const pts: [number, number][] = r() < 0.5 ? [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] : [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
      const len = 2 * (x1 - x0) + 2 * (z1 - z0);
      this.walkers.push({ pts, len, s: r() * len, v: 1.1 + r() * 0.6, ph: r() * 6, x: 0, z: 0, hx: 1, hz: 0 });
    }
    const mkPart = (make: (G: Geo) => void) => { const G = new Geo(); make(G); return G.build('vcol'); };
    const body = mkPart(G => vbox(G, -0.24, 0.85, -0.14, 0.24, 1.45, 0.14, 0xffffff));
    const head = mkPart(G => vbox(G, -0.13, 1.47, -0.13, 0.13, 1.75, 0.13, 0xffffff));
    const leg = mkPart(G => vbox(G, -0.09, -0.85, -0.09, 0.09, 0, 0.09, 0x2a3140));
    const arm = mkPart(G => vbox(G, -0.06, -0.6, -0.06, 0.06, 0, 0.06, 0xffffff));
    const parts: [THREE.BufferGeometry, number][] = [[body, n], [head, n], [leg, 2 * n], [arm, 2 * n]];
    for (const [g, cnt] of parts) {
      const im = new THREE.InstancedMesh(g, vcolMaterial(), cnt); im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im); this.people.push(im); this.disposables.push(g);
    }
    const c = new THREE.Color();
    this.walkers.forEach((w, i) => {
      const shirt = CLOTH[Math.floor(r() * CLOTH.length)], skin = SKIN[Math.floor(r() * SKIN.length)];
      this.people[0].setColorAt(i, c.set(shirt)); this.people[1].setColorAt(i, c.set(skin));
      this.people[3].setColorAt(2 * i, c.set(shirt)); this.people[3].setColorAt(2 * i + 1, c.set(shirt));
    });
    this.people[2].setColorAt(0, c.set(0xffffff));
    for (let i = 0; i < 2 * n; i++) this.people[2].setColorAt(i, c.set(0xffffff));
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, player: THREE.Vector3) {
    this.phase += dt;
    const lx = this.lightFor(0), lz = this.lightFor(1);
    const on = [0xff2a1a, 0xffc21a, 0x2aff6a], off = [0x3a1210, 0x3a3010, 0x0f3018];
    this.lightMats.forEach((m, i) => { const st = i < 3 ? lx : lz, k = i % 3; m.color.setHex(('ryg'[k] === st) ? on[k] : off[k]); });
    const [px, py, pz] = this.local(player);
    const L = this.lines();
    // cars
    for (const c of this.cars) {
      let target = c.vmax;
      const axis = Math.abs(c.hx) > 0.5 ? 0 : 1;
      const along = axis === 0 ? c.x : c.z, dirS = axis === 0 ? Math.sign(c.hx) : Math.sign(c.hz);
      // next crossing ahead
      let dn = Infinity;
      for (const l of L) { const d = (l - along) * dirS; if (d > 0 && d < dn) dn = d; }
      const stop = dn - (RH + SW + 0.6);
      if (this.lightFor(axis) !== 'g' && stop > -0.5 && stop < 14) target = Math.min(target, Math.max(0, stop * 0.9));
      // the car in front, and you
      const ahead = (x: number, z: number, gap: number) => {
        const dx = x - c.x, dz = z - c.z, fwd = dx * c.hx + dz * c.hz, lat = Math.abs(-dx * c.hz + dz * c.hx);
        if (fwd > 0 && lat < 1.6 && fwd < gap + 8) target = Math.min(target, Math.max(0, (fwd - gap) * 1.2));
      };
      for (const o of this.cars) if (o !== c && o.hx * c.hx + o.hz * c.hz > 0.3) ahead(o.x, o.z, 6);
      if (py < 3 && py > -1) ahead(px, pz, 3.5);
      c.v += Math.max(-12 * dt, Math.min(4 * dt, target - c.v));
      c.s += c.v * dt;
      this.carPos(c);
      const yaw = Math.atan2(c.hx, c.hz);
      let dy = yaw - c.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      c.yaw += dy * Math.min(1, dt * 6);
      this.frameMatrix(c.x, 0.02, c.z, c.yaw, c.mesh.matrix); c.mesh.matrixWorldNeedsUpdate = true;
    }
    // people
    const m = new THREE.Matrix4(), t = new THREE.Matrix4();
    this.walkers.forEach((w, i) => {
      w.s = (w.s + w.v * dt) % w.len; w.ph += dt * w.v * 4.2;
      let s = w.s, k = 0;
      for (; k < 4; k++) { const a = w.pts[k], b = w.pts[(k + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (s <= l) { w.hx = (b[0] - a[0]) / l; w.hz = (b[1] - a[1]) / l; w.x = a[0] + w.hx * s; w.z = a[1] + w.hz * s; break; } s -= l; }
      const yaw = Math.atan2(w.hx, w.hz), sw = Math.sin(w.ph) * 0.55;
      this.frameMatrix(w.x, 0, w.z, yaw, m);
      this.people[0].setMatrixAt(i, m); this.people[1].setMatrixAt(i, m);
      for (const [j, sg] of [[0, 1], [1, -1]] as [number, number][]) {
        t.makeTranslation(sg * 0.12, 0.85, 0).multiply(new THREE.Matrix4().makeRotationX(sg * sw));
        this.people[2].setMatrixAt(2 * i + j, m.clone().multiply(t));
        t.makeTranslation(sg * 0.31, 1.42, 0).multiply(new THREE.Matrix4().makeRotationX(-sg * sw * 0.8));
        this.people[3].setMatrixAt(2 * i + j, m.clone().multiply(t));
      }
    });
    for (const im of this.people) im.instanceMatrix.needsUpdate = true;
    // doors open when you (or someone) come close
    for (const d of this.doors) {
      const near = Math.hypot(px - d.x, pz - d.z) < 3.6 && py > -1 && py < 3;
      const want = near ? 1 : 0;
      if (d.open !== want) {
        d.open += Math.sign(want - d.open) * Math.min(Math.abs(want - d.open), dt * 2.2);
        for (const p of d.panes) p.position.x = p.userData.sg * (DOOR_W / 2 + d.open * DOOR_W * 0.95);
      }
    }
  }

  // ---------------------------------------------------------------- collision & picking
  /** Pushes a body (feet at pos) out of buildings, poles and cars and onto the city floor. */
  collide(pos: THREE.Vector3, vel: THREE.Vector3, rad: number, height: number): boolean {
    let [x, y, z] = this.local(pos);
    if (Math.abs(x) > this.edge + 2 || Math.abs(z) > this.edge + 2 || y > 120 || y < -8) return false;
    const b = this.basis(x, z);
    let ground = false;
    const push = (dx: number, dy: number, dz: number) => {
      pos.addScaledVector(b.rt, dx).addScaledVector(b.up, dy).addScaledVector(b.fw, dz);
      x += dx; y += dy; z += dz;
      const kill = (axis: THREE.Vector3, d: number) => { if (d === 0) return; const v = vel.dot(axis); if (v * d < 0) vel.addScaledVector(axis, -v); };
      kill(b.rt, dx); kill(b.up, dy); kill(b.fw, dz);
    };
    const solid = (bx: Box) => {
      const ox = Math.min(x + rad, bx.x1) - Math.max(x - rad, bx.x0), oz = Math.min(z + rad, bx.z1) - Math.max(z - rad, bx.z0);
      const oy = Math.min(y + height, bx.y1) - Math.max(y, bx.y0);
      if (ox <= 0 || oz <= 0 || oy <= 0) return;
      if (bx.y1 - y <= 0.55 && vel.dot(b.up) <= 0.5) { push(0, bx.y1 - y, 0); ground = true; return; }
      if (y + height - bx.y0 < 0.4 && vel.dot(b.up) > 0) { push(0, -(y + height - bx.y0), 0); return; }
      if (ox < oz) push(x < (bx.x0 + bx.x1) / 2 ? -ox : ox, 0, 0);
      else push(0, 0, z < (bx.z0 + bx.z1) / 2 ? -oz : oz);
    };
    for (const bx of this.boxes) {
      if (bx.x1 < x - 3 || bx.x0 > x + 3 || bx.z1 < z - 3 || bx.z0 > z + 3) continue;
      if (bx.on && !bx.on()) continue;
      solid(bx);
    }
    for (const c of this.cars) {
      if (Math.abs(c.x - x) > 5 || Math.abs(c.z - z) > 5) continue;
      const ax = Math.abs(c.hx) > 0.5;
      const hl = 2.3, hw = 1.0;
      solid({ x0: c.x - (ax ? hl : hw), x1: c.x + (ax ? hl : hw), z0: c.z - (ax ? hw : hl), z1: c.z + (ax ? hw : hl), y0: 0, y1: 1.5 });
    }
    const fy = this.floorY(x, z);
    if (y < fy && y > fy - 4) { push(0, fy - y, 0); ground = true; }
    return ground;
  }

  /** Nearest hit of a ray with the city (floor, buildings); distance or -1. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number): { t: number; n: THREE.Vector3 } | null {
    const [ox, oy, oz] = this.local(o);
    if (Math.abs(ox) > this.edge + max || Math.abs(oz) > this.edge + max) return null;
    const b = this.basis(ox, oz);
    const D = [d.dot(b.rt), d.dot(b.up), d.dot(b.fw)], O = [ox, oy, oz];
    let best: { t: number; n: THREE.Vector3 } | null = null;
    const test = (bx: Box) => {
      const lo = [bx.x0, bx.y0, bx.z0], hi = [bx.x1, bx.y1, bx.z1];
      let t0 = 0, t1 = best ? best.t : max, ax = -1, sg = 0;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(D[a]) < 1e-9) { if (O[a] < lo[a] || O[a] > hi[a]) return; continue; }
        let ta = (lo[a] - O[a]) / D[a], tb = (hi[a] - O[a]) / D[a], s = -1;
        if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
        if (ta > t0) { t0 = ta; ax = a; sg = s; }
        if (tb < t1) t1 = tb;
        if (t0 > t1) return;
      }
      if (ax < 0) return;
      best = { t: t0, n: [b.rt, b.up, b.fw][ax].clone().multiplyScalar(sg) };
    };
    for (const bx of this.boxes) if (!(bx.on && !bx.on())) test(bx);
    // the flat floor
    if (D[1] < -1e-6) {
      const t = (this.floorY(ox, oz) - oy) / D[1];
      if (t > 0 && t < (best ? (best as { t: number }).t : max)) {
        const hx = ox + D[0] * t, hz = oz + D[2] * t;
        if (Math.max(Math.abs(hx), Math.abs(hz)) <= this.core) best = { t, n: b.up.clone() };
      }
    }
    return best;
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}

// ------------------------------------------------------------------ all cities
export class ModernCities {
  group = new THREE.Group();
  live = new Map<string, LiveCity>();
  private far = new Map<string, LiveCity>();
  private farBuilt = 0;
  constructor(private T: Terrain, public cities: City[]) { }

  /** Builds cities you get close to, removes far ones, and moves the traffic. */
  update(dt: number, player: THREE.Vector3, force = false) {
    for (const c of this.cities) {
      const d = c.dir.angleTo(player) * SEA_R;
      const l = this.live.get(c.id);
      if (!l && d < 650) { const lc = new LiveCity(c, this.T); this.live.set(c.id, lc); this.group.add(lc.group); }
      else if (l && d > 850) { l.dispose(); this.live.delete(c.id); }
      // far look: every city stays visible from anywhere, even from space (built a few per frame)
      let f = this.far.get(c.id);
      if (!f && (force || this.farBuilt++ % 2 === 0)) { f = new LiveCity(c, this.T, true); this.far.set(c.id, f); this.group.add(f.group); }
      if (f) f.group.visible = !this.live.has(c.id);
    }
    for (const l of this.live.values()) if (force || l.c.dir.angleTo(player) * SEA_R < 420) l.update(dt, player);
  }
  collide(pos: THREE.Vector3, vel: THREE.Vector3, rad = 0.3, height = 1.8) {
    let g = false;
    for (const l of this.live.values()) if (l.collide(pos, vel, rad, height)) g = true;
    return g;
  }
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    let best: { t: number; n: THREE.Vector3 } | null = null;
    for (const l of this.live.values()) { const h = l.raycast(o, d, best ? best.t : max); if (h && (!best || h.t < best.t)) best = h; }
    return best;
  }
  clear() { for (const l of [...this.live.values(), ...this.far.values()]) l.dispose(); this.live.clear(); this.far.clear(); }
}
