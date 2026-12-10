import * as THREE from 'three';
import { G, CHEAT_DEFAULTS } from './ctx';
import { World } from './world';
import { Input } from './input';
import { Player } from './player';
import { Peds } from './npc';
import { Traffic } from './traffic';
import { Combat } from './combat';
import { Fx } from './fx';
import { Hud } from './hud';
import { Phone } from './phone';
import { CameraRig } from './camera';
import { Pickups } from './pickups';
import { Jobs } from './jobs';
import { Grass } from './grass';
import { Interiors } from './interiors';
import { resolveContacts, Vehicle, VDEFS } from './vehicle';
import { audio } from './audio';
import { rand, pick } from './util';

const SAVE_KEY = 'neonbay-save';

export function startGame() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui')!;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window && innerWidth < 1100);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.25 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xffa0c0, 150, 650);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 2200);
  Object.assign(G, {
    scene, camera, renderer, actors: [], vehicles: [], wanted: 0, wantedSeen: 99, wantedLose: 0, time: 0, timeScale: 1, timeSpeed: 1 / 30, paused: true,
    gravity: 20, density: { peds: 1, traffic: 1 }, stats: { kills: 0, copsKilled: 0, carsBlown: 0, stunts: 0, bestAir: 0, cheats: 0 }, shadows: true,
  });
  G.cheats = { ...CHEAT_DEFAULTS };
  (window as any).G = G;
  G.world = new World(scene, true, mobile);
  scene.add(camera); // first-person viewmodel hangs off the camera
  const grass = new Grass(scene, mobile);
  G.interiors = new Interiors();
  G.input = new Input(canvas, ui);
  G.cam = new CameraRig(camera);
  G.fx = new Fx(scene); G.fx.setScale(innerHeight);
  G.combat = new Combat(scene);
  G.peds = new Peds();
  G.hud = new Hud(ui);
  G.phone = new Phone(ui);
  G.jobs = new Jobs();
  const start = G.world.places['Playa Neón'];
  G.player = new Player(start.x, start.z);
  G.player.heading = -Math.PI / 2; G.cam.yaw = -Math.PI / 2;
  G.pickups = new Pickups();
  G.traffic = new Traffic();
  G.addWanted = (n: number) => {
    if (G.cheats.neverWanted || !G.player.alive) return;
    const before = Math.ceil(G.wanted - 0.01);
    G.wanted = Math.min(5, G.wanted + n); G.wantedSeen = 0;
    if (Math.ceil(G.wanted - 0.01) > before) audio.beep();
  };
  G.toast = (m, ms) => G.hud.toast(m, ms);
  G.big = (m, c, ms) => G.hud.big(m, c, ms);
  G.save = () => {
    const P = G.player;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ money: P.money, owned: P.owned, ammo: P.ammo, outfit: P.outfit, found: [...G.pickups.found], stats: G.stats, hour: G.world.hour, station: audio.station }));
    } catch { /* storage full or disabled */ }
  };
  load();
  // a few cars right at the start
  new Vehicle(VDEFS.find((d) => d.id === 'sports')!, start.x - 30, start.z + 8, Math.PI / 2, 0xff2b6a);
  new Vehicle(VDEFS.find((d) => d.id === 'bike')!, start.x - 30, start.z - 6, Math.PI / 2);

  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); G.fx.setScale(innerHeight); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { G.save(); audio.ctx?.suspend(); } else audio.ctx?.resume(); });

  let last = performance.now(), saveT = 0, rainT = 0, chaosT = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000); last = now;
    const I = G.input;
    I.poll();
    if (I.hit('phone') && !title.parentElement) G.phone.toggle();
    if (!G.paused) {
      dt *= G.timeScale;
      G.time += dt;
      if (I.hit('camera')) G.cam.cycle();
      if (I.hit('map')) { G.phone.toggle(); G.phone.go('map'); }
      G.player.update(dt);
      G.peds.update(dt);
      for (const v of [...G.vehicles]) v.update(dt);
      resolveContacts(dt);
      G.combat.update(dt);
      G.traffic.update(dt);
      G.pickups.update(dt);
      G.jobs.update(dt);
      G.interiors.update(dt);
      cheatsTick(dt);
      // rain
      if (G.world.rain > 0) {
        rainT += dt * 300 * G.world.rain;
        const c = camera.position;
        while (rainT > 1) { rainT--; G.fx.norm.spawn(c.x + rand(-25, 25), c.y + rand(5, 18), c.z + rand(-25, 25), 0, -28, 0, 0.6, 0.06, 0, RAIN_C, 0.6, 0, 0); }
      }
      if (G.cheats.chaos) { chaosT -= dt; if (chaosT <= 0) { chaosT = rand(0.6, 1.5); const p = G.player.pos; const a = rand(0, 6.28), r = rand(14, 50); const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; G.combat.explode(new THREE.Vector3(x, G.world.groundAt(x, z, 80) + 0.5, z), 7, 120, null); } }
      if (!G.player.vehicle) audio.engine(false, 0);
      audio.siren(G.wanted > 0 ? Math.min(1, G.vehicles.filter((v) => v.siren && v.pos.distanceTo(G.player.pos) < 80).length * 0.5) : 0);
      saveT += dt; if (saveT > 30) { saveT = 0; G.save(); }
      G.input.setMode(G.player.vehicle ? (G.player.vehicle.flies || (G.cheats.flyingCars && !G.player.vehicle.flies) ? 'air' : 'car') : G.cheats.jetpack ? 'foot' : 'foot');
    } else I.setMode('none');
    G.world.update(G.paused ? 0 : dt, G.player.vehicle ? G.player.vehicle.pos : G.player.pos, G.timeSpeed);
    grass.update(G.paused ? 0 : dt, G.player.vehicle ? G.player.vehicle.pos : G.player.pos);
    G.cam.update(G.paused ? 0 : dt);
    G.fx.update(G.paused ? 0 : dt);
    G.hud.update(dt);
    audio.update();
    renderer.render(scene, camera);
    I.endFrame();
  };
  requestAnimationFrame(frame);

  // ---------- title screen ----------
  const title = document.createElement('div'); title.id = 'title';
  title.innerHTML = `<div class="sun"></div><div class="grid"></div>
    <h1><span>NEON BAY</span><em>CHAOS</em></h1>
    <p class="sub">Sandbox de caos ochentero · teléfono con trucos · ragdolls</p>
    <button class="play">▶ JUGAR</button>
    <div class="help">${mobile ? 'Joystick izquierda · desliza a la derecha para mirar · 📱 abre el teléfono de trucos' : 'WASD mover · ratón mirar · clic disparar · F coche · G ragdoll · P teléfono de trucos'}</div>`;
  ui.appendChild(title);
  G.hud.show(false);
  const go = () => {
    audio.init(); audio.setStation(audio.station);
    title.remove(); G.paused = false; G.hud.show(true);
    if (mobile) { G.input.showTouch(true); document.documentElement.requestFullscreen?.().catch(() => {}); (screen.orientation as any)?.lock?.('landscape').catch(() => {}); }
    G.big('BIENVENIDO A NEON BAY<small>Abre el 📱 para trucos, coches y armas</small>', '#00f0ff', 4000);
  };
  title.querySelector('.play')!.addEventListener('click', go);
}

const RAIN_C = new THREE.Color(0xaac8ff);
let rainCarT = 0;
function cheatsTick(dt: number) {
  const C = G.cheats;
  if (C.carRain) {
    rainCarT -= dt;
    if (rainCarT <= 0 && G.vehicles.length < 70) {
      rainCarT = 0.6;
      const p = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
      const d = pick(VDEFS.filter((v) => v.kind === 'car' || v.kind === 'bike'));
      const v = new Vehicle(d, p.x + rand(-30, 30), p.z + rand(-30, 30), rand(0, 6.28));
      v.pos.y += 40; v.airborne = true; v.vel.y = -5; v.tumbleV = rand(-3, 3);
    }
  }
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    if (!s) return;
    const P = G.player;
    P.money = s.money ?? P.money;
    if (s.owned) { P.owned = s.owned; P.ammo = s.ammo ?? P.ammo; }
    if (s.outfit) P.setOutfit(s.outfit);
    if (s.stats) Object.assign(G.stats, s.stats);
    if (typeof s.hour === 'number') G.world.hour = s.hour;
    if (typeof s.station === 'number') audio.setStation(s.station);
    queueMicrotask(() => G.pickups.markFound(s.found ?? []));
  } catch { /* corrupted save */ }
}
