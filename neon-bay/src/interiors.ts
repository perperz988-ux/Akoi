import * as THREE from 'three';
import { G } from './ctx';
import { Builder, canvasTex } from './geo';
import type { Door, IKind, Box } from './world';
import { Npc } from './npc';
import { randomLook } from './dude';
import { copLook } from './traffic';
import { mulberry32 } from './util';
import { audio } from './audio';

export const IY = -300; // interiors live far below the city
interface Spot { x: number; z: number; label: string; act: () => void }

const floorTex = new Map<string, THREE.Texture>();
function floor(kind: string) {
  let t = floorTex.get(kind); if (t) return t;
  t = canvasTex(256, 256, (c) => {
    if (kind === 'wood') { for (let i = 0; i < 8; i++) { c.fillStyle = ['#9a6a3e', '#8a5c34', '#a8764a', '#7e5230'][i % 4]; c.fillRect(0, i * 32, 256, 32); c.fillStyle = '#0002'; c.fillRect(((i * 97) % 200), i * 32, 2, 32); c.fillRect(0, i * 32, 256, 1); } }
    else if (kind === 'checker') { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { c.fillStyle = (i + j) % 2 ? '#111' : '#f2f2f2'; c.fillRect(i * 32, j * 32, 32, 32); } }
    else if (kind === 'marble') { c.fillStyle = '#f2eee8'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#c8c0b8'; for (let i = 0; i < 30; i++) { c.beginPath(); c.moveTo(Math.random() * 256, Math.random() * 256); c.bezierCurveTo(Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256, Math.random() * 256); c.stroke(); } c.strokeStyle = '#0001'; c.strokeRect(0, 0, 128, 128); c.strokeRect(128, 128, 128, 128); }
    else if (kind === 'carpet') { c.fillStyle = '#6a1a4a'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 3000; i++) { c.fillStyle = Math.random() < 0.5 ? '#7a2a5a' : '#5a103a'; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); } c.strokeStyle = '#ffcc4a55'; c.lineWidth = 3; for (let i = 0; i < 256; i += 64) { c.beginPath(); c.arc(i + 32, i + 32, 20, 0, 7); c.stroke(); } }
    else if (kind === 'concrete') { c.fillStyle = '#8a8a8e'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 4000; i++) { c.fillStyle = Math.random() < 0.5 ? '#7a7a7e' : '#9a9aa0'; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); } }
    else { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#dfe8ee' : '#cfdbe2'; c.fillRect(i * 64, j * 64, 64, 64); c.strokeStyle = '#a0b0b8'; c.strokeRect(i * 64, j * 64, 64, 64); } }
  }, true);
  floorTex.set(kind, t); return t;
}

const SPEC: Record<IKind, { w: number; d: number; h: number; wall: number; floor: string; trim: number }> = {
  lobby: { w: 24, d: 18, h: 6, wall: 0xffd6e4, floor: 'marble', trim: 0x00f0ff },
  club: { w: 22, d: 22, h: 6, wall: 0x1a0a2a, floor: 'checker', trim: 0xff2bd6 },
  diner: { w: 16, d: 12, h: 4, wall: 0x9ff0e6, floor: 'checker', trim: 0xff2bd6 },
  office: { w: 22, d: 18, h: 4, wall: 0xe8eef4, floor: 'carpet', trim: 0x4aa0ff },
  apartment: { w: 14, d: 12, h: 3.6, wall: 0xfff1d6, floor: 'wood', trim: 0xffb3c7 },
  gang: { w: 14, d: 12, h: 3.6, wall: 0x8a7a6a, floor: 'concrete', trim: 0xff3030 },
  police: { w: 22, d: 16, h: 4.5, wall: 0xdde4ee, floor: 'tile', trim: 0x2b6bff },
  hospital: { w: 22, d: 16, h: 4.5, wall: 0xf4fbf8, floor: 'tile', trim: 0x39ff88 },
  mall: { w: 30, d: 24, h: 7, wall: 0xffe8f4, floor: 'marble', trim: 0x00f0ff },
  mansion: { w: 30, d: 24, h: 8, wall: 0xfff8f0, floor: 'marble', trim: 0xffd34a },
  gunshop: { w: 14, d: 12, h: 4, wall: 0x6a6a5a, floor: 'concrete', trim: 0xffd34a },
  clothes: { w: 14, d: 12, h: 4, wall: 0xffe0f0, floor: 'wood', trim: 0xff2bd6 },
  shop: { w: 14, d: 12, h: 4, wall: 0xf4f4f0, floor: 'tile', trim: 0x39ff88 },
};

