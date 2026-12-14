// Modelos procedurales: personas, vehículos, monumentos (a escala real), casas, tiendas y el penthouse.
import * as THREE from 'three';

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

// ---------------------------------------------------------------- personas
const G = {
  pelvis: new THREE.CapsuleGeometry(0.15, 0.08, 6, 14),
  chest: new THREE.CapsuleGeometry(0.17, 0.26, 6, 16),
  thigh: new THREE.CapsuleGeometry(0.08, 0.36, 6, 12),
  shin: new THREE.CapsuleGeometry(0.062, 0.36, 6, 12),
  upperArm: new THREE.CapsuleGeometry(0.056, 0.22, 6, 10),
  foreArm: new THREE.CapsuleGeometry(0.047, 0.21, 6, 10),
  head: new THREE.SphereGeometry(0.112, 28, 22),
  jaw: new THREE.SphereGeometry(0.085, 20, 14),
  nose: new THREE.ConeGeometry(0.018, 0.05, 8),
  ear: new THREE.SphereGeometry(0.024, 10, 8),
  brow: new THREE.CapsuleGeometry(0.008, 0.032, 3, 6),
  lip: new THREE.CapsuleGeometry(0.009, 0.03, 3, 8),
  hairShort: new THREE.SphereGeometry(0.12, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
  hairLong: new THREE.CapsuleGeometry(0.105, 0.2, 6, 16),
  bun: new THREE.SphereGeometry(0.06, 14, 10),
  hand: new THREE.SphereGeometry(0.045, 12, 10),
  shoe: new THREE.CapsuleGeometry(0.055, 0.16, 6, 10),
  neck: new THREE.CylinderGeometry(0.048, 0.056, 0.12, 14),
  eye: new THREE.SphereGeometry(0.017, 12, 10),
  iris: new THREE.SphereGeometry(0.009, 8, 6),
  skirt: new THREE.CylinderGeometry(0.2, 0.38, 0.9, 24, 1, true),
  collar: new THREE.TorusGeometry(0.07, 0.016, 6, 16),
};
G.shoe.rotateX(Math.PI / 2);
const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f2ee, roughness: 0.15, clearcoat: 1 });
const irisMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0c, roughness: 0.2 });
for (const g of Object.values(G)) g.userData.shared = true;
eyeMat.userData.shared = true; irisMat.userData.shared = true;

const skinMat = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.55, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffd0b8) });
const clothMat = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.82, sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.3) });

export function makeHuman({ skin, shirt, pants, shoes = 0x222222, hair, female = false, scale = 1 }) {
  const g = new THREE.Group();
  const mats = { skin: skinMat(skin), shirt: clothMat(shirt), pants: clothMat(pants), shoes: M(shoes, { roughness: 0.35 }), hair: new THREE.MeshPhysicalMaterial({ color: hair, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color(hair).lerp(new THREE.Color(0xffffff), 0.25) }) };
  const lipMat = M(new THREE.Color(skin).multiplyScalar(0.75).lerp(new THREE.Color(0xb05050), 0.35).getHex(), { roughness: 0.4 });
  const body = new THREE.Group(); g.add(body);
  const hipW = female ? 0.1 : 0.095;
  mesh(G.pelvis, mats.pants, 0, 0.98, 0, body).scale.set(female ? 1.15 : 1.05, 1, 0.75);
  const legs = [], knees = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(hipW * s, 0.95, 0); body.add(hip);
    mesh(G.thigh, mats.pants, 0, -0.22, 0, hip);
    const knee = new THREE.Group(); knee.position.y = -0.47; hip.add(knee);
    mesh(G.shin, mats.pants, 0, -0.2, 0, knee);
    mesh(G.shoe, mats.shoes, 0, -0.43, 0.04, knee);
    legs.push(hip); knees.push(knee);
  }
  const torso = mesh(G.chest, mats.shirt, 0, 1.3, 0, body);
  torso.scale.set(female ? 0.92 : 1.12, 1, 0.66);
  if (female) for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.06, 14, 10), mats.shirt, 0.065 * s, 1.36, 0.085, body);
  mesh(G.collar, mats.shirt, 0, 1.53, 0, body).rotation.x = Math.PI / 2;
  const arms = [], elbows = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set((female ? 0.2 : 0.235) * s, 1.48, 0); body.add(sh);
    mesh(new THREE.SphereGeometry(0.062, 14, 10), mats.shirt, 0, -0.01, 0, sh);
    mesh(G.upperArm, mats.shirt, 0, -0.15, 0, sh);
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    mesh(G.foreArm, mats.shirt, 0, -0.13, 0, el);
    const hand = mesh(G.hand, mats.skin, 0, -0.29, 0.005, el); hand.scale.set(0.75, 1.15, 0.5);
    arms.push(sh); elbows.push(el);
  }
  mesh(G.neck, mats.skin, 0, 1.6, 0, body);
  const head = new THREE.Group(); head.position.y = 1.735; body.add(head);
  mesh(G.head, mats.skin, 0, 0.015, -0.005, head).scale.set(0.9, 1.05, 1);
  mesh(G.jaw, mats.skin, 0, -0.04, 0.02, head).scale.set(female ? 0.92 : 1.02, 0.95, 0.95);
  const face = new THREE.Group(); head.add(face);
  const nose = mesh(G.nose, mats.skin, 0, -0.005, 0.108, face); nose.rotation.x = 0.35;
  for (const s of [-1, 1]) {
    mesh(G.ear, mats.skin, 0.1 * s, 0, 0, face).scale.set(0.5, 1, 0.8);
    mesh(G.eye, eyeMat, 0.036 * s, 0.022, 0.088, face);
    mesh(G.iris, irisMat, 0.036 * s, 0.022, 0.103, face);
    const br = mesh(G.brow, mats.hair, 0.037 * s, 0.05, 0.1, face); br.rotation.z = Math.PI / 2 + 0.15 * s;
  }
  const lip = mesh(G.lip, lipMat, 0, -0.05, 0.1, face); lip.rotation.z = Math.PI / 2;
  const style = female ? (Math.random() < 0.3 ? 'bun' : 'long') : (Math.random() < 0.15 ? 'bald' : 'short');
  if (style !== 'bald') { const hc = mesh(G.hairShort, mats.hair, 0, 0.03, -0.012, head); hc.scale.set(0.97, 1, 1.03); hc.rotation.x = -0.42; }
  if (style === 'long') mesh(G.hairLong, mats.hair, 0, -0.1, -0.075, head).scale.set(1.0, 1, 0.55);
  if (style === 'bun') mesh(G.bun, mats.hair, 0, 0.09, -0.09, head);
  const skirt = mesh(G.skirt, mats.pants, 0, 0.62, 0, body);
  skirt.visible = false;
  face.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  g.scale.setScalar(scale * (female ? 0.95 : 1.02));
  const acc = new THREE.Group(); head.add(acc);
  g.userData = { face, legs, knees, arms, elbows, body, head, mats, skirt, torso, acc, phase: Math.random() * 6, accItems: {} };
  return g;
}

