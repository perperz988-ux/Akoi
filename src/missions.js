import * as THREE from 'three';
import { Car, Boat, steerTo } from './vehicles.js';
import { heightAt } from './terrain.js';
import { waveHeight } from './water.js';

// ------------------------------------------------------------------ world markers (glowing beacons)
const beamMat = (c) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uColor: { value: new THREE.Color(c) }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 uColor; uniform float uTime; varying vec2 vUv; void main(){ float a = (1.0 - vUv.y) * (0.55 + 0.45 * sin(vUv.y * 20.0 - uTime * 4.0)); gl_FragColor = vec4(uColor * a, a); }',
});
class Marker {
  constructor(scene, x, z, { color = 0xffd23a, r = 3, y = null, h = 14 } = {}) {
    this.x = x; this.z = z; this.r = r; this.color = '#' + new THREE.Color(color).getHexString();
    this.g = new THREE.Group();
    this.mat = beamMat(color);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32, 1, true), this.mat); cyl.position.y = h / 2; this.g.add(cyl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.9, r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false })); ring.position.y = 0.06; this.g.add(ring);
    this.g.position.set(x, y ?? Math.max(0, heightAt(x, z)), z);
    scene.add(this.g);
  }
  update(t) { this.mat.uniforms.uTime.value = t; }
  dispose() { this.g.removeFromParent(); }
}

