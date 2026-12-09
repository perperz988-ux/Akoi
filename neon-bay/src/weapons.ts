import * as THREE from 'three';

export type WKind = 'melee' | 'gun' | 'rocket' | 'grenade' | 'blaster';
export interface WeaponDef {
  id: string; name: string; icon: string; kind: WKind; dmg: number; rate: number; spread: number; range: number;
  pellets: number; auto: boolean; maxAmmo: number; twoHanded: boolean; force: number; sound: string;
}
const W = (id: string, name: string, icon: string, kind: WKind, dmg: number, rate: number, o: Partial<WeaponDef> = {}): WeaponDef => ({
  id, name, icon, kind, dmg, rate, spread: 0.02, range: 90, pellets: 1, auto: false, maxAmmo: 300, twoHanded: false, force: 4, sound: 'pistol', ...o,
});
export const WEAPONS: WeaponDef[] = [
  W('fists', 'Puños', '👊', 'melee', 14, 3, { range: 1.7, force: 7, maxAmmo: 0 }),
  W('bat', 'Bate', '🏏', 'melee', 34, 2, { range: 2.1, force: 14, maxAmmo: 0 }),
  W('katana', 'Katana', '🗡️', 'melee', 60, 2.4, { range: 2.3, force: 9, maxAmmo: 0 }),
  W('pistol', 'Pistola', '🔫', 'gun', 24, 4, { spread: 0.015, maxAmmo: 200 }),
  W('smg', 'Subfusil', '💥', 'gun', 15, 12, { spread: 0.045, auto: true, maxAmmo: 600, sound: 'smg' }),
  W('shotgun', 'Escopeta', '🧨', 'gun', 13, 1.3, { spread: 0.09, pellets: 8, range: 40, force: 9, twoHanded: true, maxAmmo: 120, sound: 'shotgun' }),
  W('rifle', 'Rifle', '🎯', 'gun', 28, 8, { spread: 0.025, auto: true, twoHanded: true, maxAmmo: 500, sound: 'rifle' }),
  W('sniper', 'Francotirador', '🔭', 'gun', 150, 0.8, { spread: 0, range: 260, twoHanded: true, force: 12, maxAmmo: 60, sound: 'sniper' }),
  W('minigun', 'Minigun', '⚙️', 'gun', 18, 20, { spread: 0.06, auto: true, twoHanded: true, maxAmmo: 3000, force: 5, sound: 'minigun' }),
  W('rocket', 'Lanzacohetes', '🚀', 'rocket', 0, 0.9, { twoHanded: true, maxAmmo: 40, sound: 'rocket' }),
  W('grenade', 'Granadas', '💣', 'grenade', 0, 1.2, { maxAmmo: 40 }),
  W('blaster', 'Ragdoll-matic', '🌀', 'blaster', 5, 1.6, { range: 20, twoHanded: true, maxAmmo: 0, force: 26, sound: 'blaster' }),
];
export const WMAP: Record<string, WeaponDef> = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

const mats: Record<string, THREE.Material> = {};
const m = (c: number, emissive = false) => (mats[c + '' + emissive] ??= emissive ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshLambertMaterial({ color: c }));
function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, c: number, e = false) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m(c, e)); b.position.set(x, y, z); g.add(b); return b;
}
/** Weapon held in the right hand: hand local -Y points along the forearm, +Z is forward when arm is raised. */
export function weaponMesh(id: string): THREE.Object3D | null {
  const g = new THREE.Group();
  // weapon points along -Y of the forearm (which is "forward" when aiming)
  switch (id) {
    case 'fists': return null;
    case 'bat': box(g, 0.07, 0.9, 0.07, 0, -0.4, 0, 0xb07a40); box(g, 0.1, 0.4, 0.1, 0, -0.75, 0, 0xc08a50); g.rotation.x = -1.2; break;
    case 'katana': box(g, 0.04, 0.2, 0.05, 0, 0, 0, 0x222222); box(g, 0.14, 0.03, 0.08, 0, -0.1, 0, 0xffd34a); box(g, 0.015, 0.95, 0.06, 0, -0.6, 0, 0xe8f4ff, true); g.rotation.x = -1.1; break;
    case 'pistol': box(g, 0.07, 0.24, 0.1, 0, -0.1, 0.04, 0x222222); box(g, 0.06, 0.1, 0.14, 0, 0.0, -0.02, 0x333333); break;
    case 'smg': box(g, 0.08, 0.36, 0.12, 0, -0.14, 0.04, 0x2a2a2a); box(g, 0.05, 0.08, 0.2, 0, -0.08, -0.07, 0x111111); break;
    case 'shotgun': box(g, 0.08, 0.8, 0.1, 0, -0.25, 0.05, 0x3a2a1a); box(g, 0.05, 0.55, 0.05, 0, -0.45, 0.1, 0x555555); break;
    case 'rifle': box(g, 0.08, 0.85, 0.11, 0, -0.25, 0.05, 0x2a2a2a); box(g, 0.05, 0.08, 0.22, 0, -0.18, -0.07, 0x5a3a1a); break;
    case 'sniper': box(g, 0.07, 1.1, 0.1, 0, -0.35, 0.05, 0x2a3a2a); box(g, 0.06, 0.3, 0.06, 0, -0.2, 0.12, 0x111111); break;
    case 'minigun': box(g, 0.24, 0.9, 0.24, 0, -0.3, 0.05, 0x444450); box(g, 0.3, 0.25, 0.3, 0, 0.05, 0.05, 0x222228); break;
    case 'rocket': box(g, 0.18, 1.1, 0.18, 0, -0.25, 0.12, 0x3a6a3a); box(g, 0.22, 0.12, 0.22, 0, -0.8, 0.12, 0x2a4a2a); break;
    case 'grenade': box(g, 0.12, 0.14, 0.12, 0, -0.05, 0, 0x3a5a2a); break;
    case 'blaster': box(g, 0.16, 0.6, 0.16, 0, -0.2, 0.06, 0x9d4dff); box(g, 0.26, 0.1, 0.26, 0, -0.5, 0.06, 0x00f0ff, true); box(g, 0.1, 0.1, 0.1, 0, 0, 0.06, 0xff2bd6, true); break;
  }
  g.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
  return g;
}