export class Interiors {
  active: { door: Door; group: THREE.Group; boxes: Box[]; npcs: Npc[]; spots: Spot[]; tiles?: THREE.InstancedMesh } | null = null;
  private tileT = 0; private hackCd = 0;
  get inside() { return !!this.active; }

  nearSpot(x: number, z: number): Spot | null {
    if (!this.active) return null;
    let best: Spot | null = null, bd = 2.2 * 2.2;
    for (const s of this.active.spots) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  }

  enter(door: Door) {
    if (this.active) this.exit();
    const S = SPEC[door.kind]; const R = mulberry32(door.seed);
    const W = S.w, D = S.d, H = S.h, k = door.kind;
    const group = new THREE.Group(); group.position.set(0, IY, 0);
    const b = new Builder(), glow = new Builder();
    const boxes: Box[] = []; const spots: Spot[] = []; const npcs: Npc[] = [];
    const col = (x: number, z: number, w: number, d: number, h: number) => { const bx: Box = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: IY - 1, y1: IY + h }; boxes.push(bx); G.world.addBox(bx); };
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, solid = false) => { b.box(x, y + h / 2, z, w, h, d, c); if (solid) col(x, z, w, d, y + h); };
    const lit = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) => glow.box(x, y + h / 2, z, w, h, d, c);
    // shell
    col(0, 0, W + 2, D + 2, 0); // floor
    for (const [x, z, w, d] of [[0, -D / 2 - 0.2, W + 1, 0.4], [0, D / 2 + 0.2, W + 1, 0.4], [-W / 2 - 0.2, 0, 0.4, D + 1], [W / 2 + 0.2, 0, 0.4, D + 1]]) { b.box(x, H / 2, z, w, H, d, S.wall); col(x, z, w, d, H + 2); }
    b.box(0, H + 0.1, 0, W + 1, 0.2, D + 1, k === 'club' ? 0x2a1a3a : 0xffffff);
    for (const [x, z, w, d] of [[0, -D / 2 + 0.02, W, 0.06], [0, D / 2 - 0.02, W, 0.06], [-W / 2 + 0.02, 0, 0.06, D], [W / 2 - 0.02, 0, 0.06, D]]) { lit(x, H - 0.25, z, w, 0.12, d, S.trim); b.box(x, 0.1, z, w + 0.05, 0.2, d + 0.05, 0x333333); }
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ map: (() => { const t = floor(S.floor).clone(); t.needsUpdate = true; t.repeat.set(W / 4, D / 4); return t; })() }));
    fl.rotation.x = -Math.PI / 2; fl.position.y = 0.01; fl.receiveShadow = true; group.add(fl);
    // windows on side walls (show the time of day)
    const sky = G.world.night > 0.5 ? 0x1a1450 : 0x9fd8ff;
    for (let z = -D / 2 + 3; z < D / 2 - 2; z += 4) for (const sx of [-1, 1]) { lit(sx * (W / 2 - 0.05), 1.2, z, 0.04, Math.min(2.2, H - 1.8), 2.4, sky); box(sx * (W / 2 - 0.03), 1.1, z, 0.06, 0.1, 2.6, 0xffffff); }
    // ceiling lamps
    for (let x = -W / 2 + 4; x < W / 2 - 2; x += 6) for (let z = -D / 2 + 4; z < D / 2 - 2; z += 6) lit(x, H - 0.12, z, 1.6, 0.08, 0.6, k === 'club' ? [0xff2bd6, 0x00f0ff, 0x9d4dff][Math.floor(R() * 3)] : 0xfff6e0);
    // entrance door (exit)
    box(0, 0, -D / 2 + 0.05, 2, 2.6, 0.1, 0x1a2230); lit(0, 2.65, -D / 2 + 0.08, 2.4, 0.1, 0.05, 0x39ff88);
    b.box(0, 0.02, -D / 2 + 1.2, 3, 0.03, 1.6, 0xb03050);
    spots.push({ x: 0, z: -D / 2 + 1.2, label: '🚪 Salir a la calle', act: () => this.exit() });
    // furniture helpers
    const plant = (x: number, z: number) => { box(x, 0, z, 0.6, 0.5, 0.6, 0xc8784a, true); for (let i = 0; i < 5; i++) box(x + (R() - 0.5) * 0.5, 0.5 + i * 0.25, z + (R() - 0.5) * 0.5, 0.5, 0.35, 0.5, i % 2 ? 0x2fa84f : 0x3dbf5a); };
    const sofa = (x: number, z: number, face: number, c: number, len = 2.4) => {
      const along = face % 2 === 0; const w = along ? len : 0.9, d = along ? 0.9 : len;
      box(x, 0, z, w, 0.45, d, c, true);
      const bx = face === 1 ? 0.35 : face === 3 ? -0.35 : 0, bz = face === 0 ? -0.35 : face === 2 ? 0.35 : 0;
      box(x + bx, 0.45, z + bz, along ? len : 0.2, 0.5, along ? 0.2 : len, c);
    };
    const table = (x: number, z: number, w: number, d: number, c = 0x6a4a3a, hgt = 0.75) => { box(x, hgt - 0.06, z, w, 0.06, d, c, true); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(x + sx * (w / 2 - 0.08), 0, z + sz * (d / 2 - 0.08), 0.06, hgt - 0.06, 0.06, 0x333333); };
    const chair = (x: number, z: number, c = 0x333333) => { box(x, 0.42, z, 0.45, 0.06, 0.45, c); box(x, 0, z, 0.05, 0.42, 0.05, 0x222222); box(x, 0.48, z + 0.2, 0.45, 0.5, 0.05, c); };
    const shelf = (x: number, z: number, len: number, alongX: boolean) => {
      box(x, 0, z, alongX ? len : 0.5, 2, alongX ? 0.5 : len, 0xd0d0d0, true);
      for (let l = 0; l < 4; l++) for (let i = 0; i < len / 0.4 - 1; i++) {
        const o = -len / 2 + 0.3 + i * 0.4; const c = [0xff4fa0, 0x30e0ff, 0xffe030, 0x39ff88, 0xff7a30, 0xffffff][Math.floor(R() * 6)];
        box(x + (alongX ? o : 0), 0.15 + l * 0.48, z + (alongX ? 0 : o), 0.28, 0.3, 0.28, c);
      }
    };
    const counter = (x: number, z: number, len: number, alongX: boolean, c = 0xffffff) => { box(x, 0, z, alongX ? len : 0.8, 1.05, alongX ? 0.8 : len, c, true); lit(x, 1.05, z, alongX ? len : 0.82, 0.04, alongX ? 0.82 : len, S.trim); };
    const bed = (x: number, z: number, c: number) => { box(x, 0, z, 1.8, 0.5, 2.2, 0x6a4a3a, true); box(x, 0.5, z + 0.15, 1.7, 0.15, 1.9, c); box(x, 0.5, z - 0.85, 1.6, 0.2, 0.4, 0xffffff); box(x, 0, z - 1.15, 1.8, 1.1, 0.1, 0x6a4a3a); };
    const tv = (x: number, z: number, faceZ: number) => { box(x, 0, z, 1.6, 0.55, 0.5, 0x333333, true); box(x, 0.55, z, 1.4, 0.9, 0.12, 0x111111); lit(x, 0.62, z + faceZ * 0.07, 1.25, 0.76, 0.02, [0x30e0ff, 0xff4fa0, 0x39ff88][Math.floor(R() * 3)]); };
    const desk = (x: number, z: number) => { table(x, z, 1.6, 0.8, 0xe8e8e8); box(x, 0.75, z + 0.2, 0.6, 0.45, 0.05, 0x222222); lit(x, 0.8, z + 0.17, 0.52, 0.36, 0.02, 0x4aa0ff); chair(x, z - 0.8); };
    const arcade = (x: number, z: number) => { box(x, 0, z, 0.8, 1.8, 0.7, [0x9d4dff, 0xff2bd6, 0x2050ff][Math.floor(R() * 3)], true); lit(x, 1.05, z - 0.36, 0.6, 0.5, 0.02, 0x39ff88); };
    const rug = (x: number, z: number, w: number, d: number, c: number) => b.box(x, 0.015, z, w, 0.02, d, c);
    const P = G.player;
    const addNpc = (x: number, z: number, kind: 'ped' | 'cop' | 'gang' = 'ped', opt: { dancer?: boolean; weapon?: string; face?: number } = {}) => {
      const look = kind === 'cop' ? copLook() : randomLook(R);
      if (kind === 'gang') { look.shirt = 0xffffff; look.pattern = 'plain'; look.hairStyle = 'cap'; look.hat = 0xff2020; look.glasses = true; }
      const n = new Npc(kind, look, x, z);
      n.pos.set(x, IY, z); n.home.set(x, IY, z); n.state = 'idle'; n.inside = true; n.dancer = !!opt.dancer;
      if (opt.face !== undefined) n.heading = opt.face;
      if (opt.weapon) n.setWeapon(opt.weapon);
      n.dude.root.position.copy(n.pos); npcs.push(n);
    };
    const shopSpot = (x: number, z: number, label: string, app: string) => spots.push({ x, z, label, act: () => { G.phone.toggle(); G.phone.go(app); } });

    switch (k) {
      case 'lobby': {
        counter(0, D / 2 - 3, 7, true, 0xffffff); addNpc(0, D / 2 - 2, 'ped', { face: Math.PI });
        rug(0, 0, 6, 8, 0xff6a9a); sofa(-W / 2 + 3, 0, 1, 0x30c0b0, 4); sofa(W / 2 - 3, 0, 3, 0x30c0b0, 4);
        table(-W / 2 + 4.5, 0, 1, 2, 0xffffff, 0.45); table(W / 2 - 4.5, 0, 1, 2, 0xffffff, 0.45);
        for (const x of [-W / 2 + 1.2, W / 2 - 1.2]) for (const z of [-D / 2 + 1.5, D / 2 - 1.5]) plant(x, z);
        for (const sx of [-1, 1]) { box(sx * 5, 0, 2, 0.8, H, 0.8, 0xffffff, true); lit(sx * 5, 1, 1.58, 0.1, H - 2, 0.02, S.trim); }
        box(-6, 0, D / 2 - 0.4, 2, 3, 0.2, 0xb0b0b8); box(6, 0, D / 2 - 0.4, 2, 3, 0.2, 0xb0b0b8);
        spots.push({ x: 0, z: D / 2 - 4, label: '🛎️ Alquilar suite: guardar partida ($100)', act: () => { if (P.money < 100) return G.toast('Sin dinero'); P.money -= 100; P.hp = P.maxHp; G.save(); G.toast('💾 Partida guardada, salud al máximo'); } });
        for (let i = 0; i < 3; i++) addNpc((R() - 0.5) * 10, (R() - 0.5) * 6);
        break;
      }
      case 'club': {
        const N = 6, ts = 1.6;
        const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(ts - 0.06, 0.05, ts - 0.06), new THREE.MeshBasicMaterial({ color: 0xffffff }), N * N);
        const m = new THREE.Matrix4(); let i = 0;
        for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) { m.makeTranslation((x - N / 2 + 0.5) * ts, 0.03, (z - N / 2 + 0.5) * ts + 1); tiles.setMatrixAt(i, m); tiles.setColorAt(i++, new THREE.Color(0xff2bd6)); }
        group.add(tiles);
        box(0, 0, D / 2 - 1.5, 4, 1.1, 1.2, 0x222222, true); lit(0, 1.1, D / 2 - 2.12, 4, 0.3, 0.04, 0x00f0ff); addNpc(0, D / 2 - 0.6, 'ped', { dancer: true, face: Math.PI });
        for (const sx of [-1, 1]) { box(sx * 1.6, 1.1, D / 2 - 1.5, 0.8, 1.6, 0.8, 0x111111); lit(sx * 1.6, 1.4, D / 2 - 1.92, 0.5, 0.5, 0.02, 0x9d4dff); }
        counter(-W / 2 + 1.5, 0, 9, false, 0x2a0a4a); addNpc(-W / 2 + 0.6, 0, 'ped', { face: Math.PI / 2 });
        for (let z = -3; z <= 3; z += 1.5) { box(-W / 2 + 2.5, 0, z, 0.4, 0.75, 0.4, 0xff2bd6); }
        for (const z of [-D / 2 + 2, -D / 2 + 4.5]) { sofa(W / 2 - 1.5, z, 3, 0x9d4dff, 2.2); table(W / 2 - 3, z, 0.8, 0.8, 0x111111, 0.5); }
        lit(0, H - 0.6, 1, 0.6, 0.6, 0.6, 0xffffff);
        for (let i = 0; i < 9; i++) addNpc((R() - 0.5) * 8, 1 + (R() - 0.5) * 8, 'ped', { dancer: true, face: R() * 6.28 });
        spots.push({ x: 0, z: 1, label: '🕺 Bailar', act: () => { P.pose = 'dance'; setTimeout(() => { if (P.pose === 'dance') P.pose = 'idle'; }, 6000); } });
        this.active = { door, group, boxes, npcs, spots, tiles };
        break;
      }
      case 'diner': {
        counter(0, D / 2 - 2.5, 10, true, 0xff6ad5); addNpc(0, D / 2 - 1.4, 'ped', { face: Math.PI });
        for (let x = -3.5; x <= 3.5; x += 1.4) box(x, 0, D / 2 - 3.4, 0.45, 0.75, 0.45, 0xff2b6a);
        for (const z of [-2.5, 0.5]) for (const sx of [-1, 1]) { const x = sx * (W / 2 - 1.6); table(x, z, 1.2, 1, 0xffffff); sofa(x, z - 1, 0, 0xff2b6a, 1.6); sofa(x, z + 1, 2, 0xff2b6a, 1.6); }
        arcade(W / 2 - 0.8, D / 2 - 1); arcade(W / 2 - 2, D / 2 - 1);
        lit(-W / 2 + 0.05, 2.4, 0, 0.04, 0.6, 4, 0xff2bd6);
        spots.push({ x: 0, z: D / 2 - 3.8, label: '🍔 Comer ($10): salud al máximo', act: () => { if (P.money < 10) return G.toast('Sin dinero'); P.money -= 10; P.hp = P.maxHp; audio.cash(); G.toast('🍔 ¡Qué rico!'); } });
        for (let i = 0; i < 4; i++) addNpc((R() - 0.5) * 8, (R() - 0.5) * 5);
        break;
      }
      case 'office': {
        for (let x = -W / 2 + 3; x < W / 2 - 2; x += 3.5) for (let z = -D / 2 + 4; z < D / 2 - 3; z += 3.2) desk(x, z);
        box(W / 2 - 1, 0, D / 2 - 1, 0.6, 1.4, 0.6, 0x9fd8ff, true); plant(-W / 2 + 1, D / 2 - 1); plant(W / 2 - 1, -D / 2 + 1.5);
        spots.push({ x: -W / 2 + 3, z: -D / 2 + 3.2, label: '💻 Hackear el ordenador (+$500)', act: () => { if (this.hackCd > G.time) return G.toast('El sistema se está reiniciando…'); this.hackCd = G.time + 60; P.money += 500; audio.cash(); G.toast('💻 Transferencia completada +$500'); } });
        for (let i = 0; i < 5; i++) addNpc((R() - 0.5) * (W - 4), (R() - 0.5) * (D - 4));
        break;
      }
      case 'apartment': case 'mansion': case 'gang': {
        const big = k === 'mansion';
        const lx = big ? 4.5 : 2.6;
        rug(lx, 0, big ? 8 : 4, big ? 7 : 4, big ? 0xb0203a : 0x30c0b0);
        sofa(lx, big ? 2 : 1.5, 2, big ? 0xffffff : 0xff9ad5, big ? 4 : 2.6); table(lx, 0, 1.6, 0.8, 0x6a4a3a, 0.45); tv(lx, -2.4 + (big ? -1 : 0), 1);
        bed(W / 2 - 1.6, D / 2 - 1.8, big ? 0xffd34a : 0x4aa0ff);
        box(-W / 2 + 0.5, 0, D / 2 - 2.5, 1, 0.9, 4, 0xffffff, true); box(-W / 2 + 0.4, 1.6, D / 2 - 2.5, 0.6, 0.7, 4, 0xe8e8e8); box(-W / 2 + 0.6, 0, D / 2 - 5, 0.9, 1.9, 0.9, 0xe0e0e0, true);
        table(-2.5, D / 2 - 2, 1.4, 1, 0xffffff); chair(-3.2, D / 2 - 2); chair(-1.8, D / 2 - 2);
        plant(W / 2 - 0.8, -D / 2 + 1.2);
        if (big) {
          for (const sx of [-1, 1]) { box(sx * 9.5, 0, -2, 1, H, 1, 0xffffff, true); }
          box(0, 0, D / 2 - 4, 10, 2.5, 4, 0xf0e8e0, true);
          for (let i = 0; i < 6; i++) box(-6, i * 0.42, D / 2 - 6.5 + i * 0.5 - 2.5 + 2.5, 2, 0.42, 0.5, 0xffffff, true);
          lit(0, H - 0.5, 0, 2, 0.3, 2, 0xffd34a);
          for (let i = 0; i < 2; i++) addNpc((R() - 0.5) * 8, (R() - 0.5) * 6, 'gang', { weapon: 'smg' });
        }
        if (k === 'gang') {
          box(W / 2 - 2, 0, -D / 2 + 2, 2, 1, 1.2, 0x4a5a2a, true);
          spots.push({ x: W / 2 - 2, z: -D / 2 + 3.2, label: '🧰 Saquear caja de armas', act: () => { P.give('smg', 200); P.give('shotgun', 40); G.peds.gangAngry = 40; G.toast('🔫 Armas robadas… ¡la banda se ha enfadado!'); } });
          for (let i = 0; i < 4; i++) addNpc((R() - 0.5) * 8, (R() - 0.5) * 6, 'gang', { weapon: R() < 0.5 ? 'pistol' : 'smg' });
        }
        spots.push({ x: W / 2 - 1.6, z: D / 2 - 3.4, label: '🛏️ Dormir 8 h (guardar partida)', act: () => { G.world.hour = (G.world.hour + 8) % 24; P.hp = P.maxHp; G.wanted = 0; G.save(); G.big('ZZZ…<small>Partida guardada · +8 horas</small>', '#9d4dff', 2500); } });
        if (k === 'apartment' && R() < 0.5) addNpc(1, -1);
        break;
      }
      case 'police': {
        counter(4, -D / 2 + 6, 8, true, 0x2a4aa0); addNpc(4, -D / 2 + 7, 'cop', { face: Math.PI });
        for (let x = -W / 2 + 3; x < 2; x += 3.5) desk(x, 1.5);
        for (let i = 0; i < 3; i++) { const cx = W / 2 - 2 - i * 3; for (let b2 = -1.2; b2 <= 1.2; b2 += 0.4) box(cx + b2, 0, D / 2 - 3.5, 0.06, 3, 0.06, 0x888888, true); box(cx, 0, D / 2 - 1.5, 2.6, 0.45, 0.8, 0x666666, true); }
        spots.push({ x: -W / 2 + 1.5, z: D / 2 - 1.5, label: '🛡️ Coger chaleco de la taquilla', act: () => { P.armor = 100; G.toast('🛡️ Chaleco'); } });
        box(-W / 2 + 0.5, 0, D / 2 - 1.5, 0.6, 2, 2.5, 0x5a6a7a, true);
        for (let i = 0; i < 3; i++) addNpc((R() - 0.5) * 8, (R() - 0.5) * 4, 'cop');
        break;
      }
      case 'hospital': {
        for (let x = -W / 2 + 2.5; x < W / 2 - 2; x += 3.5) { bed(x, D / 2 - 1.8, 0x9ff0e6); box(x + 1.3, 0, D / 2 - 2.5, 0.05, 2.2, 3, 0xbfe8ff); }
        counter(5, -D / 2 + 5.5, 6, true, 0xffffff); addNpc(5, -D / 2 + 6.5, 'ped', { face: Math.PI });
        for (let i = 0; i < 3; i++) addNpc((R() - 0.5) * 10, (R() - 0.5) * 4);
        P.hp = P.maxHp; G.toast('❤️ Te han curado');
        break;
      }
      case 'mall': {
        for (let i = 0; i < 4; i++) for (const sz of [-1, 1]) {
          const x = -W / 2 + 4 + i * 7.3, z = sz * (D / 2 - 3.5);
          box(x - 3.2, 0, z, 0.2, H - 2, 5, 0xffffff, true);
          lit(x, H - 2.6, z - sz * 2.6, 5, 0.6, 0.06, [0xff2bd6, 0x00f0ff, 0xffe600, 0x39ff88][i]);
          shelf(x, z + sz * 1.6, 4.5, true);
        }
        b.box(0, 0.4, 0, 4, 0.8, 4, 0xffffff); glow.box(0, 0.82, 0, 3.4, 0.04, 3.4, 0x38d6ff); col(0, 0, 4, 4, 0.8);
        for (const [x, z] of [[-5, 0], [5, 0]]) plant(x, z);
        shopSpot(-W / 2 + 4, -(D / 2 - 5.5), '👕 Tienda de ropa', 'clothes');
        shopSpot(-W / 2 + 11.3, -(D / 2 - 5.5), '🔫 Armería', 'guns');
        for (let i = 0; i < 8; i++) addNpc((R() - 0.5) * (W - 6), (R() - 0.5) * 6);
        break;
      }
      case 'gunshop': case 'clothes': case 'shop': {
        counter(0, D / 2 - 2.5, 6, true, k === 'gunshop' ? 0x3a3a3a : 0xffffff); addNpc(0, D / 2 - 1.4, 'ped', { face: Math.PI, weapon: k === 'gunshop' ? 'shotgun' : undefined });
        if (k === 'gunshop') { box(0, 1.2, D / 2 - 0.3, 8, 2, 0.2, 0x5a4a3a); for (let i = 0; i < 7; i++) box(-3 + i, 1.6, D / 2 - 0.45, 0.8, 0.12, 0.1, 0x222222); shopSpot(0, D / 2 - 3.6, '🔫 Comprar armas', 'guns'); }
        else if (k === 'clothes') { for (let i = 0; i < 3; i++) { box(-W / 2 + 2 + i * 3, 1.6, 0, 2, 0.05, 0.05, 0xcccccc); for (let j = 0; j < 6; j++) box(-W / 2 + 1.2 + i * 3 + j * 0.3, 0.8, 0, 0.25, 0.8, 0.5, [0xff4fa0, 0x30e0ff, 0xffe030, 0xffffff, 0x9d4dff][j % 5]); } box(W / 2 - 0.2, 0, 0, 0.1, 2.2, 1.2, 0xbfe8ff); shopSpot(W / 2 - 1.2, 0, '👕 Probarse ropa', 'clothes'); }
        else { shelf(-3, 0, 5, false); shelf(0, 0, 5, false); shelf(3, -0, 5, false); box(W / 2 - 0.7, 0, -2, 1, 1.9, 2.5, 0xdddddd, true); lit(W / 2 - 1.22, 0.3, -2, 0.02, 1.4, 2.2, 0xbfefff);
          spots.push({ x: 0, z: D / 2 - 3.6, label: '🥤 Comprar refresco ($5, +salud)', act: () => { if (P.money < 5) return G.toast('Sin dinero'); P.money -= 5; P.hp = Math.min(P.maxHp, P.hp + 40); audio.cash(); G.toast('🥤 +40 salud'); } }); }
        for (let i = 0; i < 2; i++) addNpc((R() - 0.5) * 6, (R() - 0.5) * 4);
        break;
      }
    }
    const mesh = new THREE.Mesh(b.build(), G.world.plainMat); mesh.receiveShadow = true; mesh.castShadow = false;
    const gm = new THREE.Mesh(glow.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    mesh.position.y = 0; group.add(mesh, gm);
    group.updateMatrixWorld(true);
    // geometry was built in local space; shift it by IY via the group, boxes already in world space
    G.scene.add(group);
    if (!this.active) this.active = { door, group, boxes, npcs, spots };
    G.world.interior = true;
    // place player just inside
    P.teleport(0, -D / 2 + 2.2, IY + 0.05); P.heading = 0; G.cam.yaw = 0; G.cam.pitch = 0.05;
    G.big(`${door.name}<small>Pulsa ${G.input.isTouch ? '🚗' : 'F'} junto a la puerta para salir</small>`, '#00f0ff', 2200);
    audio.beep();
  }

  exit() {
    const a = this.active; if (!a) return;
    this.active = null;
    G.scene.remove(a.group);
    a.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } });
    for (const bx of a.boxes) G.world.removeBox(bx);
    for (const n of a.npcs) n.remove();
    G.world.interior = false;
    const d = a.door; const P = G.player;
    P.teleport(d.x + d.nx * 2.8, d.z + d.nz * 2.8);
    P.heading = Math.atan2(d.nx, d.nz); G.cam.yaw = P.heading;
  }

  update(dt: number) {
    const a = this.active; if (!a) return;
    if (a.tiles) {
      this.tileT -= dt;
      if (this.tileT <= 0) {
        this.tileT = 0.35; const c = new THREE.Color(); const cols = [0xff2bd6, 0x00f0ff, 0xffe600, 0x39ff88, 0x9d4dff, 0x111111];
        for (let i = 0; i < a.tiles.count; i++) a.tiles.setColorAt(i, c.setHex(cols[Math.floor(Math.random() * cols.length)]));
        a.tiles.instanceColor!.needsUpdate = true;
      }
    }
    // safety: fell out of the room
    if (G.player.pos.y < IY - 20) this.exit();
  }
}