export function animateHuman(h, dt, speed, mode = 'walk') {
  const u = h.userData;
  if (mode === 'dance') {
    u.phase += dt * 7;
    const s = Math.sin(u.phase);
    u.body.position.y = Math.abs(s) * 0.08 - 0.03;
    u.arms[0].rotation.set(Math.PI * 0.85 + s * 0.3, 0, -0.3);
    u.arms[1].rotation.set(Math.PI * 0.85 - s * 0.3, 0, 0.3);
    u.elbows[0].rotation.x = u.elbows[1].rotation.x = -0.5 - Math.abs(s) * 0.4;
    u.legs[0].rotation.x = s * 0.2 - 0.2; u.legs[1].rotation.x = -s * 0.2 - 0.2;
    u.knees[0].rotation.x = u.knees[1].rotation.x = 0.4 + Math.abs(s) * 0.3;
    u.head.rotation.x = Math.sin(u.phase * 2) * 0.12;
    return;
  }
  const amp = Math.min(1, speed / 4);
  u.phase += dt * (3 + speed * 1.3);
  const s = Math.sin(u.phase), c = Math.cos(u.phase);
  u.legs[0].rotation.x = s * 0.6 * amp; u.legs[1].rotation.x = -s * 0.6 * amp;
  u.knees[0].rotation.x = Math.max(0, -c) * 1.0 * amp + 0.03;
  u.knees[1].rotation.x = Math.max(0, c) * 1.0 * amp + 0.03;
  u.arms[0].rotation.set(-s * 0.5 * amp, 0, 0.07); u.arms[1].rotation.set(s * 0.5 * amp, 0, -0.07);
  u.elbows[0].rotation.x = -0.15 - Math.max(0, s) * 0.5 * amp;
  u.elbows[1].rotation.x = -0.15 - Math.max(0, -s) * 0.5 * amp;
  u.body.position.y = Math.abs(c) * 0.04 * amp - 0.02 * amp;
  u.body.rotation.y = s * 0.08 * amp;
  u.head.rotation.x = 0;
  // respiración
  u.torso.scale.y = 1 + Math.sin(performance.now() / 700 + u.phase) * 0.012 * (1 - amp);
}

const gold = () => M(0xd4af37, { metalness: 1, roughness: 0.25 });
export function dressHuman(h, outfit, acc) {
  const u = h.userData;
  u.mats.shirt.color.setHex(outfit.shirt);
  u.mats.pants.color.setHex(outfit.pants);
  u.mats.shoes.color.setHex(acc.sneakers ? 0xf5f5f5 : outfit.shoes);
  u.skirt.visible = !!outfit.dress;
  for (const k of Object.keys(u.accItems)) { u.accItems[k].removeFromParent(); }
  u.accItems = {};
  const add = (k, obj, parent) => { parent.add(obj); u.accItems[k] = obj; };
  if (outfit.tie) add('tie', mesh(box(0.05, 0.3, 0.02), M(outfit.tie, { roughness: 0.35 }), 0, 1.36, 0.125), u.body);
  if (outfit.stripe) add('stripe', mesh(box(0.42, 0.045, 0.26), M(outfit.stripe), 0, 1.3, 0), u.body);
  if (acc.glasses) {
    const g = new THREE.Group();
    for (const s of [-1, 1]) mesh(box(0.07, 0.04, 0.02), M(0x050505, { metalness: 0.8, roughness: 0.1 }), 0.042 * s, 0.025, 0.112, g);
    mesh(box(0.2, 0.012, 0.012), gold(), 0, 0.04, 0.11, g);
    add('glasses', g, u.head);
  }
  if (acc.chain) {
    const c = mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 24), gold(), 0, 1.5, 0.04);
    c.rotation.x = Math.PI / 2 - 0.5; c.scale.set(1, 1.2, 1);
    add('chain', c, u.body);
  }
  if (acc.watch) add('watch', mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 12), M(0xe8e8f0, { metalness: 1, roughness: 0.1, emissive: 0x334466, emissiveIntensity: 0.4 }), 0, -0.22, 0), u.elbows[0]);
  if (acc.cap) {
    const g = new THREE.Group();
    mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0xffffff), 0, 0.03, 0, g);
    mesh(box(0.2, 0.02, 0.14), M(0x111111), 0, 0.04, 0.13, g);
    add('cap', g, u.head);
  }
  if (acc.crown) {
    const g = new THREE.Group();
    mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.07, 16, 1, true), gold(), 0, 0.13, 0, g);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      mesh(new THREE.ConeGeometry(0.02, 0.07, 6), gold(), Math.sin(a) * 0.105, 0.2, Math.cos(a) * 0.105, g);
      mesh(new THREE.OctahedronGeometry(0.018), M(0xaee8ff, { metalness: 0.2, roughness: 0, emissive: 0x4488ff, emissiveIntensity: 0.6 }), Math.sin(a) * 0.11, 0.14, Math.cos(a) * 0.11, g);
    }
    add('crown', g, u.head);
  }
  if (acc.bag) add('bag', mesh(box(0.24, 0.18, 0.08), M(0x5a2d0c, { roughness: 0.35 }), 0, -0.36, 0.02), u.elbows[1]);
}

