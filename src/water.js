import * as THREE from 'three';
import { WORLD } from './terrain.js';

// Shared ocean swell: identical in JS (boats, buoyancy) and GLSL (vertex displacement).
const WAVES = [
  // dirX, dirZ, amplitude, wavelength, speed
  [1.0, 0.35, 0.32, 38, 5.2],
  [-0.4, 1.0, 0.2, 21, 3.9],
  [0.7, -0.8, 0.12, 11, 2.8],
  [-1.0, -0.2, 0.07, 6.5, 2.1],
];
export function waveHeight(x, z, t) {
  let h = 0;
  for (const [dx, dz, a, l, s] of WAVES) {
    const n = Math.hypot(dx, dz), k = (Math.PI * 2) / l;
    h += a * Math.sin(((dx * x + dz * z) / n) * k + t * s * k * 0.35);
  }
  return h;
}
const GLSL_WAVES = WAVES.map(([dx, dz, a, l, s]) => {
  const n = Math.hypot(dx, dz), k = (Math.PI * 2) / l;
  return `{ float ph = dot(p, vec2(${(dx / n).toFixed(4)}, ${(dz / n).toFixed(4)})) * ${k.toFixed(5)} + uTime * ${(s * k * 0.35).toFixed(5)};
    h += ${a.toFixed(4)} * sin(ph); g += vec2(${(dx / n).toFixed(4)}, ${(dz / n).toFixed(4)}) * ${(a * k).toFixed(5)} * cos(ph); }`;
}).join('\n');

const VERT = `
uniform float uTime; uniform float uWaveAmp;
varying vec3 vW; varying vec2 vG; varying float vH;
#include <fog_pars_vertex>
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 p = w.xz; float h = 0.0; vec2 g = vec2(0.0);
  ${GLSL_WAVES}
  float fade = 1.0 - smoothstep(250.0, 900.0, length(w.xz - cameraPosition.xz));
  w.y += h * uWaveAmp * fade; vG = g * uWaveAmp * fade; vH = h;
  vW = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = `
uniform float uTime; uniform sampler2D uNormals; uniform sampler2D uDepth; uniform float uWorld;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyTop; uniform vec3 uSkyHorizon; uniform float uNight; uniform float uDay;
varying vec3 vW; varying vec2 vG; varying float vH;
#include <fog_pars_fragment>
float h2(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1))) * 43758.5453); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec2 uv = vW.xz;
  float dist = length(cameraPosition - vW);
  // detail normals: two scrolling samples of the normal map
  vec3 n1 = texture2D(uNormals, uv * 0.031 + vec2(uTime * 0.012, uTime * 0.007)).rbg * 2.0 - 1.0;
  vec3 n2s = texture2D(uNormals, uv * 0.083 - vec2(uTime * 0.017, -uTime * 0.011)).rbg * 2.0 - 1.0;
  vec3 n3 = texture2D(uNormals, uv * 0.0071 + vec2(uTime * 0.003, uTime * 0.002)).rbg * 2.0 - 1.0;
  float detail = mix(1.0, 0.25, smoothstep(30.0, 500.0, dist));
  vec3 N = normalize(vec3(-vG.x, 1.0, -vG.y) + vec3(n1.x + n2s.x * 0.6 + n3.x * 1.2, 0.0, n1.z + n2s.z * 0.6 + n3.z * 1.2) * 0.33 * detail);
  vec3 V = normalize(cameraPosition - vW);
  // water depth from the baked bathymetry
  vec2 duv = (vW.xz + uWorld * 0.5) / uWorld;
  float depth = texture2D(uDepth, duv).r * 20.0 - 4.0;
  if (duv.x < 0.0 || duv.y < 0.0 || duv.x > 1.0 || duv.y > 1.0) depth = 16.0;
  depth = max(depth + vH, 0.0);
  // absorption: turquoise lagoons -> sapphire deep water
  vec3 shallow = vec3(0.10, 0.78, 0.72);
  vec3 mid = vec3(0.0, 0.42, 0.56);
  vec3 deep = vec3(0.0, 0.11, 0.24);
  vec3 body = mix(shallow, mid, smoothstep(0.3, 4.0, depth));
  body = mix(body, deep, smoothstep(3.5, 13.0, depth));
  // subsurface glow on wave crests facing the sun
  float sss = pow(max(dot(V, -vec3(uSunDir.x, 0.0, uSunDir.z)), 0.0), 3.0) * max(vH, 0.0) * 0.8;
  body += vec3(0.05, 0.35, 0.3) * sss * uDay;
  body *= (0.25 + 0.75 * uDay) * (1.0 - uNight * 0.75);
  // fresnel reflection of the sky
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.45));
  vec3 col = mix(body, sky, clamp(fres, 0.0, 1.0));
  // sun glints
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 900.0) * 18.0 + pow(max(dot(N, H), 0.0), 90.0) * 0.4;
  col += uSunColor * spec * step(0.0, uSunDir.y);
  // moon glint
  vec3 Hm = normalize(normalize(vec3(-uSunDir.x, abs(uSunDir.y) * 0.8 + 0.15, -uSunDir.z)) + V);
  col += vec3(0.6, 0.7, 1.0) * pow(max(dot(N, Hm), 0.0), 600.0) * 4.0 * uNight;
  // shoreline foam + wave-crest foam
  float fn = n2(uv * 0.9 + uTime * 0.25) * 0.6 + n2(uv * 2.7 - uTime * 0.4) * 0.4;
  float shore = (1.0 - smoothstep(0.0, 0.9, depth)) * smoothstep(0.35, 0.7, fn + 0.25 * sin(depth * 9.0 - uTime * 2.4));
  float crest = smoothstep(0.42, 0.6, vH) * smoothstep(0.55, 0.8, fn) * 0.6;
  float foam = clamp(shore + crest, 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.98, 1.0) * (0.3 + 0.7 * uDay), foam * 0.85);
  // transparency: see the sand through shallow water
  float alpha = mix(0.35, 0.97, smoothstep(0.0, 5.0, depth));
  alpha = max(alpha, fres * 0.9);
  alpha = max(alpha, foam);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Ocean {
  constructor(scene, normals, depthTex, q) {
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uWaveAmp: { value: 1 }, uNormals: { value: null }, uDepth: { value: null }, uWorld: { value: WORLD },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 1, 1) }, uSkyTop: { value: new THREE.Color() }, uSkyHorizon: { value: new THREE.Color() },
      uNight: { value: 0 }, uDay: { value: 1 },
    }]);
    this.uniforms.uNormals.value = normals; this.uniforms.uDepth.value = depthTex;
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, fog: true });
    const seg = q.waterSeg; this.seg = seg;
    const g = new THREE.PlaneGeometry(3000, 3000, seg, seg); g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    // far ring so the horizon is water in every direction
    const far = new THREE.Mesh(new THREE.RingGeometry(1450, 9000, 64, 1).rotateX(-Math.PI / 2), this.mat);
    far.frustumCulled = false; far.renderOrder = 5; far.position.y = -0.05; this.mesh.add(far);
  }
  update(dt, cam, atm) {
    const u = this.uniforms;
    u.uTime.value += dt;
    u.uSunDir.value.copy(atm.sunDir); u.uSunColor.value.copy(atm.sunColor).multiplyScalar(atm.day);
    u.uSkyTop.value.copy(atm.skyTop); u.uSkyHorizon.value.copy(atm.skyHorizon);
    u.uNight.value = atm.night; u.uDay.value = atm.day;
    const grid = 3000 / this.seg;
    this.mesh.position.set(Math.round(cam.position.x / grid) * grid, 0, Math.round(cam.position.z / grid) * grid);
  }
  get time() { return this.uniforms.uTime.value; }
}
