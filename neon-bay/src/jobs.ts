import * as THREE from 'three';
import { G } from './ctx';
import type { Actor } from './actor';
import { audio } from './audio';
import { roadPos } from './world';
import { fmtMoney } from './util';

export interface JobDef { id: string; name: string; icon: string; desc: string; reward: number }
export const JOBS: JobDef[] = [
  { id: 'rampage', name: 'Desmadre total', icon: '💥', desc: 'Noquea a 20 personas en 60 s con una minigun prestada.', reward: 5000 },
  { id: 'race', name: 'Carrera Neón', icon: '🏁', desc: 'Pasa por 8 puntos de control en 100 s. Necesitas vehículo.', reward: 4000 },
  { id: 'stunt', name: 'Rey de las rampas', icon: '🛹', desc: 'Consigue 3 saltos de más de 1.5 s en 90 s.', reward: 3000 },
  { id: 'survive', name: 'Cinco estrellas', icon: '⭐', desc: 'Llega a 5 estrellas y aguanta 60 s.', reward: 12000 },
  { id: 'delivery', name: 'Helados exprés', icon: '🍦', desc: 'Lleva el camión de helados a la playa sin destrozarlo en 75 s.', reward: 2500 },
];

export class Jobs {
  active: JobDef | null = null;
  time = 0; count = 0; goal = 0; stage = 0;
  private cps: THREE.Vector3[] = [];
  marker: THREE.Mesh;
  private startStunts = 0; private holdT = 0;
  constructor() {
    this.marker = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 60, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.marker.visible = false; G.scene.add(this.marker);
  }
  get target(): THREE.Vector3 | null { return this.marker.visible ? this.marker.position : null; }
  start(id: string) {
    if (this.active) this.fail('Trabajo anterior cancelado');
    const j = JOBS.find((x) => x.id === id)!; const P = G.player;
    this.active = j; this.count = 0; this.stage = 0; this.holdT = 0;
    if (id === 'rampage') { this.time = 60; this.goal = 20; P.give('minigun', 3000); P.setWeapon('minigun'); }
    if (id === 'race') {
      this.time = 100; this.goal = 8; this.cps = [];
      let i = 5, j2 = 5; const pp = P.vehicle ? P.vehicle.pos : P.pos;
      i = Math.max(0, Math.min(10, Math.round((pp.x + 320) / 64))); j2 = Math.max(0, Math.min(10, Math.round((pp.z + 320) / 64)));
      for (let k = 0; k < 8; k++) {
        const horiz = k % 2 === 0; let s = 2 + Math.floor(Math.random() * 3); if (Math.random() < 0.5) s = -s;
        if (horiz) i = Math.max(0, Math.min(10, i + s === i ? i + 1 : i + s)); else j2 = Math.max(0, Math.min(10, j2 + s));
        this.cps.push(new THREE.Vector3(roadPos(i), 0, roadPos(j2)));
      }
      if (!P.vehicle) {
        G.phone.spawnVehicle('sports'); G.toast('Te dejamos un deportivo al lado 🏎️');
      }
    }
    if (id === 'stunt') { this.time = 90; this.goal = 3; this.startStunts = G.stats.stunts; }
    if (id === 'survive') { this.time = 60; this.goal = 1; G.wanted = Math.max(G.wanted, 3); }
    if (id === 'delivery') { this.time = 75; this.goal = 1; G.phone.spawnVehicle('icecream'); this.cps = [new THREE.Vector3(370, 0, -60 + Math.random() * 120)]; }
    G.big(`${j.icon} ${j.name.toUpperCase()}<small>${j.desc}</small>`, '#00f0ff', 3500);
    audio.cheat();
    this.updateMarker();
  }
  private updateMarker() {
    const j = this.active;
    if (j && (j.id === 'race' || j.id === 'delivery') && this.cps[this.stage]) { this.marker.visible = true; this.marker.position.copy(this.cps[this.stage]).setY(20); }
    else this.marker.visible = false;
  }
  onKill(_a: Actor) { if (this.active?.id === 'rampage') { this.count++; if (this.count >= this.goal) this.win(); } }
  win() {
    const j = this.active!; G.player.money += j.reward; audio.stunt(); G.fx.confetti(G.player.pos.x, G.player.pos.y + 2, G.player.pos.z, 60);
    G.big(`¡TRABAJO COMPLETADO!<small>${j.name} · +${fmtMoney(j.reward)}</small>`, '#39ff88', 3500);
    this.active = null; this.updateMarker(); G.save();
  }
  fail(msg: string) { this.active = null; this.updateMarker(); G.big('TRABAJO FALLIDO<small>' + msg + '</small>', '#ff3050', 2500); }
  status(): string | null {
    const j = this.active; if (!j) return null;
    const t = Math.ceil(this.time);
    switch (j.id) {
      case 'rampage': return `💥 ${this.count}/${this.goal} · ${t}s`;
      case 'race': return `🏁 Control ${this.stage + 1}/${this.goal} · ${t}s`;
      case 'stunt': return `🛹 Saltos ${this.count}/${this.goal} · ${t}s`;
      case 'survive': return G.wanted >= 4.99 ? `⭐ Aguanta ${Math.ceil(60 - this.holdT)}s` : `⭐ Consigue 5 estrellas · ${t}s`;
      case 'delivery': return `🍦 Lleva el camión a la playa · ${t}s`;
    }
    return null;
  }
  update(dt: number) {
    const j = this.active; if (!j) return;
    const P = G.player;
    if (!P.alive) { this.fail('Te noquearon'); return; }
    if (j.id === 'survive') {
      if (G.wanted >= 4.99) { this.holdT += dt; if (this.holdT >= 60) this.win(); return; }
    }
    this.time -= dt;
    if (this.time <= 0) { this.fail('Se acabó el tiempo'); return; }
    if (j.id === 'stunt') { this.count = G.stats.stunts - this.startStunts; if (this.count >= this.goal) this.win(); }
    if ((j.id === 'race' || j.id === 'delivery') && this.cps[this.stage]) {
      const pp = P.vehicle ? P.vehicle.pos : P.pos; const c = this.cps[this.stage];
      this.marker.rotation.y += dt;
      if (Math.hypot(pp.x - c.x, pp.z - c.z) < 7 && P.vehicle) {
        if (j.id === 'delivery' && P.vehicle.def.id !== 'icecream') return;
        this.stage++; audio.pickup();
        if (this.stage >= this.cps.length) this.win(); else this.updateMarker();
      }
    }
  }
}