// ---------------------------------------------------------------- vehículos
const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 20); wheelGeo.rotateZ(Math.PI / 2);
const tyreGeo = new THREE.TorusGeometry(0.78, 0.24, 14, 36); tyreGeo.rotateY(Math.PI / 2);
const spokeGeo = new THREE.BoxGeometry(0.06, 1.1, 0.12);
const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 16); hubGeo.rotateZ(Math.PI / 2);
const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
const rim = new THREE.MeshPhysicalMaterial({ color: 0xd8dde2, metalness: 1, roughness: 0.18, clearcoat: 0.6 });
const rimDark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, metalness: 0.4, roughness: 0.5 });
const caliper = new THREE.MeshStandardMaterial({ color: 0xc8a020, metalness: 0.3, roughness: 0.4 });
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1018, metalness: 0.2, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0, reflectivity: 1, ior: 1.5, envMapIntensity: 1.6 });
for (const g of [wheelGeo, tyreGeo, spokeGeo, hubGeo]) g.userData.shared = true;
for (const m of [tyre, rim, glass, rimDark, caliper]) m.userData.shared = true;
function wheel(parent, x, y, z, r, w) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  const t = mesh(tyreGeo, tyre, 0, 0, 0, g); t.scale.set(w * 2.2, r, r);
  const inner = mesh(wheelGeo, rimDark, 0, 0, 0, g); inner.scale.set(w * 0.9, r * 0.72, r * 0.72);
  const face = new THREE.Group(); face.position.x = Math.sign(x || 1) * w * 0.38; g.add(face);
  for (let i = 0; i < 5; i++) { const sp = mesh(spokeGeo, rim, 0, 0, 0, face); sp.scale.set(1, r * 0.62, r * 0.9); sp.rotation.x = (i / 5) * Math.PI * 2; }
  mesh(hubGeo, rim, 0, 0, 0, face).scale.set(w * 0.25, r, r);
  const rr = mesh(new THREE.TorusGeometry(r * 0.66, r * 0.05, 6, 28), rim, 0, 0, 0, face); rr.rotation.y = Math.PI / 2;
  const cal = mesh(new THREE.BoxGeometry(w * 0.3, r * 0.35, r * 0.25), caliper, -Math.sign(x || 1) * w * 0.05, r * 0.3, 0.0, parent);
  cal.position.add(g.position);
  return g;
}
function lights(g, z, y, x, w, front) {
  const mat = front ? M(0xffffff, { emissive: 0xfff4d6, emissiveIntensity: 1.5 }) : M(0x550000, { emissive: 0xff0000, emissiveIntensity: 1.2 });
  for (const s of [-1, 1]) mesh(box(w, 0.08, 0.05), mat, x * s, y, z, g);
}

// Perfil lateral (z, y) extruido a lo ancho (x) con bordes redondeados.
function sculpt(parent, mat, width, pts, bevel = 0.14) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) {
    if (p[0] === 'q') sh.quadraticCurveTo(p[1], p[2], p[3], p[4]); else sh.lineTo(p[0], p[1]);
  }
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 5, curveSegments: 18 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return mesh(geo, mat, 0, 0, 0, parent);
}

