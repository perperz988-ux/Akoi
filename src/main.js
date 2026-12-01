import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { buildHeightGrid, buildTerrain, buildDepthTexture, buildMapImage, ISLANDS } from './terrain.js';
import { Collision } from './collision.js';
import { World } from './world.js';
import { Atmosphere } from './sky.js';
import { Ocean } from './water.js';
import { Fx } from './fx.js';
import { Player } from './player.js';
import { retargetClips } from './character.js';
import { CameraRig } from './camera.js';
import { Input } from './input.js';
import { NpcSystem, Ambient } from './npcs.js';
import { Car, Boat } from './vehicles.js';
import { Missions } from './missions.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { rng } from './noise.js';

const QUALITY = {
  BAJA: { name: 'BAJA', pr: 0.7, shadows: false, shadowMap: 512, bloom: false, msaa: 0, waterSeg: 96, envMap: true, civilians: 5 },
  MEDIA: { name: 'MEDIA', pr: 1.0, shadows: true, shadowMap: 1024, bloom: true, msaa: 0, waterSeg: 160, envMap: true, civilians: 9 },
  ALTA: { name: 'ALTA', pr: 1.5, shadows: true, shadowMap: 2048, bloom: true, msaa: 4, waterSeg: 256, envMap: true, civilians: 14 },
};