// ------------------------------------------------------------------ mission definitions
// Each mission: start {x,z} (where the yellow square is), title, giver, and steps (functions run in order).
export function missionDefs(game) {
  const P = game.world.poi;
  return [
    {
      id: 'm1', title: 'Volver a casa', giver: 'Marisol', start: P.villaSpawn, auto: true,
      intro: ['Marisol', 'Dante… ¿de verdad eres tú? Ocho años. Me dijeron que tu tío Néstor te dejó la villa del cayo.'],
      steps: [
        (m) => m.goTo(P.villaDock.x, P.villaDock.z, 'Baja al <b>muelle</b> de tu villa', { r: 3 }),
        (m) => { m.say('Marisol', 'La lancha de Néstor sigue ahí. Ven al puerto de Isla Brava, tenemos que hablar.'); return m.enterVehicle(m.ownBoat, 'Sube a la <b>lancha</b>'); },
        (m) => m.goTo(P.marinaBoat.x, P.marinaBoat.z, 'Navega hasta el <b>puerto</b> de Isla Brava', { r: 9, vehicle: true }),
        (m) => m.goTo(P.bar.x, P.bar.z, 'Ve al bar <b>La Ola</b> en la playa este', { r: 4, onFoot: false }),
        (m) => m.talk([['Marisol', 'Mírate… sigues igual de terco.'], ['Dante', 'Necesito trabajo, Mari. Y saber quién manda ahora en los cayos.'], ['Marisol', 'Los Tiburones. Y detrás, Vicente Sola, el del yate. Habla con Tito en su taller.']]),
      ],
      reward: 500,
    },
    {
      id: 'm2', title: 'Las llaves de Tito', giver: 'Tito', start: P.garageDoor,
      intro: ['Tito', '¡Dante, hermano! Un cliente quiere el deportivo rojo que está aparcado frente al Hotel Flamenco. Tráemelo sin rasguños.'],
      steps: [
        (m) => { m.target = m.spawnCar(10, -52, Math.PI / 2, 0xc8102e); m.target.blip = '#ffd23a'; return m.enterVehicle(m.target, 'Roba el <b>deportivo rojo</b> del Hotel Flamenco'); },
        (m) => { game.npcs.setWanted(1, '¡Ha saltado la alarma!'); m.say('Tito', '¡La alarma! Pierde a la poli antes de venir, no quiero problemas.'); return m.loseCops(); },
        (m) => m.goTo(P.garageDoor.x, P.garageDoor.z + 4, 'Lleva el coche al <b>Taller Tito</b>', { r: 4, vehicle: m.target }),
        (m) => { game.player.leaveVehicle(true); return m.talk([['Tito', 'Precioso. Toma tu parte. Si buscas algo más gordo, Marisol sabe de una tienda que blanquea dinero de los Tiburones.']]); },
      ],
      fail: (m) => m.target && m.target.dead ? 'El coche ha quedado destrozado' : null,
      reward: 1500,
    },
    {
      id: 'm3', title: 'La tienda de la esquina', giver: 'Marisol', start: { x: P.bar.x - 4, z: P.bar.z + 3 },
      intro: ['Marisol', 'El Mini Super Sol es la lavandería de los Tiburones. La caja fuerte está llena los viernes. Hoy es viernes.'],
      steps: [
        (m) => m.goTo(P.storeDoor.x - 3, P.storeDoor.z, 'Ve al <b>Mini Super Sol</b>', { r: 3.5, onFoot: true }),
        (m) => { m.clerk = game.npcs.add('civ', P.storeDoor.x - 0.8, P.storeDoor.z + 5, { name: 'Cajero' }); m.clerk.char.group.visible = true; m.clerk.state = 'still'; m.clerk.marked = true; return m.holdAim(m.clerk, 4, 'Apunta al <b>cajero</b> para que vacíe la caja'); },
        (m) => { game.player.money += 2500; game.audio.cash(); m.clerk.state = 'flee'; game.npcs.setWanted(2, '¡Atraco denunciado!'); m.say('Dante', 'Hora de largarse.'); return m.loseCops(); },
        (m) => m.goTo(P.bar.x, P.bar.z, 'Vuelve a <b>La Ola</b>', { r: 4 }),
        (m) => m.talk([['Marisol', 'Dos mil quinientos. No está mal para empezar.'], ['Marisol', 'Los Tiburones ya saben tu nombre. Te van a buscar.']]),
      ],
      reward: 500,
    },
    {
      id: 'm4', title: 'Persecución en el agua', giver: 'Marisol', start: P.marinaLand,
      intro: ['Marisol', '¡Dante! Los Tiburones se llevan la lancha de mi primo con la mercancía. ¡Van hacia Hueso Negro! Toma, vas a necesitar esto.'],
      steps: [
        (m) => { game.player.give('rifle', 180); game.hud.toast('Nuevo arma: Rifle de asalto (botón ARMA)'); return m.enterAnyBoat('Sube a una <b>lancha</b> del puerto'); },
        (m) => {
          const b = (m.enemy = m.spawnBoat(P.marina.x + 40, -470, Math.PI, 0x8a1010)); b.team = 'enemy'; b.blip = '#ff3030'; b.maxHealth = b.health = 450;
          const d = game.npcs.add('gang', b.x, b.z, { weapon: 'pistol' }); d.vehicle = b; d.seat = b.seatOffset(); d.pilot = true; d.aggro = true;
          const s = game.npcs.add('gang', b.x, b.z, { weapon: 'rifle' }); s.vehicle = b; s.seat = new THREE.Vector3(0, 0.3, -b.L * 0.4); s.aggro = true; m.crew = [d, s];
          b.route = [[-120, -470], [-420, -330], [-560, -60], [-560, 160], [P.compoundDock.x + 8, P.compoundDock.z]]; b.ri = 0;
          m.say('Marisol', '¡Ahí van! ¡Dispárales o embístelos antes de que lleguen al cayo!');
          return m.destroy(b, '<b>Destruye</b> la lancha de los Tiburones', { escape: true });
        },
        (m) => m.talk([['Marisol', '¡Sí! Esa mercancía ya no la verá nadie. Pásate por tu villa, tengo otro encargo.']]),
      ],
      reward: 3000,
    },
    {
      id: 'm5', title: 'Contrabando en el arrecife', giver: 'Marisol', start: P.villaDock,
      intro: ['Marisol', 'Un avión de Sola soltó paquetes en el agua alrededor de los cayos. Recógelos antes que sus hombres. Tienes cinco minutos.'],
      steps: [
        (m) => m.enterAnyBoat('Sube a tu <b>lancha</b>', m.ownBoat),
        (m) => m.collect([[380, 300], [140, 470], [-160, 470], [-430, 120]], 300, 'Recoge los <b>paquetes</b> flotantes'),
        (m) => m.goTo(P.villaDock.x - 6, P.villaDock.z, 'Vuelve al <b>muelle de tu villa</b>', { r: 10, vehicle: true }),
        (m) => m.talk([['Marisol', 'Cuatro paquetes… Esto es dinero de Sola. Ya no hay vuelta atrás, Dante.']]),
      ],
      reward: 4000,
    },
    {
      id: 'm6', title: 'Hueso Negro', giver: 'Marisol', start: { x: P.bar.x - 4, z: P.bar.z + 3 },
      intro: ['Marisol', 'El Barracuda guarda el libro de cuentas de Sola en su almacén de Hueso Negro. Con ese libro tenemos a Sola cogido.'],
      steps: [
        (m) => { game.player.armor = 100; game.player.ammo.rifle += 120; game.player.ammo.pistol += 60; game.hud.toast('Chaleco antibalas y munición'); return m.goTo(P.compoundDock.x, P.compoundDock.z, 'Ve al almacén de <b>Hueso Negro</b>', { r: 12, near: { x: P.compound.x, z: P.compound.z, r: 75 } }); },
        (m) => { m.gang = P.gangSpots.map((s, i) => { const n = game.npcs.add('gang', s.x, s.z, { weapon: i % 3 === 0 ? 'rifle' : 'pistol', name: i === 5 ? 'El Barracuda' : '' }); if (i === 5) { n.hp = 220; n.marked = true; } return n; }); game.missionNoCops = true; game.missions.combat = true; return m.killAll(() => m.gang, 'Elimina a <b>Los Tiburones</b>'); },
        (m) => m.holdAt(P.ledger.x, P.ledger.z, 2, 'Coge el <b>libro de cuentas</b>', 'Coger libro'),
        (m) => { game.missions.combat = false; game.missionNoCops = false; return m.talk([['Dante', 'Mari, lo tengo. Nombres, cifras… y la combinación de la caja del yate.'], ['Marisol', 'Entonces esta noche vamos a por la Reina del Mar.']]); },
      ],
      cleanup: () => { game.missionNoCops = false; game.missions.combat = false; },
      reward: 6000,
    },
    {
      id: 'm7', title: 'La Reina del Mar', giver: 'Marisol', start: P.villaDock,
      intro: ['Marisol', 'El yate de Sola está fondeado junto a Cayo Perla. Siete guardias. La caja está en el salón. Entra por la plataforma de popa.'],
      steps: [
        (m) => { if (game.atm.hour > 5 && game.atm.hour < 20) game.atm.hour = 21; return m.goTo(game.world.poi.yachtStern.x - 2, game.world.poi.yachtStern.z, 'Llega a la <b>popa del yate</b>', { r: 7, near: { x: game.world.poi.yacht.x, z: game.world.poi.yacht.z, r: 40 } }); },
        (m) => { const Y = game.world.poi; m.guards = Y.yachtGuards.map((s, i) => game.npcs.add('guard', s.x, s.z, { y: s.y, weapon: i % 2 ? 'rifle' : 'pistol' })); game.missionNoCops = true; game.missions.combat = true; return m.killAll(() => m.guards, 'Neutraliza a los <b>guardias</b> del yate'); },
        (m) => m.holdAt(game.world.poi.yachtVault.x, game.world.poi.yachtVault.z, 5, 'Abre la <b>caja fuerte</b> del salón', 'Abrir caja', game.world.poi.yachtDeckY),
        (m) => { game.player.money += 50000; game.audio.cash(); game.missionNoCops = false; game.missions.combat = false; game.npcs.setWanted(4, '¡Sola ha llamado a la Guardia Costera!'); m.say('Marisol', '¡Cincuenta mil! ¡Sal de ahí, viene la Guardia Costera!'); return m.goTo(P.villaDock.x, P.villaDock.z, 'Escapa y vuelve a tu <b>villa</b>', { r: 10 }); },
        (m) => m.loseCops(),
        (m) => m.talk([['Marisol', 'Lo hicimos… Sola está acabado y el libro va directo a la fiscalía.'], ['Dante', 'Los cayos son nuestros, Mari.'], ['Marisol', 'Bienvenido a casa, Dante Reyes.']]),
      ],
      cleanup: () => { game.missionNoCops = false; game.missions.combat = false; },
      reward: 0, final: true,
    },
  ];
}

