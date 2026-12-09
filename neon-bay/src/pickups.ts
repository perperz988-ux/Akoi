import * as THREE from 'three';
import { G } from './ctx';
import { audio } from './audio';
import { WMAP } from './weapons';
import { fmtMoney } from './util';
import { blockCenter, roadPos } from './world';

type Kind = 'flamingo' | 'cash' | 'health' | 'armor' | 'ammo' | 'weapon';
interface P { kind: Kind; pos: THREE.Vector3; mesh: THREE.Object3D; value: number; id?: string; idx?: number; life: number; respawn?: number; hidden?: number }

const BX = new THREE.BoxGeometry(1, 1, 1);
const mat = (c: number, basic = false) => basic ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 });
function b(g: THREE.Group, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) { const o = new THREE.Mesh(BX, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); }
const pink = mat(0xff6ad5), black = mat(0x111111), orange = mat(0xff9a30);

function flamingoMesh() {
  const g = new THREE.Group();
  b(g, pink, 0.35, 0.3, 0.6, 0, 1.1, 0); b(g, pink, 0.1, 0.6, 0.1, 0, 1.5, 0.25, -0.2); b(g, pink, 0.18, 0.18, 0.25, 0, 1.85, 0.33);
  b(g, black, 0.08, 0.08, 0.18, 0, 1.8, 0.52); b(g, orange, 0.05, 0.95, 0.05, 0.08, 0.5, 0); b(g, orange, 0.05, 0.95, 0.05, -0.08, 0.5, 0);
  return g;
}
const cashMat = mat(0x39ff88), hpMat = mat(0xff2040), arMat = mat(0x3080ff), amMat = mat(0xffd34a);
function simple(m: THREE.Material, w = 0.5, h = 0.3, d = 0.7) { const g = new THREE.Group(); b(g, m, w, h, d, 0, 0.6, 0); return g; }

export class Pickups {
  list: P[] = [];
  found = new Set<number>();
  constructor() {
    const fl = G.world.flamingos;
    fl.forEach((p, i) => this.add({ kind: 'flamingo', pos: p.clone(), value: 1, idx: i }));
    const W = G.world.places;
    this.add({ kind: 'health', pos: W['Hospital'].clone().setX(W['Hospital'].x + 6), value: 100, respawn: 30 });
    this.add({ kind: 'armor', pos: W['Comisaría'].clone().setX(W['Comisaría'].x + 6), value: 100, respawn: 30 });
    this.add({ kind: 'health', pos: new THREE.Vector3(390, 0, 0), value: 100, respawn: 30 });
    const weapons: [string, number, number][] = [
      ['shotgun', blockCenter(1) + 10, blockCenter(4)], ['smg', roadPos(4) + 9, blockCenter(6)], ['rocket', 590, -30], ['katana', blockCenter(3), blockCenter(3) + 8],
      ['sniper', 400, -230], ['grenade', blockCenter(5), blockCenter(8) + 15], ['rifle', blockCenter(7) + 15, blockCenter(1) + 18], ['minigun', 640, 60],
    ];
    for (const [id, x, z] of weapons) this.add({ kind: 'weapon', id, pos: new THREE.Vector3(x, G.world.groundAt(x, z, 100), z), value: WMAP[id].maxAmmo / 3, respawn: 45 });
  }
  add(p: Omit<P, 'mesh' | 'life'> & { life?: number }) {
    let mesh: THREE.Object3D;
    switch (p.kind) {
      case 'flamingo': mesh = flamingoMesh(); break;
      case 'cash': mesh = simple(cashMat, 0.5, 0.25, 0.3); break;
      case 'health': mesh = simple(hpMat, 0.6, 0.6, 0.2); break;
      case 'armor': mesh = simple(arMat, 0.6, 0.7, 0.25); break;
      case 'ammo': mesh = simple(amMat, 0.4, 0.3, 0.5); break;
      default: { mesh = simple(amMat, 0.9, 0.2, 0.2); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.05, 6, 20), mat(0x00f0ff, true)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.1; (mesh as THREE.Group).add(ring); }
    }
    mesh.position.copy(p.pos); G.scene.add(mesh);
    const full: P = { life: Infinity, ...p, mesh };
    this.list.push(full);
    return full;
  }
  cash(pos: THREE.Vector3, v: number) { pos.y = G.world.groundAt(pos.x, pos.z, pos.y + 1); this.add({ kind: 'cash', pos, value: v, life: 30 }); }
  ammo(pos: THREE.Vector3, id: string) { pos.y = G.world.groundAt(pos.x, pos.z, pos.y + 1); this.add({ kind: 'ammo', pos, value: 40, id, life: 30 }); }
  markFound(arr: number[]) {
    for (const i of arr) this.found.add(i);
    for (const p of this.list) if (p.kind === 'flamingo' && this.found.has(p.idx!)) p.mesh.visible = false;
  }
  update(dt: number) {
    const P = G.player; const pp = P.pos; const t = G.time;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      if (p.life <= 0) { G.scene.remove(p.mesh); this.list.splice(i, 1); continue; }
      if (p.hidden !== undefined) { p.hidden -= dt; if (p.hidden <= 0) { p.hidden = undefined; p.mesh.visible = true; } else continue; }
      if (p.kind === 'flamingo' && this.found.has(p.idx!)) continue;
      const dx = p.pos.x - pp.x, dz = p.pos.z - pp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 160 * 160) { p.mesh.visible = false; continue; }
      p.mesh.visible = true;
      p.mesh.rotation.y = t * 2; p.mesh.position.y = p.pos.y + Math.sin(t * 3 + i) * 0.15;
      const reach = P.vehicle ? P.vehicle.def.len / 2 + 1 : 1.3 * Math.max(1, P.dude.scale);
      if (!P.alive || d2 > reach * reach || Math.abs(p.pos.y - (P.vehicle ? P.vehicle.pos.y : pp.y)) > 2.5 * Math.max(1, P.dude.scale)) continue;
      // collect
      switch (p.kind) {
        case 'flamingo': {
          this.found.add(p.idx!); p.mesh.visible = false; audio.stunt(); G.fx.confetti(p.pos.x, p.pos.y + 1, p.pos.z);
          const n = this.found.size, total = G.world.flamingos.length;
          P.money += 1000;
          G.big(`🦩 FLAMENCO ${n}/${total}<small>+$1,000</small>`, '#ff6ad5', 2200);
          if (n === total) { G.big('🦩 ¡TODOS LOS FLAMENCOS!<small>Desbloqueado: OVNI en el teléfono · +$100,000</small>', '#39ff88', 5000); P.money += 100000; }
          G.save(); continue;
        }
        case 'cash': P.money += p.value; audio.cash(); G.toast('+' + fmtMoney(p.value), 900); break;
        case 'health': if (P.hp >= P.maxHp) continue; P.hp = P.maxHp; audio.pickup(); G.toast('❤️ Salud al máximo'); break;
        case 'armor': if (P.armor >= 100) continue; P.armor = 100; audio.pickup(); G.toast('🛡️ Chaleco'); break;
        case 'ammo': P.give(p.id!, p.value); audio.pickup(); G.toast('Munición: ' + WMAP[p.id!].name); break;
        case 'weapon': P.give(p.id!, p.value); P.setWeapon(p.id!); audio.pickup(); G.toast(`${WMAP[p.id!].icon} ${WMAP[p.id!].name}`); break;
      }
      if (p.respawn) { p.hidden = p.respawn; p.mesh.visible = false; }
      else { G.scene.remove(p.mesh); this.list.splice(i, 1); }
    }
  }
}
