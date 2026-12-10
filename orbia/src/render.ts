// Materials & celestial scenery: terrain/flora/grass shaders, ocean, far-LOD planet, sky with atmosphere,
// stars, sun, moon, clouds and the atmospheric rim seen from orbit.
import * as THREE from 'three';
import { SEA_R, ATMO_H, CLOUD_R } from './config';
import { Terrain, groundColor, hexTo } from './terrain';
import { cloudTexture, cloudDetailTexture, detailTexture, grassTexture, moonTexture, plankTexture } from './textures';
import { gridFace } from './sphere';

export const U = {
  uSun: { value: new THREE.Vector3(1, 0, 0) },
  uCam: { value: new THREE.Vector3() },
  uFog: { value: new THREE.Color(0.6, 0.7, 0.85) },
  uFogD: { value: 0.006 },
  uNV: { value: 0 },
  uTime: { value: 0 },
  uDet: { value: null as THREE.Texture | null },
  uL: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uLN: { value: 0 },
  uHole: { value: 0 },
  uWind: { value: 1 },
  uGrassFar: { value: 42 },
  uShadow: { value: null as THREE.Texture | null },
  uShadowM: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: 1 / 1024 },
};


const WARP_BODY = (cam: string) => `
  float cr_ = length(${cam});
  float k_ = 1.0 - smoothstep(90.0, 420.0, cr_ - ${SEA_R}.0);
  float r_ = length(w);
  if (k_ <= 0.0 || r_ > ${SEA_R + 700}.0 || r_ < 1.0) return w;
  vec3 up_ = ${cam} / cr_;
  vec3 dir_ = w / r_;
  float c_ = clamp(dot(dir_, up_), -1.0, 1.0);
  vec3 t_ = dir_ - up_ * c_; float tl_ = length(t_);
  if (tl_ < 1e-6) return w;
  t_ /= tl_;
  float th_ = acos(c_);
  float arc_ = ${SEA_R}.0 * min(th_, 1.5);
  vec3 f_ = up_ * (r_ - (th_ > 1.5 ? 4000.0 : 0.0)) + t_ * arc_;
  return mix(w, f_, smoothstep(20.0, 80.0, arc_) * k_);`;
/** Visual flattening near the ground: the planet is small, so from the surface its curve would show
 *  everywhere. Beyond ~20 m the world is gently "unrolled" onto the ground plane under the camera
 *  (azimuthal equidistant), fading out with altitude so from orbit it is a sphere again. Only the drawn
 *  position moves; physics, picking, lighting and shadows use the real geometry. */