export function makeVehicle(def) {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color: def.color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 });
  const dark = M(0x111214, { roughness: 0.5 });
  const wheels = [];
  const k = def.kind;
  if (k === 'super' || k === 'hyper') {
    const hy = k === 'hyper';
    // carrocería: perfil lateral curvo extruido a lo ancho con bordes redondeados
    sculpt(g, paint, 1.62, [
      [-2.28, 0.34], ['q', -2.34, 0.62, -2.22, 0.86], [-1.7, hy ? 1.0 : 0.96], ['q', -0.6, 1.0, 0.7, 0.93],
      ['q', 1.5, 0.84, 2.18, 0.62], ['q', 2.34, 0.5, 2.26, 0.3], [1.95, 0.2], [-1.95, 0.2],
    ]);
    // habitáculo de cristal (estilo cabina de caza)
    sculpt(g, glass, 1.28, [[-1.55, 0.92], ['q', -1.0, 1.24, -0.2, 1.27], ['q', 0.45, 1.25, 0.85, 0.92]], 0.07);
    sculpt(g, paint, 1.0, [[-1.2, 1.12], ['q', -0.7, 1.29, -0.2, 1.3], ['q', 0.2, 1.3, 0.35, 1.22], [-1.2, 1.14]], 0.06);
    // tomas de aire, difusor, alerón
    for (const s of [-1, 1]) {
      const intake = mesh(box(0.05, 0.28, 0.9), dark, 1.04 * s, 0.6, -0.35, g); intake.rotation.y = -0.08 * s;
      mesh(box(0.08, 0.06, 2.2), dark, 0.98 * s, 0.24, 0, g);
      const mir = mesh(new THREE.SphereGeometry(0.08, 10, 8), paint, 0.82 * s, 1.0, 0.55, g); mir.scale.set(1.3, 0.8, 0.7);
    }
    mesh(box(1.7, 0.18, 0.25), dark, 0, 0.32, -2.22, g);
    for (let i = 0; i < 6; i++) mesh(box(0.03, 0.16, 0.35), dark, -0.6 + i * 0.24, 0.3, -2.1, g);
    mesh(box(1.8, 0.04, 0.32), dark, 0, hy ? 1.12 : 1.06, -2.0, g);
    for (const s of [-1, 1]) mesh(box(0.05, 0.12, 0.15), dark, 0.6 * s, 1.0, -2.0, g);
    mesh(box(1.4, 0.16, 0.12), dark, 0, 0.36, 2.25, g);
    const hl = M(0xffffff, { emissive: 0xfff4d6, emissiveIntensity: 2 });
    for (const s of [-1, 1]) { const l = mesh(box(0.42, 0.06, 0.18), hl, 0.62 * s, 0.68, 2.08, g); l.rotation.set(-0.35, 0.25 * s, 0); }
    mesh(box(1.5, 0.05, 0.04), M(0x550000, { emissive: 0xff1010, emissiveIntensity: 2 }), 0, 0.82, -2.3, g);
    for (const [x, z] of [[-0.93, 1.38], [0.93, 1.38], [-0.93, -1.42], [0.93, -1.42]]) wheels.push(wheel(g, x, 0.36, z, 0.36, 0.3));
  } else if (k === 'suv') {
    const six = def.id === 'g66';
    const L = six ? 2.9 : 2.6;
    sculpt(g, paint, 1.8, [[-L, 0.45], [-L, 1.3], ['q', -L + 0.05, 1.45, -L + 0.3, 1.45], [1.5, 1.4], ['q', 2.3, 1.3, L, 1.15], [L, 0.45], ['q', L - 0.1, 0.38, L - 0.4, 0.36], [-L + 0.4, 0.36]], 0.12);
    sculpt(g, glass, 1.72, [[-L + 0.3, 1.4], [-L + 0.4, 2.0], [0.6, 2.02], [1.4, 1.42]], 0.08);
    sculpt(g, paint, 1.76, [[-L + 0.35, 1.98], [-L + 0.38, 2.1], [0.7, 2.1], [0.75, 1.98]], 0.06);
    mesh(box(1.1, 0.55, 0.06), M(0xe0e0e0, { metalness: 1, roughness: 0.15 }), 0, 1.0, L + 0.08, g);
    for (let i = 0; i < 8; i++) mesh(box(0.04, 0.5, 0.05), M(0x777777, { metalness: 1, roughness: 0.2 }), -0.49 + i * 0.14, 1.0, L + 0.11, g);
    for (const s of [-1, 1]) mesh(box(0.08, 0.06, L * 1.4), M(0xbbbbbb, { metalness: 1, roughness: 0.2 }), 1.02 * s, 0.55, 0, g);
    lights(g, L + 0.08, 1.15, 0.78, 0.32, true); lights(g, -L - 0.08, 1.2, 0.85, 0.25, false);
    const zs = six ? [1.9, -0.9, -2.1] : [1.65, -1.65];
    for (const z of zs) for (const x of [-1, 1]) wheels.push(wheel(g, x * 0.98, 0.46, z, 0.46, 0.36));
  } else if (k === 'moto') {
    mesh(box(0.35, 0.45, 1.3), paint, 0, 0.75, 0.05, g);
    const fair = mesh(box(0.4, 0.4, 0.5), paint, 0, 0.95, 0.65, g); fair.rotation.x = -0.5;
    mesh(box(0.3, 0.12, 0.6), dark, 0, 1.0, -0.45, g);
    mesh(box(0.6, 0.04, 0.04), M(0x999999, { metalness: 1 }), 0, 1.1, 0.55, g);
    mesh(box(0.14, 0.14, 0.05), M(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.5 }), 0, 0.95, 0.92, g);
    wheels.push(wheel(g, 0, 0.33, 0.8, 0.33, 0.14)); wheels.push(wheel(g, 0, 0.33, -0.75, 0.33, 0.18));
  } else if (k === 'f1') {
    mesh(box(0.85, 0.38, 3.2), paint, 0, 0.42, -0.4, g);
    const nose = mesh(box(0.35, 0.22, 1.9), paint, 0, 0.32, 2.0, g); nose.rotation.x = 0.05;
    mesh(box(1.9, 0.05, 0.45), paint, 0, 0.12, 2.85, g); // alerón delantero
    for (const s of [-1, 1]) mesh(box(0.05, 0.2, 0.5), dark, 0.95 * s, 0.2, 2.85, g);
    for (const s of [-1, 1]) mesh(box(0.55, 0.32, 1.6), paint, 0.6 * s, 0.38, -0.6, g); // pontones
    mesh(box(0.5, 0.5, 1.2), paint, 0, 0.75, -1.2, g); // toma de aire
    mesh(box(1.1, 0.06, 0.45), paint, 0, 1.0, -2.45, g); // alerón trasero
    mesh(box(1.1, 0.06, 0.3), dark, 0, 0.85, -2.45, g);
    for (const s of [-1, 1]) mesh(box(0.05, 0.55, 0.55), dark, 0.55 * s, 0.75, -2.45, g);
    const halo = mesh(new THREE.TorusGeometry(0.33, 0.035, 6, 16, Math.PI), dark, 0, 0.66, 0.35, g); halo.rotation.x = -Math.PI / 2 + 0.2;
    mesh(new THREE.SphereGeometry(0.17, 12, 10), M(0xffffff, { roughness: 0.2 }), 0, 0.78, 0.15, g); // casco
    mesh(box(0.26, 0.07, 0.05), glass, 0, 0.8, 0.31, g);
    for (const [x, z, r] of [[-0.9, 1.75, 0.33], [0.9, 1.75, 0.33], [-0.92, -1.6, 0.37], [0.92, -1.6, 0.37]]) wheels.push(wheel(g, x, r, z, r, 0.42));
    lights(g, -2.62, 0.55, 0.0, 0.12, false);
  }
  g.userData = { wheels, def, speed: 0, yaw: 0, steer: 0 };
  return g;
}

