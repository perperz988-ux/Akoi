import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildVehicleVisual } from '../vehicles/VehicleMesh';
import { defById } from '../vehicles/VehicleDefs';

/** Cars offered in the menu garage (the car shown on the turntable). */
export const GARAGE_CARS = ['vexa_gt', 'halcyon_zero', 'orsa_v12', 'volt_ev', 'kestrel_rs', 'marlin_s', 'bruiser_70', 'stallion_ss', 'dune_runner', 'ridgeback'];
export const GARAGE_PAINTS = [0xff6a13, 0x1f8bff, 0xe71d36, 0xffd23f, 0x2ec4b6, 0x8a3cff, 0xf5f5f5, 0x15171c, 0x3ddc84, 0xff4fa3];
/** A model generated with Meshy AI, used when the file is shipped with the app. */
export const MESHY_CAR_ID = 'meshy_custom';
const MESHY_CAR_URL = 'models/garage_car.glb';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/**
 * The main-menu showroom: the player's car on a turntable in a neon arena.
 * Rendered instead of the city while the title screen is open.
 */
export class MenuGarage {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 400);
  active = false;
  private table = new THREE.Group();
  private car: THREE.Object3D | null = null;
  private carKey = '';
  private t = 0;
  private spin = 0; private spinVel = 0.25; private dragging = false; private lastX = 0;
  private ring!: THREE.Mesh; private dust!: THREE.Points;
  private strips: THREE.MeshBasicMaterial[] = [];
  private meshyCar: THREE.Object3D | null = null;
  meshyAvailable = false;
  onMeshyReady: (() => void) | null = null;

  constructor(private renderer: THREE.WebGLRenderer, canvas: HTMLCanvasElement) {
    const s = this.scene;
    s.background = new THREE.Color(0x040814);
    s.fog = new THREE.Fog(0x040814, 22, 70);
    const pm = new THREE.PMREMGenerator(renderer);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    s.environmentIntensity = 0.55;

    // lights
    s.add(new THREE.HemisphereLight(0x8fb8ff, 0x0a0f1e, 0.5));
    const key = new THREE.SpotLight(0xffffff, 220, 40, 0.55, 0.6, 1.6); key.position.set(4, 10, 6); key.target.position.set(0, 0, 0); s.add(key, key.target);
    const rimB = new THREE.PointLight(0x1f8bff, 60, 18, 1.6); rimB.position.set(-6, 2.2, -3); s.add(rimB);
    const rimO = new THREE.PointLight(0xff6a13, 55, 18, 1.6); rimO.position.set(6, 2.2, -3); s.add(rimO);
    const fill = new THREE.PointLight(0xbfd6ff, 18, 20, 1.5); fill.position.set(0, 3, 8); s.add(fill);

    // arena floor: dark with a hex grid that glows toward the turntable
    const floorTex = canvasTex(1024, 1024, (g) => {
      const grd = g.createRadialGradient(512, 512, 40, 512, 512, 512);
      grd.addColorStop(0, '#16233f'); grd.addColorStop(0.45, '#0a1226'); grd.addColorStop(1, '#040814');
      g.fillStyle = grd; g.fillRect(0, 0, 1024, 1024);
      const r = 26, hh = r * Math.sqrt(3);
      for (let row = -1; row < 1024 / hh + 2; row++) for (let col = -1; col < 1024 / (r * 1.5) + 2; col++) {
        const cx = col * r * 1.5, cy = row * hh + (col % 2 ? hh / 2 : 0);
        const d = Math.hypot(cx - 512, cy - 512) / 512; const a = Math.max(0, 0.32 - d * 0.32);
        if (a <= 0.01) continue;
        g.strokeStyle = `rgba(90,160,255,${a})`; g.lineWidth = 2; g.beginPath();
        for (let k = 0; k <= 6; k++) { const an = Math.PI / 3 * k; const x = cx + Math.cos(an) * r * 0.92, y = cy + Math.sin(an) * r * 0.92; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      }
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.4 }));
    floor.rotation.x = -Math.PI / 2; s.add(floor);

    // turntable
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.55, 0.22, 64), new THREE.MeshStandardMaterial({ color: 0x0e1424, roughness: 0.3, metalness: 0.8 }));
    base.position.y = 0.11; this.table.add(base);
    const top = new THREE.Mesh(new THREE.CircleGeometry(3.25, 64), new THREE.MeshStandardMaterial({ map: canvasTex(512, 512, (g) => {
      g.fillStyle = '#121a2e'; g.fillRect(0, 0, 512, 512);
      g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 3;
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; g.beginPath(); g.moveTo(256 + Math.cos(a) * 60, 256 + Math.sin(a) * 60); g.lineTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250); g.stroke(); }
      g.beginPath(); g.arc(256, 256, 200, 0, Math.PI * 2); g.stroke();
    }), roughness: 0.25, metalness: 0.6 }));
    top.rotation.x = -Math.PI / 2; top.position.y = 0.225; this.table.add(top);
    s.add(this.table);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.045, 8, 96), new THREE.MeshBasicMaterial({ color: 0x3aa0ff }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.2; s.add(this.ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.02, 6, 96), new THREE.MeshBasicMaterial({ color: 0xff6a13, transparent: true, opacity: 0.7 }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.02; s.add(ring2);

    // contact shadow under the car
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(256, 256, (g) => {
      const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128); grd.addColorStop(0, 'rgba(0,0,0,.75)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    }) }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.23; sh.scale.set(0.9, 1.25, 1); this.table.add(sh);

    // arena wall: curved stands with light strips behind the car
    const wallTex = canvasTex(2048, 256, (g) => {
      const grd = g.createLinearGradient(0, 0, 0, 256); grd.addColorStop(0, '#02040a'); grd.addColorStop(1, '#0b1630'); g.fillStyle = grd; g.fillRect(0, 0, 2048, 256);
      for (let r = 0; r < 9; r++) for (let i = 0; i < 160; i++) { // crowd seats
        const v = Math.random(); g.fillStyle = `rgba(${60 + v * 80},${90 + v * 80},${150 + v * 90},${0.18 + v * 0.25})`; g.fillRect(i * 12.8 + (r % 2) * 6, 40 + r * 15, 8, 9);
      }
    });
    wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(2, 1);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(30, 34, 11, 64, 1, true), new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide, fog: false }));
    wall.position.y = 5.5; s.add(wall);
    for (const [y, c] of [[0.3, 0x1f8bff], [11, 0xff6a13]] as [number, number][]) {
      const m = new THREE.MeshBasicMaterial({ color: c, fog: false }); this.strips.push(m);
      const st = new THREE.Mesh(new THREE.TorusGeometry(y < 1 ? 30.05 : 34.05, 0.08, 6, 128), m); st.rotation.x = Math.PI / 2; st.position.y = y; s.add(st);
    }
    // light pylons
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2; const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 9, 0.25), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x1f8bff : 0xff6a13, fog: false }));
      p.position.set(Math.cos(a) * 29, 4.6, Math.sin(a) * 29); s.add(p);
    }
    // floating dust
    const n = 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 24; pos[i * 3 + 1] = Math.random() * 8; pos[i * 3 + 2] = (Math.random() - 0.5) * 24; }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x9cc8ff, size: 0.05, transparent: true, opacity: 0.6, depthWrite: false }));
    s.add(this.dust);

    // drag to rotate the car
    canvas.addEventListener('pointerdown', (e) => { if (!this.active) return; this.dragging = true; this.lastX = e.clientX; });
    window.addEventListener('pointermove', (e) => { if (!this.dragging) return; const dx = e.clientX - this.lastX; this.lastX = e.clientX; this.spin += dx * 0.008; this.spinVel = dx * 0.4; });
    window.addEventListener('pointerup', () => { this.dragging = false; });
    this.loadMeshyCar();
  }

  /** Try to load the Meshy AI model shipped in public/models; silently skipped when absent. */
  private loadMeshyCar() {
    new GLTFLoader().load(MESHY_CAR_URL, (gl) => {
      const root = gl.scene; const box = new THREE.Box3().setFromObject(root); const size = box.getSize(new THREE.Vector3());
      const k = 4.4 / Math.max(size.x, size.z); root.scale.setScalar(k);
      const b2 = new THREE.Box3().setFromObject(root); const c = b2.getCenter(new THREE.Vector3());
      root.position.set(-c.x, -b2.min.y, -c.z);
      root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; } });
      const wrap = new THREE.Group(); wrap.add(root);
      // long side along z like the procedural cars
      if (size.x > size.z) wrap.rotation.y = Math.PI / 2;
      this.meshyCar = wrap; this.meshyAvailable = true; this.onMeshyReady?.();
    }, undefined, () => { /* not shipped: procedural cars only */ });
  }

  setCar(id: string, color: number) {
    const key = `${id}_${color}`; if (key === this.carKey) return; this.carKey = key;
    if (this.car) { this.table.remove(this.car); }
    if (id === MESHY_CAR_ID && this.meshyCar) { this.car = this.meshyCar; }
    else {
      const def = defById(id) ?? defById('vexa_gt');
      const vis = buildVehicleVisual(def, color, true); this.car = vis.root;
      if (vis.far) vis.far.visible = false;
    }
    this.car.position.y = 0.225; this.table.add(this.car);
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    // push the car to the right so the left-hand menu column stays clear
    this.camera.setViewOffset(w, h, -w * 0.16, h * 0.02, w, h);
    this.camera.updateProjectionMatrix();
  }

  update(dt: number) {
    this.t += dt;
    if (!this.dragging) { this.spinVel += (0.25 - this.spinVel) * Math.min(1, dt * 1.5); this.spin += this.spinVel * dt; }
    this.table.rotation.y = this.spin;
    const a = Math.sin(this.t * 0.12) * 0.25;
    this.camera.position.set(Math.sin(a) * 9.8, 2.6 + Math.sin(this.t * 0.3) * 0.12, Math.cos(a) * 9.8);
    this.camera.lookAt(0, 0.75, 0);
    (this.ring.material as THREE.MeshBasicMaterial).color.setHSL(0.58 + Math.sin(this.t * 0.8) * 0.03, 1, 0.55 + Math.sin(this.t * 2) * 0.08);
    this.dust.rotation.y += dt * 0.02;
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * 0.15; if (y > 8) y = 0; p.setY(i, y); }
    p.needsUpdate = true;
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
