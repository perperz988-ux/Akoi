// Naive Surface Nets over a chunk lattice → smooth, watertight terrain with per-vertex realistic colour,
// smooth normals from the density gradient, ambient occlusion and cave darkness.
import { World, Chunk, S, Q } from './world';
import { SEA_R } from './config';
import { groundColor, M } from './terrain';

const S2 = S * S;
const C = S - 1;            // 34 cells per axis
const C2 = C * C;
const cellVert = new Int32Array(C * C * C);

export interface MeshData {
  pos: Float32Array; nor: Float32Array; col: Float32Array; sky: Float32Array; dug: Float32Array; idx: Uint32Array | Uint16Array;
  /** candidate ground points for vegetation: x,y,z,nx,ny,nz,h,biome,temp */
  ground: number[];
}

const col3 = [0, 0, 0];

export function meshChunk(w: World, c: Chunk): MeshData | null {
  const d = c.dens;
  if (!d) return null;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], sky: number[] = [], dug: number[] = [], ground: number[] = [];
  const t = w.terrain;
  const ox = c.ox - 1, oy = c.oy - 1, oz = c.oz - 1;
  let nv = 0;
  cellVert.fill(-1);
  for (let z = 0; z < C; z++) for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
    const i = x + y * S + z * S2;
    const v0 = d[i], v1 = d[i + 1], v2 = d[i + S], v3 = d[i + S + 1];
    const v4 = d[i + S2], v5 = d[i + S2 + 1], v6 = d[i + S2 + S], v7 = d[i + S2 + S + 1];
    let mask = 0;
    if (v0 > 0) mask |= 1; if (v1 > 0) mask |= 2; if (v2 > 0) mask |= 4; if (v3 > 0) mask |= 8;
    if (v4 > 0) mask |= 16; if (v5 > 0) mask |= 32; if (v6 > 0) mask |= 64; if (v7 > 0) mask |= 128;
    if (mask === 0 || mask === 255) continue;
    // average of edge crossings
    let sx = 0, sy = 0, sz = 0, n = 0;
    const e = (a: number, b: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      if ((a > 0) !== (b > 0)) {
        const tt = a / (a - b);
        sx += ax + (bx - ax) * tt; sy += ay + (by - ay) * tt; sz += az + (bz - az) * tt; n++;
      }
    };
    e(v0, v1, 0, 0, 0, 1, 0, 0); e(v2, v3, 0, 1, 0, 1, 1, 0); e(v4, v5, 0, 0, 1, 1, 0, 1); e(v6, v7, 0, 1, 1, 1, 1, 1);
    e(v0, v2, 0, 0, 0, 0, 1, 0); e(v1, v3, 1, 0, 0, 1, 1, 0); e(v4, v6, 0, 0, 1, 0, 1, 1); e(v5, v7, 1, 0, 1, 1, 1, 1);
    e(v0, v4, 0, 0, 0, 0, 0, 1); e(v1, v5, 1, 0, 0, 1, 0, 1); e(v2, v6, 0, 1, 0, 0, 1, 1); e(v3, v7, 1, 1, 0, 1, 1, 1);
    const lx = x + sx / n, ly = y + sy / n, lz = z + sz / n;
    const px = ox + lx, py = oy + ly, pz = oz + lz;
    // gradient → normal (outward = -grad)
    let gx = (v1 - v0) + (v3 - v2) + (v5 - v4) + (v7 - v6);
    let gy = (v2 - v0) + (v3 - v1) + (v6 - v4) + (v7 - v5);
    let gz = (v4 - v0) + (v5 - v1) + (v6 - v2) + (v7 - v3);
    let gl = Math.hypot(gx, gy, gz) || 1;
    const nx = -gx / gl, ny = -gy / gl, nz = -gz / gl;
    const r = Math.hypot(px, py, pz);
    const ux = px / r, uy = py / r, uz = pz / r;
    const slope = nx * ux + ny * uy + nz * uz;
    const h = w.hAt(c, lx, ly, lz);
    const [temp, humid] = t.climate(ux, uy, uz, h);
    const s = { h, biome: t.biomeOf(h, temp, humid), temp, humid };
    const depth = SEA_R + h - r;
    const mi = Math.round(lx) + Math.round(ly) * S + Math.round(lz) * S2;
    const mat = c.mat ? c.mat[mi] : M.NATURAL;
    groundColor(t, s, mat, px, py, pz, slope, Math.max(0, depth), col3);
    // ambient occlusion: how solid is it a little way out along the normal
    const ao = Math.min(1, Math.max(0.35, 0.62 - sample(d, lx + nx * 1.7, ly + ny * 1.7, lz + nz * 1.7) / Q * 0.32));
    // cave darkness: depth below the natural surface
    const cave = depth > 2.5 ? Math.max(0.0, 1 - (depth - 2.5) / 9) : 1;
    cellVert[x + y * C + z * C2] = nv++;
    pos.push(px, py, pz); nor.push(nx, ny, nz); col.push(col3[0], col3[1], col3[2]); sky.push(cave * ao + (mat === M.LAMP ? 2 : 0));
    // how far below the natural surface a soil vertex sits (dug holes): the shader cuts a crisp turf rim from it
    let dg = 0;
    if (c.carved && mat === M.NATURAL && soil(t.naturalMat(px, py, pz, Math.max(0, depth), s.biome))) dg = sample(c.carved, lx, ly, lz) / Q;
    dug.push(dg);
    // vegetation candidate: owned cell, natural, near-flat, at the true surface, above water
    if (x >= 1 && x <= 32 && y >= 1 && y <= 32 && z >= 1 && z <= 32 && mat === M.NATURAL && depth < 0.2 && depth > -0.8 && slope > 0.8 && h > 0.6)
      ground.push(px, py, pz, nx, ny, nz, h, s.biome, temp);
  }
  // quads: one per sign-changing lattice edge owned by this chunk
  const idx: number[] = [];
  const quad = (a: number, b: number, cc: number, dd: number, flip: boolean) => {
    if (a < 0 || b < 0 || cc < 0 || dd < 0) return;
    if (flip) idx.push(a, dd, cc, a, cc, b);
    else idx.push(a, b, cc, a, cc, dd);
  };
  for (let z = 1; z <= 32; z++) for (let y = 1; y <= 32; y++) for (let x = 1; x <= 32; x++) {
    const i = x + y * S + z * S2;
    const a = d[i] > 0;
    // x edge
    if (a !== (d[i + 1] > 0)) {
      quad(cv(x, y - 1, z - 1), cv(x, y, z - 1), cv(x, y, z), cv(x, y - 1, z), !a);
    }
    if (a !== (d[i + S] > 0)) {
      quad(cv(x - 1, y, z - 1), cv(x - 1, y, z), cv(x, y, z), cv(x, y, z - 1), !a);
    }
    if (a !== (d[i + S2] > 0)) {
      quad(cv(x - 1, y - 1, z), cv(x, y - 1, z), cv(x, y, z), cv(x - 1, y, z), !a);
    }
  }
  if (idx.length === 0) return { pos: new Float32Array(0), nor: new Float32Array(0), col: new Float32Array(0), sky: new Float32Array(0), dug: new Float32Array(0), idx: new Uint16Array(0), ground };
  return {
    pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Float32Array(col), sky: new Float32Array(sky), dug: new Float32Array(dug),
    idx: nv > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), ground,
  };
}

function cv(x: number, y: number, z: number) { return cellVert[x + y * C + z * C2]; }

function sample(d: Int8Array, x: number, y: number, z: number): number {
  x = Math.min(S - 1.001, Math.max(0, x)); y = Math.min(S - 1.001, Math.max(0, y)); z = Math.min(S - 1.001, Math.max(0, z));
  const x0 = x | 0, y0 = y | 0, z0 = z | 0, tx = x - x0, ty = y - y0, tz = z - z0;
  const i = x0 + y0 * S + z0 * S2;
  const a = d[i] + (d[i + 1] - d[i]) * tx, b = d[i + S] + (d[i + S + 1] - d[i + S]) * tx;
  const e = d[i + S2] + (d[i + S2 + 1] - d[i + S2]) * tx, f = d[i + S2 + S] + (d[i + S2 + S + 1] - d[i + S2 + S]) * tx;
  const ab = a + (b - a) * ty, ef = e + (f - e) * ty;
  return ab + (ef - ab) * tz;
}

function soil(m: M) { return m === M.GRASS || m === M.DIRT; }