// ------------------------------------------------------------------ mission runtime
class Run {
  constructor(sys, def) { this.sys = sys; this.g = sys.game; this.def = def; this.step = -1; this.cur = null; this.spawned = []; }
  get ownBoat() { return this.g.ownBoat; }
  next() {
    this.step++;
    this.clearMarkers();
    if (this.step >= this.def.steps.length) return this.sys.complete(this);
    this.cur = this.def.steps[this.step](this);
  }
  clearMarkers() { for (const mk of this.sys.markers) mk.dispose(); this.sys.markers.length = 0; this.g.hud.timer.textContent = ''; this.g.hud.prog.textContent = ''; }
  marker(x, z, o) { const mk = new Marker(this.g.scene, x, z, o); this.sys.markers.push(mk); return mk; }
  say(who, t, d = 5) { this.g.hud.subtitle(who, t, d); }
  spawnCar(x, z, yaw, color) { const c = new Car(this.g, { color }); c.place(x, z, yaw); this.g.addVehicle(c); this.spawned.push(c); return c; }
  spawnBoat(x, z, yaw, color) { const b = new Boat(this.g, { color }); b.place(x, z, yaw); this.g.addVehicle(b); this.spawned.push(b); return b; }
  // ---- step builders: each returns an update(dt) → true when done (or a string = fail reason)
  goTo(x, z, text, { r = 4, vehicle = null, onFoot = false, near = null } = {}) {
    this.g.hud.objective(text); this.marker(x, z, { r, y: Math.max(0, this.g.col.ground(x, z, 50)) });
    return () => {
      const p = this.g.player;
      if (vehicle === true && !p.vehicle) return false;
      if (vehicle && vehicle !== true && p.vehicle !== vehicle) { this.g.hud.objective('Vuelve al <b>vehículo</b>'); return false; }
      if (onFoot && p.vehicle) return false;
      this.g.hud.objective(text);
      const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
      if (near && Math.hypot(px - near.x, pz - near.z) < near.r) return true;
      return Math.hypot(px - x, pz - z) < r + (p.vehicle ? 2 : 0);
    };
  }
  enterVehicle(v, text) { this.g.hud.objective(text); v.blip = '#4ac0ff'; return () => { if (v.dead) return 'El vehículo ha sido destruido'; if (this.g.player.vehicle === v) { v.blip = null; return true; } return false; }; }
  enterAnyBoat(text, hint) { this.g.hud.objective(text); if (hint) hint.blip = '#4ac0ff'; return () => { if (this.g.player.vehicle?.kind === 'boat') { if (hint) hint.blip = null; return true; } return false; }; }
  loseCops() {
    let first = true;
    return () => {
      if (first) { first = false; if (this.g.npcs.wanted === 0) return true; }
      this.g.hud.objective('Pierde a la <b>policía</b>');
      return this.g.npcs.wanted === 0;
    };
  }
  talk(lines) {
    let i = -1, t = 0; this.g.hud.objective('');
    return (dt) => { t -= dt; if (t <= 0) { i++; if (i >= lines.length) return true; this.say(lines[i][0], lines[i][1], 4.2); t = 4.2; } return false; };
  }
  holdAim(npc, secs, text) {
    this.g.hud.objective(text); let t = 0;
    return (dt) => {
      if (npc.dead) return 'El cajero ha muerto: la caja se ha bloqueado';
      const p = this.g.player;
      if (npc.state === 'still') { npc.char.pose = 'normal'; }
      const d = Math.hypot(npc.x - p.x, npc.z - p.z);
      const aimingAt = (this.g.input.aiming) && d < 15 && p.weapon !== 'fists';
      if (aimingAt) { const dir = this.g.cam.aimDirection(); const to = new THREE.Vector3(npc.x - p.x, 0, npc.z - p.z).normalize(); if (dir.x * to.x + dir.z * to.z > 0.85) { t += dt; npc.char.pose = 'normal'; } }
      this.g.hud.prog.textContent = t > 0 ? `Vaciando la caja… ${Math.min(100, Math.round(t / secs * 100))}%` : '';
      return t >= secs;
    };
  }
  holdAt(x, z, secs, text, label, y = null) {
    this.g.hud.objective(text); this.marker(x, z, { r: 1.2, h: 3, y: y ?? this.g.col.ground(x, z, 50) }); let t = 0;
    this.sys.actionHere = { x, z, label };
    return (dt) => {
      const p = this.g.player; const near = Math.hypot(p.x - x, p.z - z) < 2.2 && !p.vehicle;
      if (near && this.g.input.held.action) t += dt; else t = Math.max(0, t - dt * 0.5);
      this.g.hud.prog.textContent = t > 0 ? `${label}… ${Math.min(100, Math.round(t / secs * 100))}%` : near ? `Mantén USAR (E)` : '';
      if (t >= secs) { this.sys.actionHere = null; return true; }
      return false;
    };
  }
  killAll(listFn, text) {
    return () => { const l = listFn(); const left = l.filter((n) => !n.dead).length; this.g.hud.objective(`${text} (${left})`); for (const n of l) n.marked = !n.dead; return left === 0; };
  }
  destroy(b, text, { escape = false } = {}) {
    this.g.hud.objective(text);
    return (dt) => {
      if (b.dead) { b.blip = null; return true; }
      // enemy boat follows its route
      const wp = b.route[b.ri];
      if (wp) { const d = steerTo(b, wp[0], wp[1], 20, dt); if (d < 25) b.ri++; }
      else if (escape) return 'Han llegado a Hueso Negro con la mercancía';
      const p = this.g.player; const dd = Math.hypot(b.x - p.x, b.z - p.z);
      if (dd > 500) return 'Los has perdido de vista';
      this.g.hud.prog.textContent = `Distancia: ${Math.round(dd)} m · Casco: ${Math.max(0, Math.round(b.health / b.maxHealth * 100))}%`;
      return false;
    };
  }
  collect(points, secs, text) {
    const g = this.g; let left = secs; const pk = [];
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.8 }); const strap = new THREE.MeshStandardMaterial({ color: 0x222222 });
    for (const [x, z] of points) {
      const m = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.9), mat); b.castShadow = true; m.add(b);
      const s = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 0.12), strap); m.add(s); m.position.set(x, 0, z); g.scene.add(m);
      pk.push({ m, x, z, got: false, mk: this.marker(x, z, { r: 4, y: 0, h: 30, color: 0x4ac0ff }) });
    }
    this.pk = pk; let harass = false;
    return (dt) => {
      left -= dt; g.hud.timer.textContent = `${Math.floor(Math.max(0, left) / 60)}:${String(Math.floor(Math.max(0, left) % 60)).padStart(2, '0')}`;
      if (left <= 0) return 'Se acabó el tiempo';
      const p = g.player; const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
      for (const k of pk) {
        if (k.got) continue;
        k.m.position.y = waveHeight(k.x, k.z, g.ocean.time) + 0.15; k.m.rotation.y += dt * 0.3; k.m.rotation.z = Math.sin(g.time * 1.3 + k.x) * 0.15;
        if (Math.hypot(px - k.x, pz - k.z) < 6) { k.got = true; k.m.removeFromParent(); k.mk.dispose(); this.sys.markers.splice(this.sys.markers.indexOf(k.mk), 1); g.audio.cash(); g.hud.toast('Paquete recogido'); }
      }
      const got = pk.filter((k) => k.got).length;
      g.hud.objective(`${text} (${got}/${pk.length})`);
      if (got >= 2 && !harass) {
        harass = true; this.say('Marisol', '¡Cuidado! Lanchas de los Tiburones van a por ti.');
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * 6.28, bx = px + Math.sin(a) * 160, bz = pz + Math.cos(a) * 160;
          if (heightAt(bx, bz) > -3) continue;
          const b = this.spawnBoat(bx, bz, a + Math.PI, 0x8a1010); b.team = 'enemy'; b.blip = '#ff3030';
          const d = g.npcs.add('gang', bx, bz, { weapon: 'pistol' }); d.vehicle = b; d.seat = b.seatOffset(); d.pilot = true; d.aggro = true;
          const s = g.npcs.add('gang', bx, bz, { weapon: 'rifle' }); s.vehicle = b; s.seat = new THREE.Vector3(0, 0.3, -b.L * 0.4); s.aggro = true; b.crew = [d, s];
          b.hunter = true;
        }
      }
      return got === pk.length;
    };
  }
  updateHunters(dt) {
    const g = this.g, p = g.player; const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
    for (const v of this.spawned) if (v.hunter && !v.dead) { const pil = v.crew[0]; if (pil.dead) { v.ctl.throttle = 0; continue; } const tx = px + Math.sin(g.time * 0.5) * 25, tz = pz + Math.cos(g.time * 0.5) * 25; steerTo(v, tx, tz, 22, dt); }
  }
  cleanup() {
    this.clearMarkers(); this.def.cleanup?.();
    for (const k of this.pk || []) k.m.removeFromParent();
    for (const v of this.spawned) if (v !== this.g.player.vehicle) { this.g.removeVehicle(v); for (const c of v.crew || []) this.g.npcs.remove(c); }
    for (const l of [this.gang, this.guards]) for (const n of l || []) this.g.npcs.remove(n);
    if (this.clerk) this.g.npcs.remove(this.clerk);
    this.sys.actionHere = null;
  }
}