// Coches de tráfico (más simples).
export function makeTrafficCar(color) {
  const g = new THREE.Group();
  const p = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.08 });
  mesh(box(1.85, 0.7, 4.4), p, 0, 0.7, 0, g);
  mesh(box(1.65, 0.6, 2.3), glass, 0, 1.3, -0.2, g);
  mesh(box(1.68, 0.06, 2.1), p, 0, 1.62, -0.25, g);
  lights(g, 2.21, 0.8, 0.65, 0.3, true); lights(g, -2.21, 0.85, 0.65, 0.3, false);
  const wheels = [];
  for (const [x, z] of [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]]) {
    const w = new THREE.Group(); w.position.set(x, 0.34, z); g.add(w);
    const t = mesh(wheelGeo, tyre, 0, 0, 0, w); t.scale.set(0.25, 0.34, 0.34); t.castShadow = false;
    mesh(wheelGeo, rim, 0, 0, 0, w).scale.set(0.27, 0.2, 0.2);
    wheels.push(w);
  }
  g.userData.wheels = wheels;
  return g;
}

// ---------------------------------------------------------------- monumentos (escala real, metros)
const stone = (c = 0xd8cdb5) => M(c, { roughness: 0.9 });

function burj() {
  // Burj Khalifa: 828 m. Planta en "Y" que se va escalonando, con aguja.
  const g = new THREE.Group();
  const mat = M(0xb8c6d4, { metalness: 0.85, roughness: 0.18 });
  const ribs = M(0xe6ebef, { metalness: 0.6, roughness: 0.3, emissive: 0x9cc8ff, emissiveIntensity: 0 });
  const tiers = 14, top = 585;
  let y = 0;
  for (let i = 0; i < tiers; i++) {
    const h = top / tiers;
    const t = i / tiers;
    for (let w = 0; w < 3; w++) {
      // cada ala de la "Y" se acorta en altura, en espiral
      const len = 32 * (1 - t) * (w === i % 3 ? 0.82 : 1) + 6;
      const wing = new THREE.Group(); wing.rotation.y = (w * Math.PI * 2) / 3; g.add(wing);
      mesh(box(16 * (1 - t * 0.55), h, len), mat, 0, y + h / 2, len / 2, wing);
      mesh(box(16.5 * (1 - t * 0.55), 1.2, len + 0.4), ribs, 0, y + h, len / 2, wing);
    }
    mesh(new THREE.CylinderGeometry(11 * (1 - t * 0.5), 11 * (1 - t * 0.5), h, 6), mat, 0, y + h / 2, 0, g);
    y += h;
  }
  mesh(new THREE.CylinderGeometry(4, 6, 100, 8), mat, 0, y + 50, 0, g);
  mesh(new THREE.CylinderGeometry(0.6, 3.5, 143, 8), ribs, 0, y + 100 + 71.5, 0, g);
  const beacon = mesh(new THREE.SphereGeometry(1.5, 8, 6), M(0xff2222, { emissive: 0xff0000, emissiveIntensity: 3 }), 0, 828, 0, g);
  beacon.castShadow = false;
  // podio y fuente
  mesh(new THREE.CylinderGeometry(60, 61, 0.12, 48), stone(0xc9c2b3), 0, 0.06, 0, g);
  return { group: g, footprint: 34, height: 828, nightMat: ribs };
}

function eiffel() {
  const g = new THREE.Group();
  const iron = M(0x6b5a46, { metalness: 0.6, roughness: 0.6 });
  const leg = (x0, z0, x1, z1, y0, y1, w) => {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const m = mesh(box(w, len, w), iron, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, g);
    m.lookAt(x1, y1, z1); m.rotateX(Math.PI / 2);
  };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    leg(62 * sx, 62 * sz, 22 * sx, 22 * sz, 0, 115, 9);
    leg(22 * sx, 22 * sz, 7 * sx, 7 * sz, 115, 276, 5);
  }
  mesh(box(70, 6, 70), iron, 0, 57, 0, g);
  mesh(box(40, 5, 40), iron, 0, 115, 0, g);
  mesh(box(16, 4, 16), iron, 0, 276, 0, g);
  mesh(new THREE.CylinderGeometry(2, 8, 30, 4), iron, 0, 291, 0, g);
  mesh(new THREE.CylinderGeometry(0.4, 1.5, 24, 6), iron, 0, 318, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const arc = mesh(new THREE.TorusGeometry(30, 2, 6, 20, Math.PI), iron, 0, 27, 62 * sz, g);
    arc.visible = sx > 0; // un arco por lado
  }
  const arc2 = mesh(new THREE.TorusGeometry(30, 2, 6, 20, Math.PI), iron, 62, 27, 0, g); arc2.rotation.y = Math.PI / 2;
  const arc3 = mesh(new THREE.TorusGeometry(30, 2, 6, 20, Math.PI), iron, -62, 27, 0, g); arc3.rotation.y = Math.PI / 2;
  return { group: g, footprint: 0, height: 330, legs: [[62, 62], [-62, 62], [62, -62], [-62, -62]] };
}

function pyramids() {
  const g = new THREE.Group();
  const sand = stone(0xd9be86);
  const p = (s, h, x, z) => { const m = mesh(new THREE.ConeGeometry(s * 0.7071, h, 4), sand, x, h / 2, z, g); m.rotation.y = Math.PI / 4; };
  p(230, 139, 0, 0); p(215, 136, -260, 240); p(105, 65, 170, 330);
  return { group: g, footprint: 115, height: 139 };
}

function colosseum() {
  const g = new THREE.Group();
  const s = stone(0xcfb48a);
  for (let lvl = 0; lvl < 4; lvl++) {
    const n = 80;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (lvl === 3 && i > n * 0.6) continue; // parte derruida
      const m = mesh(box(3.2, 11.5, 6), s, Math.cos(a) * 94, lvl * 12 + 5.75, Math.sin(a) * 78, g);
      m.rotation.y = -a;
    }
    const ring = mesh(new THREE.TorusGeometry(86, 1.2, 4, 80), s, 0, lvl * 12 + 11.5, 0, g);
    ring.rotation.x = Math.PI / 2; ring.scale.set(1.09, 0.9, 1);
  }
  mesh(new THREE.CylinderGeometry(45, 45, 0.5, 40), stone(0xbfa070), 0, 0.3, 0, g).scale.set(1.2, 1, 1);
  return { group: g, footprint: 0, height: 48, ring: 90 };
}

