// Cube-sphere helper used for the far LOD mesh (angle-uniform warp).
const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const T1 = [[0, 1, 0], [0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [0, 1, 0]];
const T2 = [[0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]];

/** u,v in [0,1] → unit direction on face f. Faces wound counter-clockwise from outside. */
export function gridFace(f: number, u: number, v: number, out: number[]): number[] {
  const a = Math.tan((u * 2 - 1) * Math.PI / 4), b = Math.tan((v * 2 - 1) * Math.PI / 4);
  const n = N[f], t1 = T1[f], t2 = T2[f];
  const x = n[0] + a * t1[0] + b * t2[0], y = n[1] + a * t1[1] + b * t2[1], z = n[2] + a * t1[2] + b * t2[2];
  const l = Math.hypot(x, y, z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}