// cinematic grade: contrast, saturation, warm highlights / teal shadows, vignette, film grain
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.32 }, uSat: { value: 1.12 }, uRed: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uVig; uniform float uSat; uniform float uRed; varying vec2 vUv;
  float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float l = dot(c, vec3(0.299,0.587,0.114));
    c = mix(vec3(l), c, uSat);
    c = (c - 0.5) * 1.06 + 0.5;
    c += vec3(0.025, 0.012, -0.02) * smoothstep(0.4, 1.0, l) + vec3(-0.015, 0.008, 0.025) * (1.0 - smoothstep(0.0, 0.4, l));
    vec2 d = vUv - 0.5; float v = 1.0 - dot(d, d) * uVig * 2.2; c *= v;
    c = mix(c, vec3(l * 0.9, l * 0.2, l * 0.2), uRed);
    c += (rnd(vUv * 917.0) - 0.5) * 0.025;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`,
};

class Game {
  constructor() {
    this.canvas = document.getElementById('c'); this.ui = document.getElementById('ui');
    this.time = 0; this.paused = true; this.state = 'loading'; this.vehicles = []; this.difficulty = 1; this.god = false;
    this.missionNoCops = false;
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.qName = localStorage.getItem('ib_quality') || (mobile ? 'MEDIA' : 'ALTA');
    this.q = QUALITY[this.qName] || QUALITY.MEDIA;
    this.islands = ISLANDS;
  }

  async init() {
    this.hud = new Hud(this, this.ui);
    const step = (f, t) => { this.hud.setLoading(f, t); return new Promise((r) => setTimeout(r, 16)); };
    await step(0.02, 'Cargando modelos…');
    this.assets = await this.loadAssets((f) => this.hud.setLoading(0.02 + f * 0.5, 'Cargando modelos…'));
    await step(0.55, 'Generando islas…');
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.6; r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = this.q.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    buildHeightGrid();
    await step(0.62, 'Modelando el terreno…');
    buildTerrain(this.scene);
    this.col = new Collision();
    await step(0.7, 'Construyendo el pueblo, el puerto y la villa…');
    this.world = new World(this.scene, this.col, this.q);
    await step(0.8, 'Llenando el océano…');
    this.atm = new Atmosphere(this.scene, r, this.q);
    this.ocean = new Ocean(this.scene, this.assets.waterNormals, buildDepthTexture(512), this.q);
    this.mapImage = buildMapImage(1024);
    this.fx = new Fx(this.scene);
    this.input = new Input(this.canvas, this.ui);
    this.cam = new CameraRig(this);
    this.audio = new Audio(this);
    this.player = new Player(this);
    this.npcs = new NpcSystem(this);
    this.ambient = new Ambient(this);
    await step(0.88, 'Aparcando coches y lanchas…');
    this.spawnVehicles();
    this.missions = new Missions(this);
    this.setupComposer();
    addEventListener('resize', () => this.resize()); this.resize();
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') { this.save(); this.pause(true); } });
    this.nativeSetup();
    await step(0.95, 'Compilando shaders…');
    // warm-up: render once from the title camera so shader compilation happens behind the loading screen
    this.atm.hour = 17.55; this.atm.update(0, new THREE.Vector3(560, 0, 430)); this.atm.bakeEnv();
    this.titleCam(0); r.compile(this.scene, this.cam.camera); this.render(0.016);
    this.hud.setLoading(1, 'Listo'); this.hud.hideLoading();
    this.showTitle();
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
    window.game = this;
  }

  async loadAssets(progress) {
    const gl = new GLTFLoader(), tl = new THREE.TextureLoader(); const A = {};
    const list = [['man', 'assets/Man.glb'], ['soldier', 'assets/Soldier.glb'], ['michelle', 'assets/Michelle.glb'], ['flamingo', 'assets/Flamingo.glb'], ['parrot', 'assets/Parrot.glb']];
    let done = 0; const tot = list.length + 1;
    await Promise.all([
      ...list.map(([k, u]) => gl.loadAsync(u).then((g) => { A[k] = g; progress(++done / tot); })),
      tl.loadAsync('assets/waternormals.jpg').then((t) => { A.waterNormals = t; progress(++done / tot); }),
    ]);
    A.human = { scene: A.man.scene, animations: retargetClips(A.soldier.animations) };
    return A;
  }

  setupComposer() {
    const r = this.renderer, q = this.q;
    r.shadowMap.enabled = q.shadows;
    this.composer?.dispose();
    const size = r.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.cam.camera));
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.2, 0.4, 1.05); this.composer.addPass(this.bloom); }
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader); this.composer.addPass(this.grade);
  }
  resize() {
    const pr = Math.min(window.devicePixelRatio || 1, this.q.pr);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer?.setPixelRatio(pr); this.composer?.setSize(innerWidth, innerHeight);
    this.cam.resize();
  }
  setQuality(name) {
    this.qName = name; this.q = QUALITY[name]; localStorage.setItem('ib_quality', name);
    this.atm.q = this.q; this.atm.sun.castShadow = this.q.shadows; this.atm.sun.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
    this.atm.sun.shadow.map?.dispose(); this.atm.sun.shadow.map = null;
    this.setupComposer(); this.resize();
    this.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
  }
  async nativeSetup() {
    try {
      if (window.Capacitor?.isNativePlatform?.()) {
        const app = await import('@capacitor/app');
        app.App.addListener('backButton', () => { if (this.state === 'play') { if (this.hud.mapOpen) this.hud.toggleMap(false); else this.pause(!this.paused); } });
        const so = await import('@capacitor/screen-orientation'); so.ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => {});
      }
    } catch { /* web */ }
  }

  // ------------------------------------------------------------------ world population
  spawnVehicles() {
    const P = this.world.poi, r = rng(99);
    const own = new Boat(this, { color: 0x0e4a7a, length: 10 }); own.place(P.villaBoat.x, P.villaBoat.z, P.villaBoat.yaw); own.owned = true; this.addVehicle(own); this.ownBoat = own;
    const boatCols = [0xc0392b, 0x16a085, 0x2c3e50, 0xe67e22, 0x8e44ad];
    for (const s of this.world.boatSpots) if (r() < 0.55) { const b = new Boat(this, { color: boatCols[Math.floor(r() * boatCols.length)], length: 8 + r() * 3 }); b.place(s.x, s.z, s.yaw); this.addVehicle(b); }
    const carCols = [0xf2f2f2, 0x1a1a1a, 0x2a4a8a, 0xb8b8b8, 0x8a1a1a, 0x2a6a4a, 0xe8c040, 0x5a2a6a];
    for (const s of this.world.carSpots) { if (!s.police && r() < 0.35) continue; const c = new Car(this, { color: carCols[Math.floor(r() * carCols.length)], police: !!s.police }); c.place(s.x, s.z, s.yaw); if (s.police) c.team = 'cop-parked'; this.addVehicle(c); }
    // a car for Dante at the marina promenade
    const mine = new Car(this, { color: 0xff6a00 }); mine.place(P.marinaLand.x + 8, P.marinaLand.z + 10, Math.PI / 2); this.addVehicle(mine);
    const b2 = new Boat(this, { color: 0x6a1010 }); b2.place(P.compoundBoat.x, P.compoundBoat.z, P.compoundBoat.yaw); this.addVehicle(b2);
  }
  addVehicle(v) { if (!this.vehicles.includes(v)) this.vehicles.push(v); }
  removeVehicle(v) { if (this.player.vehicle === v) this.player.leaveVehicle(true); v.dispose(); this.vehicles = this.vehicles.filter((x) => x !== v); }

  /** Circle-vs-circle contacts between vehicles (and the player on foot vs vehicles). */
  vehicleContacts() {
    const V = this.vehicles, p = this.player;
    const rad = (v) => (v.kind === 'boat' ? v.Bm * 0.55 : 1.15);
    const pts = (v) => { const f = v.forward, o = v.kind === 'boat' ? v.L * 0.3 : 1.3; return [[v.x + f.x * o, v.z + f.z * o], [v.x, v.z], [v.x - f.x * o, v.z - f.z * o]]; };
    for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) {
      const a = V[i], b = V[j];
      if (a.kind !== b.kind || Math.abs(a.x - b.x) > 14 || Math.abs(a.z - b.z) > 14) continue;
      const ra = rad(a), rb = rad(b);
      for (const [ax, az] of pts(a)) for (const [bx, bz] of pts(b)) {
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), m = ra + rb;
        if (d >= m || d < 1e-4) continue;
        const push = (m - d) / 2, nx = dx / d, nz = dz / d;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const rel = (a.vel.x - b.vel.x) * nx + (a.vel.y - b.vel.y) * nz;
        if (rel > 0) {
          const imp = rel * 0.6;
          a.vel.x -= nx * imp; a.vel.y -= nz * imp; b.vel.x += nx * imp; b.vel.y += nz * imp;
          if (rel > 7) { a.damage(rel * 0.8, a.driver === p ? 'player' : 'npc'); b.damage(rel * 0.8, a.driver === p || b.driver === p ? 'player' : 'npc'); this.audio.crash(a.pos, rel); if (a.driver === p || b.driver === p) this.cam.shake(Math.min(1, rel / 20)); }
        }
      }
    }
    if (!p.vehicle && p.alive) for (const v of V) {
      if (Math.abs(v.x - p.x) > 10 || Math.abs(v.z - p.z) > 10 || p.y > v.y + 1.2) continue;
      for (const [x, z] of pts(v)) {
        const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), m = rad(v) + 0.35;
        if (d < m && d > 1e-4) {
          p.x = x + dx / d * m; p.z = z + dz / d * m;
          const sp = Math.hypot(v.vel.x, v.vel.y); if (sp > 6) { p.hurt(sp * 2.2); p.vx += v.vel.x * 0.6; p.vz += v.vel.y * 0.6; p.vy = 3; }
        }
      }
    }
  }

  // ------------------------------------------------------------------ events
  onNpcKilled(n, byPlayer) {
    if (!byPlayer) return;
    if (n.team === 'civ') this.npcs.crime(2, 'Homicidio denunciado');
    if (n.team === 'cop') this.npcs.crime(3, 'Agente abatido');
    if (n.team === 'gang' || n.team === 'guard') { this.player.money += 50; if (Math.random() < 0.5) this.player.ammo[this.player.owned.has('rifle') ? 'rifle' : 'pistol'] += 12; }
  }
  onPlayerShot(at) {
    let civNear = false;
    for (const n of this.npcs.list) if (n.team === 'civ' && !n.dead && n.state !== 'still' && Math.hypot(n.x - this.player.x, n.z - this.player.z) < 45) { n.state = 'flee'; civNear = true; }
    for (const n of this.npcs.list) if ((n.team === 'gang' || n.team === 'guard') && !n.dead && !n.aggro && Math.hypot(n.x - this.player.x, n.z - this.player.z) < 50) { n.aggro = true; n.fireT = 0.8 + Math.random(); }
    const copNear = this.npcs.list.some((n) => n.team === 'cop' && !n.dead && Math.hypot(n.x - this.player.x, n.z - this.player.z) < 60);
    if (civNear || copNear) this.npcs.crime(1, 'Disparos denunciados');
    void at;
  }
  onExplosion(p, radius, dmg, src, self) {
    for (const n of this.npcs.list) { const d = Math.hypot(n.x - p.x, n.z - p.z); if (d < radius) n.damage(dmg * (1 - d / radius), src === 'player'); }
    for (const v of this.vehicles) { if (v === self) continue; const d = Math.hypot(v.x - p.x, v.z - p.z); if (d < radius) v.damage(dmg * 0.5 * (1 - d / radius), src); }
    const pd = this.player.pos.distanceTo(p); if (pd < radius) this.player.hurt(dmg * 0.8 * (1 - pd / radius));
    this.cam.shake(Math.max(0, 1 - pd / 80));
  }
  onVehicleDrowned(v) { if (this.player.vehicle === v) { this.player.leaveVehicle(true); this.hud.toast('¡El coche se hunde!'); } }
  onEnterVehicle() {}
  async onPlayerDeath() {
    this.audio.mission(false);
    this.hud.bigBanner('HAS MUERTO', '', '#ff3030', 4);
    if (this.missions.active) this.missions.fail('Dante ha caído');
    await new Promise((r) => setTimeout(r, 3500));
    await this.hud.fadeOut(true, 600);
    this.respawn('Despiertas en tu villa. Los médicos cobraron $' + Math.min(2000, Math.floor(this.player.money * 0.1)).toLocaleString('es'));
    this.player.money -= Math.min(2000, Math.floor(this.player.money * 0.1));
    await this.hud.fadeOut(false, 600);
  }
  async busted() {
    this.hud.bigBanner('DETENIDO', 'Fianza: $1.500', '#3a7bff', 4);
    if (this.missions.active) this.missions.fail('Te han detenido');
    await this.hud.fadeOut(true, 600);
    this.player.money = Math.max(0, this.player.money - 1500);
    this.respawn('Tu abogado te ha sacado. Estás en casa.');
    await this.hud.fadeOut(false, 600);
  }
  respawn(msg) {
    const P = this.world.poi;
    this.npcs.setWanted(0); this.audio.siren(false);
    this.player.revive(); this.player.teleport(P.bed.x - 2, P.bed.z + 1, -Math.PI / 2);
    this.cam.snapBehind(-Math.PI / 2);
    if (this.ownBoat.dead || Math.hypot(this.ownBoat.x - P.villaBoat.x, this.ownBoat.z - P.villaBoat.z) > 400) {
      this.removeVehicle(this.ownBoat);
      const own = new Boat(this, { color: 0x0e4a7a, length: 10 }); own.place(P.villaBoat.x, P.villaBoat.z, P.villaBoat.yaw); own.owned = true; this.addVehicle(own); this.ownBoat = own;
    }
    this.hud.toast(msg, 5);
  }

  // ------------------------------------------------------------------ context action (USAR / E)
  contextAction() {
    const p = this.player; if (!p.alive) return null;
    const m = this.missions.contextAction(); if (m) return m;
    if (!p.vehicle && Math.hypot(p.x - this.world.poi.bed.x, p.z - this.world.poi.bed.z) < 2.5) return { label: 'Dormir y guardar', run: () => this.sleep() };
    return null;
  }
  async sleep() {
    await this.hud.fadeOut(true, 500);
    this.atm.hour = this.atm.hour < 7 || this.atm.hour > 19 ? 8 : (this.atm.hour + 8) % 24; this.player.health = 100; this.npcs.setWanted(0);
    this.save(); this.hud.toast('Partida guardada');
    await this.hud.fadeOut(false, 500);
  }

  // ------------------------------------------------------------------ save / load
  save() {
    if (this.state !== 'play') return;
    const p = this.player;
    const d = { v: 1, done: this.missions.done, money: Math.floor(p.money), ammo: p.ammo, owned: [...p.owned], hour: this.atm.hour, armor: p.armor };
    try { localStorage.setItem('ib_save', JSON.stringify(d)); } catch { /* storage full/blocked */ }
  }
  loadSave() { try { return JSON.parse(localStorage.getItem('ib_save') || 'null'); } catch { return null; } }

  // ------------------------------------------------------------------ flow
  titleCam(t) {
    const a = 2.6 + t * 0.03;
    this.cam.camera.position.set(560 + Math.cos(a) * 85, 22 + Math.sin(t * 0.1) * 4, 430 + Math.sin(a) * 85);
    this.cam.camera.lookAt(545, 8, 430);
  }
  showTitle() {
    this.state = 'title'; this.paused = true; this.hud.show(false); this.input.setVisible(false);
    this.player.teleport(this.world.poi.villaSpawn.x, this.world.poi.villaSpawn.z, -Math.PI / 2);
    const save = this.loadSave();
    const items = [];
    if (save) items.push({ label: 'CONTINUAR', run: () => this.startGame(save) });
    items.push({ label: 'NUEVA PARTIDA', run: () => this.startGame(null) });
    items.push({ label: 'GRÁFICOS: ' + this.qName, run: () => { const o = ['BAJA', 'MEDIA', 'ALTA']; this.setQuality(o[(o.indexOf(this.qName) + 1) % 3]); this.showTitle(); } });
    this.hud.title(items);
  }
  async startGame(save) {
    this.audio.init();
    await this.hud.fadeOut(true, 400);
    this.hud.hideMenu();
    const P = this.world.poi, p = this.player;
    if (save) {
      this.missions.done = save.done || 0; p.money = save.money ?? 500; p.ammo = { pistol: 60, rifle: 0, ...save.ammo }; p.owned = new Set(save.owned || ['fists', 'pistol']); p.armor = save.armor || 0; this.atm.hour = save.hour ?? 10;
    } else { this.missions.done = 0; p.money = 500; p.ammo = { pistol: 60, rifle: 0 }; p.owned = new Set(['fists', 'pistol']); this.atm.hour = 17.3; }
    p.setWeapon(p.owned.has('rifle') ? 'rifle' : 'pistol');
    p.teleport(P.villaSpawn.x, P.villaSpawn.z, P.villaSpawn.yaw); this.cam.snapBehind(P.villaSpawn.yaw);
    this.state = 'play'; this.paused = false; this.hud.show(true); this.input.setVisible(true);
    if ('ontouchstart' in window) { try { await document.documentElement.requestFullscreen?.(); } catch { /* ignore */ } }
    await this.hud.fadeOut(false, 700);
    if (!save) { this.missions.start(0); }
    else this.hud.toast(this.missions.done >= this.missions.defs.length ? 'Historia completada — mundo libre' : 'Siguiente misión: ' + this.missions.defs[this.missions.done].title, 5);
  }
  pause(v) {
    if (this.state !== 'play') return;
    this.paused = v;
    if (v) {
      this.hud.showMenu('PAUSA', [
        { label: 'CONTINUAR', run: () => this.pause(false) },
        { label: 'GUARDAR PARTIDA', run: () => { this.save(); this.hud.toast('Partida guardada'); this.pause(false); } },
        { label: 'GRÁFICOS: ' + this.qName, run: () => { const o = ['BAJA', 'MEDIA', 'ALTA']; this.setQuality(o[(o.indexOf(this.qName) + 1) % 3]); this.pause(true); } },
        { label: 'VOLVER A CASA', run: () => { if (this.npcs.wanted > 0 || this.missions.active) { this.hud.toast('No disponible ahora'); return; } this.pause(false); this.player.teleport(this.world.poi.villaSpawn.x, this.world.poi.villaSpawn.z, -Math.PI / 2); } },
        { label: 'MENÚ PRINCIPAL', run: () => { this.save(); location.reload(); } },
      ], `Misiones completadas: ${this.missions.done}/${this.missions.defs.length}` + (this.missions.active ? ` · En curso: ${this.missions.active.def.title}` : ''));
      this.input.setVisible(false);
    } else { this.hud.hideMenu(); this.input.setVisible(true); }
  }

  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    let dt = (now - this.last) / 1000; this.last = now; dt = Math.min(dt, 0.05);
    this.input.poll();
    try {
      if (this.state === 'title') this.updateTitle(dt);
      else if (this.state === 'play') this.updatePlay(dt);
    } catch (e) { console.error(e); }
    this.render(dt);
    this.input.endFrame();
  }
  updateTitle(dt) {
    this.time += dt; this.titleT = (this.titleT || 0) + dt;
    this.atm.hour = 17.55 + Math.sin(this.titleT * 0.02) * 0.1; this.atm.timeScale = 0;
    this.titleCam(this.titleT);
    this.atm.update(dt, new THREE.Vector3(560, 0, 430));
    this.world.update(dt, this.atm.night, this.time); this.ocean.update(dt, this.cam.camera, this.atm);
    for (const v of this.vehicles) if (v.kind === 'boat' && v.pos.distanceTo(this.cam.camera.position) < 300) v.update(dt);
    this.fx.update(dt); this.ambient.update(dt);
  }
  updatePlay(dt) {
    const inp = this.input;
    if (inp.consume('pause')) this.pause(!this.paused);
    if (inp.consume('map')) this.hud.toggleMap();
    if (this.paused) { this.hud.update(0); return; }
    this.time += dt; this.atm.timeScale = 1 / 60;
    const p = this.player;
    // context action
    const ctx = this.contextAction();
    if (ctx && !ctx.hold && inp.consume('action')) ctx.run();
    const nv = !p.vehicle && p.alive ? p.nearestVehicle() : null;
    inp.setContext({ vehicle: !!p.vehicle, actionLabel: ctx?.label, armed: p.weapon !== 'fists', canEnter: !!nv || !!p.vehicle });
    p.update(dt);
    for (const v of [...this.vehicles]) {
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (v.driver || v.ai || v.crew || d < 160 || Math.abs(v.speed) > 0.2 || v.dead) v.update(dt);
      if (v.gone && v !== p.vehicle) this.removeVehicle(v);
    }
    this.vehicleContacts();
    this.npcs.update(dt);
    this.missions.update(dt);
    this.cam.update(dt);
    const focus = p.vehicle ? p.vehicle.pos : p.pos;
    this.atm.update(dt, focus);
    this.world.update(dt, this.atm.night, this.time);
    this.ocean.update(dt, this.cam.camera, this.atm);
    this.fx.update(dt); this.ambient.update(dt);
    this.audio.update(dt);
    this.hud.update(dt);
    this.saveT = (this.saveT || 0) + dt; if (this.saveT > 30) { this.saveT = 0; if (!this.missions.active) this.save(); }
  }
  render(dt) {
    if (this.grade) { this.grade.uniforms.uTime.value = this.time % 100; this.grade.uniforms.uRed.value = this.player && !this.player.alive ? 0.7 : this.player && this.player.health < 25 ? 0.25 : 0; }
    this.composer.render(dt);
  }
}

const game = new Game();
game.init().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:0;color:#f88;background:#000;padding:20px;white-space:pre-wrap;z-index:99">${e.stack || e}</pre>`); });