function bigben() {
  const g = new THREE.Group();
  const s = stone(0xc6a96d);
  mesh(box(12, 60, 12), s, 0, 30, 0, g);
  mesh(box(13, 16, 13), s, 0, 68, 0, g);
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const c = mesh(new THREE.CircleGeometry(5, 32), M(0xf6f1dc, { emissive: 0x554422, emissiveIntensity: 0.3 }), Math.sin(r) * 6.6, 68, Math.cos(r) * 6.6, g);
    c.rotation.y = r;
  }
  mesh(box(10, 10, 10), s, 0, 81, 0, g);
  const roof = mesh(new THREE.ConeGeometry(7.5, 16, 4), M(0x2d3b33, { metalness: 0.3 }), 0, 94, 0, g); roof.rotation.y = Math.PI / 4;
  mesh(box(120, 30, 30), s, 75, 15, 0, g);
  return { group: g, footprint: 8, height: 96, extra: [[75, 0, 60, 15]] };
}

function lattice(color, height, base) {
  const g = new THREE.Group();
  const m = M(color, { roughness: 0.5 });
  const white = M(0xffffff, { roughness: 0.5 });
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const r0 = base * (1 - t0 * 0.85), r1 = base * (1 - t1 * 0.85);
    mesh(new THREE.CylinderGeometry(r1, r0, height / segs, 4, 1), i % 2 ? white : m, 0, (t0 + t1) / 2 * height, 0, g).rotation.y = Math.PI / 4;
  }
  return g;
}
function tokyotower() {
  const g = lattice(0xff4f12, 333, 40);
  return { group: g, footprint: 28, height: 333 };
}
function pearl() {
  const g = new THREE.Group();
  const m = M(0xd0d4da, { metalness: 0.5, roughness: 0.3 }), pink = M(0xd0407a, { metalness: 0.4, roughness: 0.2 });
  for (let i = 0; i < 3; i++) mesh(new THREE.CylinderGeometry(4.5, 5, 260, 10), m, Math.sin(i * 2.1) * 12, 130, Math.cos(i * 2.1) * 12, g);
  mesh(new THREE.SphereGeometry(25, 24, 16), pink, 0, 95, 0, g);
  mesh(new THREE.SphereGeometry(15, 24, 16), pink, 0, 265, 0, g);
  mesh(new THREE.SphereGeometry(6, 16, 12), pink, 0, 340, 0, g);
  mesh(new THREE.CylinderGeometry(0.8, 3, 120, 8), m, 0, 330, 0, g);
  return { group: g, footprint: 22, height: 468 };
}
function twins() {
  const g = new THREE.Group();
  const m = M(0xc7d0d8, { metalness: 0.9, roughness: 0.15 });
  for (const s of [-1, 1]) {
    let y = 0;
    for (let i = 0; i < 8; i++) { const h = [170, 60, 50, 40, 30, 25, 15, 10][i]; mesh(new THREE.CylinderGeometry(23 - i * 2.4, 23 - i * 2.2, h, 16), m, 29 * s, y + h / 2, 0, g); y += h; }
    mesh(new THREE.CylinderGeometry(0.5, 2, 50, 8), m, 29 * s, y + 25, 0, g);
  }
  mesh(box(58, 5, 6), m, 0, 175, 0, g);
  return { group: g, footprint: 0, height: 452, extra: [[29, 0, 23, 23], [-29, 0, 23, 23]] };
}
function clock() {
  const g = new THREE.Group();
  const s = stone(0xe0d7c3);
  mesh(box(90, 120, 90), s, 0, 60, 0, g);
  mesh(box(46, 330, 46), s, 0, 165, 0, g);
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const c = mesh(new THREE.CircleGeometry(20, 32), M(0xffffff, { emissive: 0x44ff88, emissiveIntensity: 0.5 }), Math.sin(r) * 23.2, 400, Math.cos(r) * 23.2, g);
    c.rotation.y = r;
  }
  mesh(box(48, 60, 48), s, 0, 400, 0, g);
  mesh(new THREE.CylinderGeometry(3, 18, 140, 8), M(0xd4af37, { metalness: 1, roughness: 0.3 }), 0, 500, 0, g);
  return { group: g, footprint: 45, height: 601 };
}
function cristo() {
  const g = new THREE.Group();
  const hill = mesh(new THREE.ConeGeometry(220, 300, 24), M(0x3f6e2f, { roughness: 1 }), 0, 150, 0, g);
  hill.castShadow = false;
  const s = stone(0xe8e6df);
  mesh(box(8, 8, 8), s, 0, 304, 0, g);
  mesh(new THREE.CylinderGeometry(3, 4.5, 24, 10), s, 0, 320, 0, g);
  mesh(box(28, 3, 3), s, 0, 329, 0, g);
  mesh(new THREE.SphereGeometry(2, 12, 10), s, 0, 334, 0, g);
  return { group: g, footprint: 120, height: 336 };
}
function opera() {
  const g = new THREE.Group();
  const w = M(0xf4f2ea, { roughness: 0.35 });
  mesh(box(120, 8, 70), stone(0xc7a27c), 0, 4, 0, g);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const sh = mesh(new THREE.SphereGeometry(28 - i * 4, 16, 12, 0, Math.PI, 0, Math.PI / 2), w, s * 16, 8, -30 + i * 20, g);
    sh.rotation.set(-0.35, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
    sh.scale.set(0.6, 1.6, 1);
  }
  return { group: g, footprint: 50, height: 60 };
}
function tajmahal() {
  const g = new THREE.Group();
  const w = M(0xf6f3ec, { roughness: 0.4 });
  mesh(box(95, 7, 95), w, 0, 3.5, 0, g);
  mesh(box(56, 35, 56), w, 0, 24, 0, g);
  mesh(new THREE.CylinderGeometry(14, 14, 10, 24), w, 0, 46, 0, g);
  mesh(new THREE.SphereGeometry(18, 24, 18), w, 0, 58, 0, g).scale.set(1, 1.3, 1);
  mesh(new THREE.ConeGeometry(1.2, 12, 8), M(0xd4af37, { metalness: 1 }), 0, 87, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    mesh(new THREE.CylinderGeometry(2.5, 3, 42, 12), w, 44 * sx, 28, 44 * sz, g);
    mesh(new THREE.SphereGeometry(3.4, 12, 10), w, 44 * sx, 50, 44 * sz, g);
    mesh(new THREE.SphereGeometry(6, 14, 10), w, 20 * sx, 46, 20 * sz, g);
  }
  return { group: g, footprint: 48, height: 73 };
}
function liberty() {
  const g = new THREE.Group();
  const cu = M(0x6fae95, { roughness: 0.6, metalness: 0.2 });
  const s = stone(0xb9ad94);
  mesh(new THREE.CylinderGeometry(38, 42, 20, 11), s, 0, 10, 0, g);
  mesh(box(20, 27, 20), s, 0, 33, 0, g);
  mesh(new THREE.CylinderGeometry(5, 7, 34, 12), cu, 0, 63, 0, g);
  mesh(new THREE.CylinderGeometry(8, 3, 6, 12), cu, 0, 53, 0, g);
  mesh(new THREE.SphereGeometry(3.4, 12, 10), cu, 0, 83, 0, g);
  for (let i = 0; i < 7; i++) { const a = -1.2 + i * 0.4; mesh(new THREE.ConeGeometry(0.6, 3, 5), cu, Math.sin(a) * 3.5, 86 + Math.cos(a) * 1.5, Math.cos(a) * 1.5, g); }
  mesh(new THREE.CylinderGeometry(0.9, 0.9, 13, 8), cu, 5.5, 85, 0, g);
  mesh(new THREE.ConeGeometry(1.6, 3, 10), M(0xffd27a, { emissive: 0xffa500, emissiveIntensity: 2 }), 5.5, 93, 0, g);
  return { group: g, footprint: 40, height: 93 };
}

