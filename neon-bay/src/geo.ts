import * as THREE from 'three';

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const nMat = new THREE.Matrix3();

/** Accumulates coloured boxes / geometries into one merged BufferGeometry. */
export class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  private c = new THREE.Color();

  /** Axis-aligned box. uvMode 'wall' maps u,v in world metres / 16 (window texture); 'none' puts uv in a flat area. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number | THREE.Color, uvMode: 'wall' | 'none' | 'stretch' = 'none', uvOff = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    this.c.set(color as any);
    const faces: [number[], number[], number[], number[]][] = [];
    // each face: normal, u axis, v axis -> 4 corners
    const F = (n: number[], corners: number[][], uw: number, vh: number, wallUv: boolean) => {
      const base = this.pos.length / 3;
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (let i = 0; i < 4; i++) {
        const p = corners[i];
        this.pos.push(cx + p[0], cy + p[1], cz + p[2]);
        this.nor.push(n[0], n[1], n[2]);
        this.col.push(this.c.r, this.c.g, this.c.b);
        if (uvMode === 'wall' && wallUv) this.uv.push(uvs[i][0] * uw / 16 + uvOff, (uvs[i][1] * vh + (cy - hy)) / 16);
        else if (uvMode === 'stretch') this.uv.push(uvs[i][0], uvs[i][1]);
        else this.uv.push(0.01, 0.01);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    void faces;
    F([0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]], sx, sy, true);
    F([0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]], sx, sy, true);
    F([1, 0, 0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]], sz, sy, true);
    F([-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]], sz, sy, true);
    F([0, 1, 0], [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]], sx, sz, false);
    F([0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]], sx, sz, false);
  }

  /** Merge an arbitrary geometry transformed by matrix, with a flat colour. */
  geom(g: THREE.BufferGeometry, m: THREE.Matrix4, color: number | THREE.Color) {
    this.c.set(color as any);
    nMat.getNormalMatrix(m);
    const p = g.attributes.position, n = g.attributes.normal, base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      tmpV.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(tmpV.x, tmpV.y, tmpV.z);
      if (n) { tmpN.fromBufferAttribute(n, i).applyMatrix3(nMat).normalize(); this.nor.push(tmpN.x, tmpN.y, tmpN.z); }
      else this.nor.push(0, 1, 0);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.uv.push(0.01, 0.01);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  /** Rotated box via matrix. */
  boxM(m: THREE.Matrix4, sx: number, sy: number, sz: number, color: number | THREE.Color) {
    const g = unitBox; const mm = new THREE.Matrix4().makeScale(sx, sy, sz).premultiply(m);
    this.geom(g, mm, color);
  }

  /** Flat quad on the XZ plane with uv repeat (for roads). */
  quad(x0: number, z0: number, x1: number, z1: number, y: number, color: number, u0: number, v0: number, u1: number, v1: number, swap = false) {
    this.c.set(color);
    const base = this.pos.length / 3;
    const P = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
    const U = swap ? [[v0, u0], [v0, u1], [v1, u1], [v1, u0]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (let i = 0; i < 4; i++) {
      this.pos.push(P[i][0], y, P[i][1]); this.nor.push(0, 1, 0); this.col.push(this.c.r, this.c.g, this.c.b);
      this.uv.push(U[i][0], U[i][1]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  get empty() { return this.pos.length === 0; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!; draw(ctx);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