export const WARP = /* glsl */`
uniform vec3 uCam;
vec3 flatWarp(vec3 w){${WARP_BODY('uCam')}
}`;
// built-in materials (mobs, players, borders, particles…) get the same warp around the camera
THREE.ShaderChunk.common += `\nvec3 flatWarpB(vec3 w){${WARP_BODY('cameraPosition')}\n}\n`;
THREE.ShaderChunk.project_vertex = /* glsl */`
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
mvPosition.xyz = flatWarpB(mvPosition.xyz);
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;

export const LIGHT_FN = /* glsl */`
uniform vec3 uSun; uniform vec3 uCam; uniform vec3 uFog; uniform float uFogD; uniform float uNV; uniform float uTime;
uniform vec4 uL[8]; uniform int uLN;
uniform sampler2D uShadow; uniform mat4 uShadowM; uniform float uShadowOn; uniform float uShadowTexel;
float shadowAt(vec3 W, vec3 N){
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowM * vec4(W + N * 0.12, 1.0);
  vec3 p = sc.xyz / sc.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = 0.0012;
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    float d = texture2D(uShadow, p.xy + vec2(float(i), float(j)) * uShadowTexel).r;
    s += (p.z - bias > d) ? 0.0 : 1.0;
  }
  s /= 9.0;
  // fade out at the edge of the shadow box
  vec2 e = abs(p.xy - 0.5) * 2.0;
  float edge = smoothstep(0.82, 1.0, max(e.x, e.y));
  return mix(s, 1.0, edge);
}
vec3 shade(vec3 base, vec3 N, vec3 W, float sky){
  vec3 up = normalize(W);
  float su = dot(up, uSun);
  float day = smoothstep(-0.2, 0.25, su);
  float sunVis = smoothstep(-0.06, 0.08, su);
  vec3 sunCol = mix(vec3(1.0, 0.5, 0.25), vec3(1.0, 0.96, 0.88), smoothstep(0.0, 0.4, su));
  float diff = max(dot(N, uSun), 0.0) * sunVis * shadowAt(W, N);
  float hemi = 0.5 + 0.5 * dot(N, up);
  vec3 amb = mix(vec3(0.065, 0.08, 0.13), vec3(0.36, 0.42, 0.52), day) * (0.55 + 0.45 * hemi);
  amb += mix(vec3(0.0), vec3(0.12, 0.09, 0.05), day) * (1.0 - hemi); // bounce light from ground
  vec3 L = (sunCol * diff * 1.05 + amb) * sky + vec3(0.012);
  for (int i = 0; i < 8; i++) {
    if (i >= uLN) break;
    vec3 d = uL[i].xyz - W; float dist = length(d);
    float a = max(0.0, 1.0 - dist / uL[i].w);
    L += vec3(1.0, 0.68, 0.36) * a * a * (0.35 + 0.65 * max(dot(N, d / max(dist, 0.001)), 0.0)) * 1.4;
  }
  L = max(L, vec3(uNV));
  return base * L;
}
vec3 fog(vec3 c, vec3 W){
  float d = length(W - uCam);
  float f = 1.0 - exp(-d * d * uFogD * uFogD);
  return mix(c, uFog, clamp(f, 0.0, 1.0));
}
`;

export function terrainMaterial(lod = false): THREE.ShaderMaterial {
  if (!U.uDet.value) U.uDet.value = detailTexture();
  return new THREE.ShaderMaterial({
    uniforms: U as any,
    vertexShader: /* glsl */`${WARP}
      attribute vec3 color; attribute float sky; attribute float dug;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vSky; varying float vDug;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vCol = color; vSky = sky; vDug = dug;
        gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uDet; uniform float uHole;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vSky; varying float vDug;
      ${LIGHT_FN}
      void main(){
        ${lod ? 'if (uHole > 0.0 && length(vW - uCam) < uHole) discard;' : ''}
        vec3 N = normalize(vN);
        vec3 bw = pow(abs(N), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        float s1 = 0.42, s2 = 0.06;
        vec4 d1 = texture2D(uDet, vW.yz * s1) * bw.x + texture2D(uDet, vW.zx * s1) * bw.y + texture2D(uDet, vW.xy * s1) * bw.z;
        vec4 d2 = texture2D(uDet, vW.yz * s2) * bw.x + texture2D(uDet, vW.zx * s2) * bw.y + texture2D(uDet, vW.xy * s2) * bw.z;
        float camD = length(vW - uCam);
        float fine = mix(0.72 + 0.56 * d1.r, 1.0, smoothstep(30.0, 90.0, camD));
        vec3 base = vCol * fine * (0.86 + 0.28 * d2.g);
        // dug holes: a crisp, slightly ragged turf rim, then brown earth down the walls and floor
        if (vDug > 0.05) {
          float cut = smoothstep(0.30, 0.36, vDug + (d1.g - 0.5) * 0.22);
          vec3 earth = vec3(0.52, 0.37, 0.24) * (0.8 + 0.4 * d1.r);
          // shadow just under the overhanging turf, and the pit gets darker toward the floor
          earth *= 1.0 - 0.45 * smoothstep(0.34, 0.42, vDug) * (1.0 - smoothstep(0.42, 0.75, vDug));
          earth *= 1.0 - 0.35 * smoothstep(0.5, 1.6, vDug);
          base = mix(base, earth, cut);
          // the turf lip right at the edge catches light
          base *= 1.0 + 0.18 * smoothstep(0.18, 0.3, vDug) * (1.0 - cut);
        }
        // micro-normal from detail for a rougher, rocky look
        N = normalize(N + (vec3(d1.b, d1.r, d2.b) - 0.5) * 0.35 * (1.0 - smoothstep(20.0, 60.0, camD)));
        float sky = min(vSky, 1.0);
        vec3 c = shade(base, N, vW, sky);
        if (vSky > 1.5) c = vCol * 1.25 + vec3(0.15, 0.1, 0.0);
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}

export function floraMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: U as any,
    vertexShader: /* glsl */`${WARP}
      attribute vec3 color; attribute float sway; uniform float uTime;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0);
        float ph = dot(w.xyz, vec3(0.13, 0.17, 0.11));
        w.xyz += vec3(sin(uTime * 1.3 + ph), cos(uTime * 1.1 + ph * 1.3), sin(uTime * 0.9 + ph * 0.7)) * 0.07 * sway;
        vW = w.xyz; vN = normal; vCol = color; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying vec3 vN; varying vec3 vW;
      ${LIGHT_FN}
      void main(){ vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
        vec3 c = shade(vCol, N, vW, 1.0);
        // soft translucency of leaves toward the sun
        gl_FragColor = vec4(fog(c, vW), 1.0); }`,
    side: THREE.DoubleSide,
  });
}