export const LANDMARKS = { burj, eiffel, pyramids, colosseum, bigben, tokyotower, cristo, opera, tajmahal, liberty, pearl, twins, clock };

// ---------------------------------------------------------------- edificios especiales
export function makeLabel(text, bg = '#111', fg = '#fff', w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = `bold ${Math.floor(h * 0.5)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 4, w - 20);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeShop(name, color, w = 30, d = 26, h = 14) {
  const g = new THREE.Group();
  mesh(box(w, h, d), M(color, { roughness: 0.5 }), 0, h / 2, 0, g);
  mesh(box(w - 4, h * 0.55, 0.3), M(0x0e1a24, { metalness: 0.9, roughness: 0.05 }), 0, h * 0.35, d / 2 + 0.1, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, 3.2), new THREE.MeshBasicMaterial({ map: makeLabel(name, '#0b0b0b', '#f5d76e') }));
  sign.position.set(0, h - 2.5, d / 2 + 0.2); g.add(sign);
  mesh(box(w + 1, 0.6, d + 1), M(0xffffff), 0, h, 0, g);
  return g;
}

export function makeHouse(kind, rnd) {
  const g = new THREE.Group();
  const wall = M([0xf4f1ea, 0xe9dfcf, 0xdfe6ea][Math.floor(rnd() * 3)], { roughness: 0.7 });
  const glassM = M(0x1b2a38, { metalness: 0.9, roughness: 0.05 });
  const big = kind === 3 ? 1.5 : kind === 2 ? 1.25 : 1;
  mesh(box(24 * big, 0.4, 22 * big), M(0xbcb6a8), 0, 0.2, 0, g);
  mesh(box(18 * big, 4, 12 * big), wall, -2, 2.2, -3, g);
  mesh(box(18 * big - 1, 2.6, 0.2), glassM, -2, 2.2, -3 + 6 * big + 0.05, g);
  mesh(box(12 * big, 3.6, 10 * big), wall, 1, 6, -4, g);
  mesh(box(12 * big - 1, 2.4, 0.2), glassM, 1, 6, -4 + 5 * big + 0.05, g);
  mesh(box(13 * big, 0.4, 11 * big), M(0x2a2a2a), 1, 8, -4, g);
  const pool = new THREE.Mesh(box(8 * big, 0.3, 4.5), M(0x27b5e6, { roughness: 0.05, emissive: 0x0a4d66, emissiveIntensity: 0.4 }));
  pool.position.set(-1, 0.3, 7 * big); g.add(pool);
  if (kind === 3) {
    const pad = mesh(new THREE.CylinderGeometry(5, 5, 0.3, 24), M(0x444444), 13, 0.4, 8, g);
    const h = new THREE.Mesh(new THREE.CircleGeometry(3, 24), new THREE.MeshBasicMaterial({ map: makeLabel('H', '#444', '#fff', 128, 128) }));
    h.rotation.x = -Math.PI / 2; h.position.set(13, 0.6, 8); g.add(h);
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.5, 0.6, 9, 12), M(0xffffff), 8 * s, 4.5, 6, g);
    pad.receiveShadow = true;
  }
  for (let i = 0; i < 4; i++) palm(g, -11 * big + i * 7 * big, 10 * big);
  return g;
}

export function palm(parent, x, z, h = 7) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const trunk = mesh(new THREE.CylinderGeometry(0.18, 0.3, h, 6), M(0x8a6a44, { roughness: 1 }), 0, h / 2, 0, g);
  trunk.rotation.z = 0.06;
  const leaf = M(0x2f7a2c, { roughness: 0.8, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const l = mesh(box(0.5, 0.05, 3.2), leaf, 0, h, 0, g);
    l.rotation.set(0.5, (i / 7) * Math.PI * 2, 0); l.translateZ(1.4);
  }
  return g;
}
export function tree(parent, x, z, s = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  mesh(new THREE.CylinderGeometry(0.2 * s, 0.3 * s, 3 * s, 6), M(0x6b4a2e), 0, 1.5 * s, 0, g);
  mesh(new THREE.IcosahedronGeometry(2 * s, 1), M(0x3f7d35, { roughness: 0.9, flatShading: true }), 0, 4 * s, 0, g);
  return g;
}

// Penthouse del Burj Khalifa (interior). Origen = centro del piso.
export function makePenthouse() {
  const g = new THREE.Group();
  const floor = mesh(box(36, 0.4, 36), M(0xe8e4dc, { roughness: 0.15, metalness: 0.1 }), 0, -0.2, 0, g);
  floor.receiveShadow = true;
  mesh(box(36, 0.4, 36), M(0xf5f5f5), 0, 4.6, 0, g);
  const glassWall = new THREE.MeshStandardMaterial({ color: 0x9fc6e6, transparent: true, opacity: 0.18, metalness: 0.9, roughness: 0.02, side: THREE.DoubleSide, depthWrite: false });
  for (const [x, z, r] of [[0, 18, 0], [0, -18, 0], [18, 0, Math.PI / 2], [-18, 0, Math.PI / 2]]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(36, 4.4), glassWall); w.position.set(x, 2.2, z); w.rotation.y = r; g.add(w);
    const f = mesh(box(36, 0.15, 0.15), M(0x222222, { metalness: 1 }), x, 0.1, z, g); f.rotation.y = r;
  }
  // salón
  const leather = M(0xf2ede4, { roughness: 0.7 });
  mesh(box(7, 0.6, 2), leather, -6, 0.3, 8, g); mesh(box(7, 1, 0.5), leather, -6, 0.8, 9, g);
  mesh(box(2, 0.6, 5), leather, -10, 0.3, 6, g);
  mesh(box(3, 0.4, 1.6), M(0x111111, { metalness: 0.8, roughness: 0.1 }), -6, 0.4, 5.5, g);
  mesh(box(5, 2.8, 0.1), M(0x050505, { emissive: 0x2244aa, emissiveIntensity: 0.6 }), -6, 2, 1.5, g); // TV
  // cama
  mesh(box(4, 0.7, 4.6), M(0xffffff), 10, 0.35, -10, g); mesh(box(4.2, 1.4, 0.3), M(0x8a6a4a), 10, 0.9, -12.4, g);
  // piano de cola
  mesh(box(1.6, 1, 2.2), M(0x050505, { metalness: 0.5, roughness: 0.1 }), 10, 0.8, 8, g);
  // cocina-isla de mármol
  mesh(box(5, 1, 1.6), M(0xf7f7f7, { roughness: 0.1 }), -9, 0.5, -8, g);
  // jacuzzi
  mesh(new THREE.CylinderGeometry(2, 2, 0.8, 24), M(0xffffff), 12, 0.4, 0, g);
  mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.82, 24), M(0x37c3f0, { emissive: 0x0b6a8a, emissiveIntensity: 0.5 }), 12, 0.42, 0, g);
  // lámpara de oro
  mesh(new THREE.TorusGeometry(1.2, 0.08, 8, 30), M(0xd4af37, { metalness: 1, roughness: 0.2, emissive: 0x664411, emissiveIntensity: 0.6 }), -6, 3.8, 6, g).rotation.x = Math.PI / 2;
  // ascensor
  mesh(box(3, 4.4, 0.3), M(0xd4af37, { metalness: 1, roughness: 0.2 }), 0, 2.2, -17.6, g);
  const lamp = new THREE.PointLight(0xffe2b0, 40, 30, 1.6); lamp.position.set(0, 4, 0); g.add(lamp);
  return g;
}

// Estadio de conciertos.
export function makeStadium() {
  const g = new THREE.Group();
  const conc = M(0x9a9a9a, { roughness: 0.9 });
  for (let i = 0; i < 5; i++) {
    const r = 70 + i * 6;
    const ring = mesh(new THREE.CylinderGeometry(r, r, 3 + i * 3, 48, 1, true, 0.6, Math.PI * 2 - 1.2), conc, 0, (3 + i * 3) / 2, 0, g);
    ring.material.side = THREE.DoubleSide;
    ring.rotation.y = Math.PI;
  }
  mesh(new THREE.CylinderGeometry(68, 68, 0.2, 48), M(0x2c2f33), 0, 0.1, 0, g);
  const stage = new THREE.Group(); stage.position.set(0, 0, -45); g.add(stage);
  mesh(box(30, 2, 14), M(0x111111), 0, 1, 0, stage);
  mesh(box(30, 14, 0.5), M(0x050505, { emissive: 0x220044, emissiveIntensity: 1 }), 0, 9, -6.5, stage);
  for (const s of [-1, 1]) { mesh(box(1, 18, 1), M(0x333333, { metalness: 1 }), 15 * s, 9, 6, stage); mesh(box(4, 6, 3), M(0x111111), 13 * s, 5, 3, stage); }
  mesh(box(32, 1, 1), M(0x333333, { metalness: 1 }), 0, 18, 6, stage);
  const screen = stage.children[1];
  return { group: g, stage, screen };
}

export function makeJet() {
  const g = new THREE.Group();
  const w = M(0xf8f8f8, { metalness: 0.4, roughness: 0.3 });
  const body = mesh(new THREE.CylinderGeometry(1.4, 1.2, 26, 16), w, 0, 3, 0, g); body.rotation.x = Math.PI / 2;
  const nose = mesh(new THREE.SphereGeometry(1.4, 16, 12), w, 0, 3, 13, g); nose.scale.z = 2;
  mesh(box(22, 0.3, 4), w, 0, 2.5, -1, g);
  mesh(box(0.3, 5, 3), w, 0, 6, -11.5, g);
  mesh(box(8, 0.25, 2), w, 0, 8.4, -12, g);
  mesh(box(0.1, 0.4, 16), M(0xd4af37, { metalness: 1 }), 1.41, 3.2, 0, g);
  return g;
}
