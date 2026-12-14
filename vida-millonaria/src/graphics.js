// Gráficos avanzados: cielo físico, reflejos del cielo (IBL), océano con reflejos,
// posprocesado (oclusión ambiental, bloom, antialiasing) y niveles de calidad.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';

export const QUALITIES = {
  normal: { name: 'Normal', pr: 1, shadow: 1024, post: false, ao: false, water: false, ibl: false, npcs: 30, traffic: 14, npcDist: 110 },
  alta: { name: 'Alta', pr: 1.5, shadow: 2048, post: true, ao: false, water: false, ibl: true, npcs: 45, traffic: 20, npcDist: 160 },
  ultra: { name: 'Ultra realista', pr: 2, shadow: 4096, post: true, ao: true, water: true, ibl: true, npcs: 60, traffic: 28, npcDist: 220 },
};
const KEY = 'vida-millonaria-calidad';
const isPhone = matchMedia('(pointer: coarse)').matches;
export function getQuality() {
  const q = localStorage.getItem(KEY);
  return QUALITIES[q] ? q : (isPhone ? 'alta' : 'ultra');
}
export function setQuality(q) { localStorage.setItem(KEY, q); }

// ------------------------------------------------------------------ cielo
export function makeSky(scene) {
  const sky = new Sky();
  sky.scale.setScalar(8000);
  // El cielo físico es muy luminoso: lo bajamos para que encaje con la exposición del juego.
  sky.material.fragmentShader = sky.material.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * 0.42, 1.0 );');
  const u = sky.material.uniforms;
  u.turbidity.value = 2.2; u.rayleigh.value = 1.1; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  scene.add(sky);

  // estrellas
  const N = 2500, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y) * 0.95 + 0.05; v.normalize().multiplyScalar(7000);
    pos.set([v.x, v.y, v.z], i * 3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  // luna
  const moon = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf4f1e6, fog: false, transparent: true, opacity: 0 }));
  scene.add(moon);

  // escena solo con el cielo para generar el mapa de reflejos
  const envScene = new THREE.Scene();
  const envSky = new Sky(); envSky.scale.setScalar(1000);
  envSky.material = sky.material;
  envScene.add(envSky);

  return {
    sky, stars, moon,
    update(cam, sunDir, night) {
      sky.position.copy(cam); stars.position.copy(cam);
      u.sunPosition.value.copy(sunDir);
      stars.material.opacity = THREE.MathUtils.smoothstep(night, 0.5, 0.95);
      moon.material.opacity = stars.material.opacity;
      moon.position.copy(cam).addScaledVector(new THREE.Vector3(-sunDir.x, Math.abs(sunDir.y) * 0.8 + 0.25, -sunDir.z).normalize(), 6500);
    },
    envScene,
  };
}

// Regenera el mapa de entorno desde el cielo cuando el sol se mueve.
export function makeIbl(renderer, scene, skyObj, fallback) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  let rt = null, lastY = 99, lastT = 0;
  return {
    update(sunDir, enabled, now) {
      if (!enabled) { if (scene.environment !== fallback) scene.environment = fallback; return; }
      if (Math.abs(sunDir.y - lastY) < 0.03 && now - lastT < 20000) return;
      lastY = sunDir.y; lastT = now;
      const old = rt;
      rt = pmrem.fromScene(skyObj.envScene, 0, 1, 2000);
      scene.environment = rt.texture;
      if (old) old.dispose();
    },
  };
}

// ------------------------------------------------------------------ océano
function waterNormals() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S);
  const waves = [];
  for (let i = 0; i < 14; i++) waves.push([Math.round((Math.random() * 2 - 1) * (2 + i)), Math.round((Math.random() * 2 - 1) * (2 + i)), Math.random() * 6.28, 1 / (1 + i * 0.6)]);
  const h = (u, v) => { let s = 0; for (const [a, b, p, amp] of waves) s += Math.sin((a * u + b * v) * Math.PI * 2 + p) * amp; return s; };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i / S, v = j / S, e = 1 / S;
    const dx = (h(u + e, v) - h(u - e, v)) * 0.12, dy = (h(u, v + e) - h(u, v - e)) * 0.12;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize();
    const k = (j * S + i) * 4;
    img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
let normTex = null;
export function makeSea(quality, w, h, sunDir) {
  normTex = normTex || waterNormals();
  if (QUALITIES[quality].water) {
    const water = new Water(new THREE.PlaneGeometry(w, h), {
      textureWidth: 1024, textureHeight: 1024, waterNormals: normTex, sunDirection: sunDir.clone(), sunColor: 0xffffff,
      waterColor: 0x0b4a6a, distortionScale: 2.5, fog: true,
    });
    water.material.uniforms.size.value = 3;
    water.rotation.x = -Math.PI / 2;
    water.userData.update = (dt, sd, night) => {
      water.material.uniforms.time.value += dt * 0.6;
      water.material.uniforms.sunDirection.value.copy(sd);
      water.material.uniforms.sunColor.value.setScalar(1 - night * 0.9);
    };
    return water;
  }
  const tex = normTex.clone(); tex.needsUpdate = true; tex.repeat.set(w / 40, h / 40);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0f5778, roughness: 0.06, metalness: 0.1, normalMap: tex, normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 1, clearcoatRoughness: 0.05 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  sea.rotation.x = -Math.PI / 2;
  sea.userData.update = (dt) => { tex.offset.x += dt * 0.01; tex.offset.y += dt * 0.006; };
  return sea;
}

// ------------------------------------------------------------------ posprocesado
export function makePost(renderer, scene, camera, quality) {
  const Q = QUALITIES[quality];
  if (!Q.post) return null;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  let ao = null;
  if (Q.ao) {
    ao = new GTAOPass(scene, camera, size.x, size.y);
    ao.output = GTAOPass.OUTPUT.Default;
    ao.blendIntensity = 0.85;
    ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 2, scale: 1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    composer.addPass(ao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.25, 0.5, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const smaa = new SMAAPass(size.x, size.y);
  composer.addPass(smaa);
  return {
    composer, bloom, ao,
    setSize(w, h) { composer.setSize(w, h); },
    render(night) {
      bloom.strength = 0.1 + night * 0.22;
      bloom.threshold = 1.6 - night * 0.5;
      composer.render();
    },
    dispose() { composer.dispose(); },
  };
}
