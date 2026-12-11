import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildVehicleVisual } from '../vehicles/VehicleMesh';
import { defById } from '../vehicles/VehicleDefs';

/** Cars you can pick in the title-screen garage. 'showcase' is the AI-generated hero model (display only). */
export const GARAGE_CARS = ['showcase', 'halcyon_zero', 'orsa_v12', 'volt_ev', 'vexa_gt', 'kestrel_rs', 'marlin_s', 'bruiser_70', 'stallion_ss'];
export const GARAGE_COLORS = [0xff5a1f, 0x3a86ff, 0xffd23f, 0x2ec4b6, 0xe71d36, 0xb5179e, 0xf5f5f5, 0x111111];
export const SHOWCASE_URL = 'models/showcase.glb';

/**
 * Floating neon turntable over the river, with the Downtown skyline behind it.
 * The title camera looks at the car from the front-left so the menu sits on the left half.
 */
export class Showroom {
  static readonly X = 330; static readonly Z = 452; static readonly Y = 6;
  group = new THREE.Group();
  private turntable = new THREE.Group();
  private carHolder = new THREE.Group();
  private ring!: THREE.Mesh; private ring2!: THREE.Mesh; private beams: THREE.Mesh[] = [];
  private t = 0;
  private showcase: THREE.Object3D | null = null;
  private showcaseTried = false;
  private current = '';
  showcaseReady = false;

  constructor(scene: THREE.Scene) {
    const g = this.group; g.position.set(Showroom.X, Showroom.Y, Showroom.Z);
    // base pillar + platform
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0f18, roughness: 0.35, metalness: 0.8 });
    const floor = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.22, metalness: 0.9 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.4, 1.2, 64), dark); base.position.y = -0.6; base.receiveShadow = true; g.add(base);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.2, 8, 24), dark); pillar.position.y = -5.2; g.add(pillar);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 0.12, 64), floor); disc.position.y = 0.06; disc.receiveShadow = true;
    this.turntable.add(disc);
    // hex grid lines on the disc
    const lines = new THREE.MeshBasicMaterial({ color: 0x3ad7ff, transparent: true, opacity: 0.25, fog: false });
    for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(8, 0.01, 0.03), lines); b.rotation.y = (i / 6) * Math.PI; b.position.y = 0.125; this.turntable.add(b); }
    g.add(this.turntable);
    // neon rings
    const neonA = new THREE.MeshBasicMaterial({ color: 0x29b6ff, fog: false, toneMapped: false });
    const neonB = new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(4.25, 0.06, 8, 96), neonA); this.ring.rotation.x = Math.PI / 2; this.ring.position.y = 0.1; g.add(this.ring);
    this.ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.04, 8, 96), neonB); this.ring2.rotation.x = Math.PI / 2; this.ring2.position.y = -0.05; g.add(this.ring2);
    // light beams rising from the rim
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x29b6ff, transparent: true, opacity: 0.12, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2; const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.35, 6, 8, 1, true), beamMat);
      b.position.set(Math.cos(a) * 4.7, 3, Math.sin(a) * 4.7); g.add(b); this.beams.push(b);
    }
    // studio lights
    const key = new THREE.SpotLight(0xffffff, 120, 30, 0.6, 0.5, 1.4); key.position.set(-5, 7, 6); key.target.position.set(0, 0.5, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    const rimA = new THREE.PointLight(0x29b6ff, 30, 14, 1.6); rimA.position.set(4, 2.2, -3);
    const rimB = new THREE.PointLight(0xff7a1a, 26, 14, 1.6); rimB.position.set(-4, 1.6, -3);
    const fill = new THREE.HemisphereLight(0x9fc4ff, 0x1a1020, 0.7);
    g.add(key, key.target, rimA, rimB, fill);
    this.turntable.add(this.carHolder);
    scene.add(g);
    this.group.visible = false;
  }

  /** Try to load the AI-generated hero car; resolves true when it is available. */
  loadShowcase(): Promise<boolean> {
    if (this.showcaseTried) return Promise.resolve(this.showcaseReady);
    this.showcaseTried = true;
    return new Promise((res) => {
      new GLTFLoader().load(SHOWCASE_URL, (gltf) => {
        const m = gltf.scene;
        // normalise: ~4.6 m long, sitting on the disc, centred
        const box = new THREE.Box3().setFromObject(m); const size = box.getSize(new THREE.Vector3());
        const long = Math.max(size.x, size.z); const s = 4.6 / Math.max(0.001, long);
        m.scale.setScalar(s);
        if (size.x > size.z) m.rotation.y = -Math.PI / 2; // make the car point along +z
        const b2 = new THREE.Box3().setFromObject(m); const c = b2.getCenter(new THREE.Vector3());
        m.position.x -= c.x; m.position.z -= c.z; m.position.y += 0.12 - b2.min.y;
        m.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
        const wrap = new THREE.Group(); wrap.add(m);
        this.showcase = wrap; this.showcaseReady = true; res(true);
      }, undefined, () => res(false));
    });
  }

  setCar(id: string, color: number) {
    const key = id === 'showcase' ? 'showcase' : `${id}:${color}`;
    if (key === this.current) return; this.current = key;
    this.carHolder.clear();
    if (id === 'showcase') { if (this.showcase) this.carHolder.add(this.showcase); return; }
    const v = buildVehicleVisual(defById(id), color, true);
    v.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
    if (v.far) v.far.visible = false;
    if (v.headLights) (v.headLights.material as THREE.Material) = new THREE.MeshBasicMaterial({ color: 0xfff4d8, toneMapped: false });
    if (v.tailLights) (v.tailLights.material as THREE.Material) = new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false });
    v.root.position.y = 0.12;
    this.carHolder.add(v.root);
  }

  /** Camera pose for the title screen; `focus` slides the car more to the right when a side panel is open. */
  update(dt: number, cam: THREE.PerspectiveCamera, aspect: number, spin = true) {
    this.t += dt;
    if (spin) this.turntable.rotation.y += dt * 0.32;
    const pulse = 0.75 + Math.sin(this.t * 2.2) * 0.25;
    (this.ring.material as THREE.MeshBasicMaterial).color.setRGB(0.16 * pulse, 0.71 * pulse, 1 * pulse);
    for (let i = 0; i < this.beams.length; i++) this.beams[i].scale.y = 0.8 + Math.sin(this.t * 1.5 + i) * 0.2;
    const p = this.group.position;
    const sway = Math.sin(this.t * 0.15) * 0.6;
    // on narrow screens pull the camera back so the car still fits on the right half
    const back = aspect < 1.5 ? 11.5 : 9.6;
    cam.position.set(p.x - 1.2 + sway, p.y + 2.3, p.z + back);
    cam.lookAt(p.x - (aspect < 1.5 ? 2.6 : 3.4), p.y + 1.0, p.z);
  }
}