export function grassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uTex: { value: grassTexture() } } as any,
    vertexShader: /* glsl */`${WARP}
      attribute vec3 color; attribute float sway; uniform float uTime; uniform float uWind;
      varying vec3 vCol; varying vec3 vW; varying vec2 vUv;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0);
        float ph = dot(w.xyz, vec3(0.31, 0.27, 0.23));
        vec3 up = normalize(w.xyz);
        vec3 t = normalize(cross(up, vec3(0.3, 0.8, 0.5)));
        w.xyz += t * sin(uTime * 2.2 + ph) * 0.12 * sway * uWind;
        vW = w.xyz; vCol = color; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uTex; uniform float uGrassFar;
      varying vec3 vCol; varying vec3 vW; varying vec2 vUv;
      ${LIGHT_FN}
      void main(){ vec4 t = texture2D(uTex, vUv);
        float d = length(vW - uCam);
        if (t.a < 0.5 || d > uGrassFar) discard;
        vec3 up = normalize(vW);
        vec3 c = shade(t.rgb * vCol, up, vW, 1.0);
        gl_FragColor = vec4(fog(c, vW), 1.0); }`,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------- land mask (ocean discard over land, LOD colours)
export function buildLandMap(t: Terrain): THREE.DataTexture {
  const W = 512, H = 256;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * Math.PI * 2;
      const h = t.height(cl * Math.cos(lon), sl, cl * Math.sin(lon));
      const i = (y * W + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + h * 2)); // encoded height
      data[i + 1] = data[i + 2] = 0; data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.wrapS = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function oceanMesh(land: THREE.Texture): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(SEA_R, 64);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uLand: { value: land } } as any,
    vertexShader: /* glsl */`${WARP}
      uniform float uTime; varying vec3 vW; varying vec3 vP;
      void main(){ vec3 p = position; vec3 n = normalize(p);
        float w = sin(dot(p, vec3(0.21, 0.11, 0.17)) + uTime * 1.2) * 0.12 + sin(dot(p, vec3(-0.13, 0.27, 0.07)) + uTime * 1.7) * 0.08;
        p += n * w; vP = p; vec4 wp = modelMatrix * vec4(p, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(wp.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uLand;
      varying vec3 vW; varying vec3 vP;
      ${LIGHT_FN}
      void main(){
        vec3 up = normalize(vW);
        vec2 uv = vec2(atan(up.z, up.x) / 6.2831853, asin(clamp(up.y, -1.0, 1.0)) / 3.14159265 + 0.5);
        float h = (texture2D(uLand, uv).r * 255.0 - 128.0) / 2.0;
        if (h > 3.0) discard;
        // procedural wave normals
        float t = uTime;
        vec3 q = vW * 0.35;
        vec3 wn = vec3(sin(q.x * 1.3 + t * 1.4) + sin(q.z * 2.1 - t * 1.1), sin(q.y * 1.7 + t * 1.2) + sin(q.x * 2.7 + t * 0.8), sin(q.z * 1.5 - t * 1.6) + sin(q.y * 2.3 + t));
        vec3 N = normalize(up + wn * 0.06);
        vec3 V = normalize(uCam - vW);
        bool below = length(uCam) < length(vW);
        if (below) N = -N;
        float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        float su = dot(up, uSun);
        float day = smoothstep(-0.2, 0.25, su);
        vec3 deep = vec3(0.02, 0.12, 0.25), shallow = vec3(0.07, 0.42, 0.48);
        vec3 base = mix(deep, shallow, smoothstep(-25.0, 0.0, h));
        vec3 skyc = mix(vec3(0.02, 0.03, 0.06), vec3(0.5, 0.65, 0.85), day);
        vec3 c = shade(base, N, vW, 1.0);
        c = mix(c, skyc, fres * 0.65);
        vec3 H = normalize(uSun + V);
        c += vec3(1.0, 0.92, 0.8) * pow(max(dot(N, H), 0.0), 220.0) * 2.5 * smoothstep(-0.05, 0.1, su);
        // shore foam
        c += vec3(0.8) * smoothstep(-1.2, 0.5, h) * (0.5 + 0.5 * sin(t * 2.0 + length(vW) * 3.0)) * 0.35;
        float a = below ? 0.6 : mix(0.82, 0.97, fres);
        gl_FragColor = vec4(fog(c, vW), a);
      }`,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 2;
  return m;
}