export class Missions {
  constructor(game) { this.game = game; this.defs = missionDefs(game); this.done = 0; this.active = null; this.markers = []; this.combat = false; this.actionHere = null; this.startMk = null; }
  available() { if (this.active || this.done >= this.defs.length) return []; const d = this.defs[this.done]; return [{ x: d.start.x, z: d.start.z, title: d.title }]; }
  start(i = this.done) {
    const def = this.defs[i]; if (!def) return;
    this.startMk?.dispose(); this.startMk = null;
    const run = (this.active = new Run(this, def));
    this.game.hud.bigBanner(def.title, `Misión ${i + 1} de ${this.defs.length}`, '#ffd23a', 3);
    if (def.intro) run.say(def.intro[0], def.intro[1], 6);
    run.next();
  }
  complete(run) {
    const g = this.game; run.cleanup(); this.active = null;
    g.player.money += run.def.reward; this.done++;
    g.audio.mission(true);
    if (run.def.final) { g.hud.bigBanner('FIN', 'Gracias por jugar ISLA BRAVA · Mundo libre desbloqueado', '#ffd23a', 8); }
    else g.hud.bigBanner('¡MISIÓN COMPLETADA!', run.def.reward ? `+$${run.def.reward.toLocaleString('es')}` : '', '#ffd23a', 4);
    g.hud.objective(''); g.save();
  }
  fail(reason) {
    const g = this.game, run = this.active; if (!run) return;
    run.cleanup(); this.active = null; g.audio.mission(false);
    g.hud.bigBanner('MISIÓN FALLIDA', reason || '', '#ff4040', 4); g.hud.objective('');
  }
  contextAction() {
    const p = this.game.player; if (p.vehicle || !p.alive) return null;
    if (this.actionHere) { const a = this.actionHere; if (Math.hypot(p.x - a.x, p.z - a.z) < 2.2) return { label: a.label, hold: true }; }
    if (!this.active) for (const s of this.available()) if (Math.hypot(p.x - s.x, p.z - s.z) < 3) return { label: 'Misión: ' + s.title, run: () => this.start() };
    return null;
  }
  update(dt) {
    const g = this.game;
    for (const m of this.markers) m.update(g.time);
    // start marker for the next mission
    const av = this.available()[0];
    if (av && !this.startMk) this.startMk = new Marker(g.scene, av.x, av.z, { r: 1.5, h: 4, y: g.col.ground(av.x, av.z, 60) });
    if (!av && this.startMk) { this.startMk.dispose(); this.startMk = null; }
    this.startMk?.update(g.time);
    const run = this.active; if (!run || !run.cur) return;
    if (!g.player.alive) return;
    const f = run.def.fail?.(run); if (f) return this.fail(f);
    run.updateHunters(dt);
    const r = run.cur(dt);
    if (typeof r === 'string') this.fail(r);
    else if (r) run.next();
  }
}