/** Whole-planet low-res terrain for distant views and orbit. Sunk slightly so detailed chunks cover it. */
export function lodPlanet(t: Terrain): THREE.Mesh {
  const RES = 96;
  const pos: number[] = [], col: number[] = [], sky: number[] = [], idx: number[] = [];
  const c = [0, 0, 0], d = [0, 0, 0];
  for (let f = 0; f < 6; f++) {
    const base = pos.length / 3;
    for (let j = 0; j <= RES; j++) for (let i = 0; i <= RES; i++) {
      gridFace(f, i / RES, j / RES, d);
      const s = t.surface(d[0], d[1], d[2]);
      const r = SEA_R + Math.max(s.h, -80) - 1.6;
      pos.push(d[0] * r, d[1] * r, d[2] * r);
      groundColor(t, s, 0, d[0] * r, d[1] * r, d[2] * r, 0.95 - Math.min(0.4, Math.max(0, s.h - 40) / 200), 0, c);
      // forests look darker from afar
      col.push(c[0], c[1], c[2]); sky.push(1);
    }
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      const a = base + j * (RES + 1) + i;
      idx.push(a, a + 1, a + RES + 2, a, a + RES + 2, a + RES + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('sky', new THREE.Float32BufferAttribute(sky, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, terrainMaterial(true));
  m.frustumCulled = false;
  return m;
}

export function skyDome(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uSeaR: { value: SEA_R }, uAtmo: { value: ATMO_H } } as any,
    vertexShader: /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun; uniform vec3 uCam; uniform float uSeaR; uniform float uAtmo; uniform float uNV;
      varying vec3 vW;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        vec3 dir = normalize(vW - uCam);
        float rc = length(uCam); vec3 up = uCam / rc;
        float alt = clamp((rc - uSeaR) / uAtmo, 0.0, 1.0);
        float su = dot(up, uSun);
        float day = smoothstep(-0.22, 0.25, su);
        float hz = -sqrt(max(0.0, 1.0 - (uSeaR * uSeaR) / (rc * rc)));
        float e = clamp((dot(dir, up) - hz) / (1.0 - hz), 0.0, 1.0);
        vec3 zen = mix(vec3(0.01, 0.015, 0.04), vec3(0.16, 0.36, 0.78), day);
        vec3 hor = mix(vec3(0.03, 0.04, 0.08), vec3(0.62, 0.76, 0.92), day);
        vec3 col = mix(hor, zen, pow(e, 0.42));
        float sd = dot(dir, uSun);
        float dusk = exp(-su * su * 22.0);
        col += vec3(1.0, 0.42, 0.12) * pow(max(sd, 0.0), 5.0) * dusk * (1.0 - e) * 1.1;
        col += vec3(0.9, 0.35, 0.2) * dusk * (1.0 - e) * 0.18;
        float space = smoothstep(0.25, 1.0, alt);
        col = mix(col, vec3(0.0), space);
        // stars
        vec3 sp = floor(dir * 420.0);
        float st = hash(sp);
        float star = smoothstep(0.9975, 1.0, st) * (0.5 + 0.5 * hash(sp + 3.1));
        col += vec3(star) * clamp((1.0 - day) + space, 0.0, 1.0) * 1.4;
        // milky band
        float band = exp(-pow(dot(dir, normalize(vec3(0.3, 0.8, -0.5))), 2.0) * 60.0);
        col += vec3(0.025, 0.024, 0.035) * band * clamp((1.0 - day) + space, 0.0, 1.0) * (0.6 + 0.4 * hash(floor(dir * 90.0)));
        // sun
        col += vec3(1.0, 0.92, 0.75) * smoothstep(0.9993, 0.9997, sd) * 6.0;
        col += vec3(1.0, 0.8, 0.5) * pow(max(sd, 0.0), 60.0) * (0.35 + space * 0.4);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  m.renderOrder = -10; m.frustumCulled = false;
  return m;
}

export function atmosphereShell(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uFade: { value: 0 } } as any,
    vertexShader: /* glsl */`varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(position); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun; uniform vec3 uCam; uniform float uFade;
      varying vec3 vW; varying vec3 vN;
      void main(){
        vec3 V = normalize(uCam - vW);
        float rim = 1.0 - abs(dot(vN, V));
        float lit = smoothstep(-0.35, 0.4, dot(vN, uSun));
        vec3 c = mix(vec3(0.35, 0.6, 1.0), vec3(1.0, 0.55, 0.3), exp(-pow(dot(vN, uSun), 2.0) * 25.0) * 0.6);
        float a = pow(rim, 2.6) * lit * uFade;
        gl_FragColor = vec4(c * a * 1.6, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(SEA_R + 55, 96, 48), mat);
  m.renderOrder = 5;
  return m;
}

/** Volumetric-looking clouds: a stack of thin shells slicing one cloud field. Higher shells only show where
 *  the cloud is dense, so each cloud gets a domed top, a flat grey base and a soft, wispy edge; light comes
 *  from the sun with self-shadowing (density sampled toward the sun) and a silver lining against the light. */
export const CLOUD_SHELLS = 7, CLOUD_THICK = 30;
export function cloudLayer(seed: number): THREE.Group {
  const grp = new THREE.Group();
  const tex = cloudTexture(seed), det = cloudDetailTexture();
  const shared = { uTex: { value: tex }, uDet2: { value: det }, uRot: { value: 0 } };
  for (let i = 0; i < CLOUD_SHELLS; i++) {
    const f = i / (CLOUD_SHELLS - 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, ...shared, uF: { value: f } } as any,
      vertexShader: /* glsl */`${WARP}
 varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex; uniform sampler2D uDet2; uniform vec3 uSun; uniform vec3 uCam; uniform float uRot; uniform float uF; uniform float uTime;
        varying vec2 vUv; varying vec3 vW;
        void main(){
          vec2 uv = vec2(vUv.x + uRot, vUv.y);
          vec4 c = texture2D(uTex, uv);
          float lat = (vUv.y - 0.5) * 3.14159;
          vec2 duv = vec2(1.0 / max(cos(lat), 0.2), 1.0);
          float wisp = texture2D(uDet2, uv * vec2(90.0, 45.0) * vec2(1.0, 1.0) + vec2(uTime * 0.002, 0.0)).r;
          float wisp2 = texture2D(uDet2, uv * vec2(260.0, 130.0) - vec2(uTime * 0.003, 0.0)).g;
          float d = c.r - (1.0 - wisp) * 0.22 - (1.0 - wisp2) * 0.08;
          // dome: upper slices need more density (and taller "top" where the cloud is puffy)
          float thr = 0.06 + uF * uF * (0.95 - c.g * 0.45);
          float a = smoothstep(thr, thr + 0.16, d);
          if (a < 0.01) discard;
          vec3 up = normalize(vW);
          float su = dot(up, uSun);
          float day = smoothstep(-0.2, 0.25, su);
          // self-shadow: how much cloud lies toward the sun
          vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), up) + vec3(1e-5));
          vec3 north = cross(up, east);
          vec2 sdir = vec2(dot(uSun, east), dot(uSun, north));
          float occ = texture2D(uTex, uv + sdir * duv * vec2(0.004, 0.006)).r;
          float lit = clamp(0.35 + 0.65 * uF + 0.25 * c.b - occ * 0.45 * (1.0 - uF * 0.5), 0.0, 1.2);
          vec3 base = mix(vec3(0.52, 0.56, 0.64), vec3(1.0, 0.99, 0.97), lit);
          // sunset colours on the lit side
          float dusk = exp(-su * su * 20.0);
          base = mix(base, base * vec3(1.25, 0.72, 0.5), dusk * 0.75 * lit);
          // silver lining: thin edges glow when you look toward the sun
          vec3 V = normalize(vW - uCam);
          float fwd = pow(max(dot(V, uSun), 0.0), 8.0);
          base += vec3(1.0, 0.92, 0.8) * fwd * (1.0 - a) * 0.9 * day;
          vec3 col = mix(vec3(0.05, 0.06, 0.09), base, day);
          float dist = length(vW - uCam);
          float fade = 1.0 - smoothstep(1100.0, 2800.0, dist);
          // when the ground is drawn flat, clouds past the real horizon would stand up as walls: fade them
          float flatK = 1.0 - smoothstep(90.0, 420.0, length(uCam) - ${SEA_R}.0);
          float th = acos(clamp(dot(up, normalize(uCam)), -1.0, 1.0));
          float edgeFade = 1.0 - smoothstep(0.75, 1.15, th) * flatK;
          gl_FragColor = vec4(col, a * (0.55 + 0.25 * uF) * max(fade, 0.3 * (1.0 - flatK)) * edgeFade * (0.3 + 0.7 * day));
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(CLOUD_R + f * CLOUD_THICK, 128, 64), mat);
    m.renderOrder = 4; m.userData.f = f;
    grp.add(m);
  }
  grp.userData.rot = shared.uRot;
  return grp;
}
/** Draw the shells back to front for wherever the camera is. */
export function sortClouds(g: THREE.Group, camR: number) {
  const below = camR < CLOUD_R + CLOUD_THICK / 2;
  for (const m of g.children) m.renderOrder = 4 + (below ? (1 - m.userData.f) : m.userData.f) * 0.9;
}

let plankTex: THREE.Texture | null = null, trimTex: THREE.Texture | null = null;
/** Wood blocks: real-looking plank texture, lit like the terrain (sun, shadows, torches, fog). */
export function blockMaterial(trim: boolean): THREE.ShaderMaterial {
  if (!plankTex) { plankTex = plankTexture(false); trimTex = plankTexture(true); }
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uPlank: { value: trim ? trimTex : plankTex } } as any,
    vertexShader: /* glsl */`${WARP}
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPlank;
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      ${LIGHT_FN}
      void main(){
        vec3 base = texture2D(uPlank, vUv).rgb / 255.0 * 255.0;
        vec3 N = normalize(vN);
        vec3 c = shade(base * 1.15, N, vW, 1.0) + base * 0.07 * (0.3 + 0.7 * smoothstep(-0.2, 0.25, dot(normalize(vW), uSun)));
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}
/** Soft fabric in one colour (bed blankets, pillows) with a faint weave. */
export function clothMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uCol: { value: new THREE.Color(color) } } as any,
    vertexShader: /* glsl */`${WARP}
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(flatWarp(w.xyz), 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol;
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      ${LIGHT_FN}
      void main(){
        float wv = 0.93 + 0.07 * sin(vUv.x * 140.0) * sin(vUv.y * 140.0);
        vec3 c = shade(uCol * wv, normalize(vN), vW, 1.0);
        gl_FragColor = vec4(fog(c, vW), 1.0);
      }`,
  });
}
export function glassMaterial(): THREE.Material {
  return new THREE.MeshBasicMaterial({ color: 0xc9e6f2, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
}

export function moonMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), new THREE.MeshLambertMaterial({ map: moonTexture() }));
  return m;
}

export function setFogFromSky(camPos: THREE.Vector3, sun: THREE.Vector3, underwater: boolean): void {
  const rc = camPos.length(); const up = camPos.clone().divideScalar(rc);
  const su = up.dot(sun);
  const day = THREE.MathUtils.smoothstep(su, -0.22, 0.25);
  const alt = THREE.MathUtils.clamp((rc - SEA_R) / ATMO_H, 0, 1);
  const c = [0, 0, 0];
  const hor = new THREE.Color().setRGB(0.03 + 0.59 * day, 0.04 + 0.72 * day, 0.08 + 0.84 * day);
  const dusk = Math.exp(-su * su * 22);
  hor.r += 0.18 * dusk * 0.9; hor.g += 0.06 * dusk;
  if (underwater) { hexTo(0x0b3550, c); U.uFog.value.setRGB(c[0] * (0.2 + day), c[1] * (0.2 + day), c[2] * (0.25 + day)); U.uFogD.value = 0.05; return; }
  U.uFog.value.copy(hor);
  U.uFogD.value = 0.0055 * (1 - alt) + 0.00004;
}
