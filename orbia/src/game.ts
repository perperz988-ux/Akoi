// Orbia: game loop, chunk streaming, interaction (dig/sculpt/chop/fight/eat), survival stats, day/night,
// creative mod menu (ultra flight to orbit), saving.
import * as THREE from 'three';
import { World, Chunk, chunkKey, type Op } from './world';
import { meshChunk } from './mesher';
import { buildFlora, TREE_INFO, TREE_NAMES, TT, setTreeBlockers } from './flora';
import { City, planCities, cityAreas, cityRadius } from './cities';
import { ModernCities } from './modern';
import { Vehicles, Vehicle } from './vehicles';
import { SEA_R, CHUNK, DAY_LENGTH, ATMO_H, CORE_R } from './config';
import { BIOME_NAMES, Biome, M, MATS } from './terrain';
import { Player } from './player';
import { Input } from './input';
import { Mobs, MobType, MOBS } from './mobs';
import { Inventory } from './inventory';
import { ITEMS, I, item, mineDrop, digTime, canHarvest, RECIPES } from './items';
import { U, terrainMaterial, floraMaterial, grassMaterial, oceanMesh, lodPlanet, skyDome, atmosphereShell, cloudLayer, sortClouds, setFogFromSky, buildLandMap } from './render';
import { Blocks, BK, BLOCK_NAMES, Cell, Site, isSolidPiece } from './blocks';

const BUILD_MODES = ['Auto', 'Pared', 'Suelo', 'Diagonal', 'Inclinada'];
import { Sfx } from './audio';
import { Shadows, caster } from './shadows';
import { $, slotHTML, toast, show, hide } from './ui';
import { itemIcon } from './textures';
import { Phone, gameDate, hhmm, timeForHour } from './phone';
import { net, Msg } from './net';
import { Social } from './chat';
import { Countries, Country } from './countries';
import { buildMoon, moonLandingSpot, upAt, MOON_C, MOON_R, MOON_SOI } from './moon';
import { buildAvatar, buildFPArm, animateAvatar, loadSkinTexture, currentSkinURL, Avatar, nameTag, playerName } from './skin';

export type Mode = 'survival' | 'creative';
export interface WorldMeta { id: string; name: string; seed: number; mode: Mode; created: number; played: number; remote?: boolean; peaceful?: boolean; }

/** Another player in a local game. */
interface Remote { id: string; name: string; avatar: Avatar | null; tex: THREE.Texture | null; tag: THREE.Sprite | null; pos: THREE.Vector3; target: THREE.Vector3; fwd: THREE.Vector3; pitch: number; flying: boolean; swing: number; walk: number; seen: number; }
export interface Settings { rd: number; q: number; sens: number; fov: number; vol: number; grass: boolean; fps: boolean; sh: boolean; }

export const DEFAULT_SETTINGS: Settings = { rd: 80, q: 1, sens: 1, fov: 75, vol: 0.7, grass: true, fps: false, sh: true };

interface Torch { x: number; y: number; z: number; obj: THREE.Object3D; }

const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3();

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world!: World;
  player!: Player;
  mobs!: Mobs;
  input: Input;
  inv = new Inventory();
  sfx = new Sfx();
  meta!: WorldMeta;
  settings: Settings;
  running = false;
  paused = false;

  // survival
  health = 20; hunger = 20; oxygen = 10; exhaustion = 0; regenT = 0; starveT = 0; drownT = 0; hurtFlash = 0;
  spawn = new THREE.Vector3();
  time = 0;

  // mods (creative)
  mod = { ultra: false, flySpeed: 40, noclip: false, walk: 1, jump: 1, gravity: 1, brush: 1, night: false, freeze: false, mobs: true, instant: true };

  private termMat = terrainMaterial();
  private floraMat = floraMaterial();
  private grassMat = grassMaterial();
  private sky = skyDome();
  private ocean!: THREE.Mesh;
  private lod!: THREE.Mesh;
  private clouds!: THREE.Group;
  blocks = new Blocks();
  buildMode = 0;
  cities: City[] = [];
  modern: ModernCities | null = null;
  vehicles: Vehicles | null = null;
  driving: Vehicle | null = null;
  private camBeforeDrive = 0;
  private routeMesh: THREE.InstancedMesh | null = null;
  private routeT = 0;
  private cityCheck = 0;
  private inCity?: string;
  private ghostMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.38, depthWrite: false }));
  private ghostKey = '';
  private atmo = atmosphereShell();
  private moon = buildMoon();
  /** Rocket trip in progress (autopilot between the planet and the Moon). */
  private travel: { a: THREE.Vector3; b: THREE.Vector3; c1: THREE.Vector3; c2: THREE.Vector3; t: number; dur: number; toMoon: boolean } | null = null;
  private sunLight = new THREE.DirectionalLight(0xffffff, 1.2);
  private hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4a3a2a, 0.5);
  private chunkGroup = new THREE.Group();
  shadows = new Shadows();
  private pendingMobs: number[][] | null = null;
  private queue: Chunk[] = [];
  private lastStream = new THREE.Vector3(1e9, 0, 0);
  private streamT = 0;
  private brush: THREE.Mesh;
  hand = new THREE.Group();
  phone!: Phone;
  social!: Social;
  countries = new Countries();
  remotes = new Map<string, Remote>();
  private skins = new Map<string, { name: string; skin: string }>();
  private netT = 0; private timeT = 0; private countryT = 0; private lastCountry: string | null | undefined = undefined;
  onWorldOffer: ((m: Msg) => void) | null = null;
  onKicked: ((why: string) => void) | null = null;
  photoMode = false;
  private fpArm: THREE.Group | null = null;
  private avatar!: Avatar;
  private avatarItem: THREE.Object3D | null = null;
  private skinTex: THREE.Texture | null = null;
  camMode = 0; // 0 first person, 1 behind, 2 front
  private walkPhase = 0;
  private handItem: THREE.Object3D | null = null;
  private handId = -1;
  private swing = 0;
  private digAcc = 0;
  private digTarget = '';
  private actCd = 0;
  private torches: Torch[] = [];
  private torchGroup = new THREE.Group();
  private particles: THREE.Points;
  private pData: { p: THREE.Vector3; v: THREE.Vector3; life: number }[] = [];
  private fpsAcc = 0; private fpsN = 0; private fps = 60;
  private saveT = 0;
  private lastFrame = 0;
  private spaceShown = false;
  private target: { kind: 'none' | 'terrain' | 'tree' | 'mob' | 'block' | 'city' | 'car'; car?: Vehicle; p: THREE.Vector3; n: THREE.Vector3; d: number; tree?: any; mob?: any; cell?: Cell } = { kind: 'none', p: new THREE.Vector3(), n: new THREE.Vector3(), d: 0 };

  constructor(public canvas: HTMLCanvasElement, settings: Settings) {
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000);
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.1, 5000);
    this.input = new Input(canvas, $('joy'), $('knob'));
    this.input.onFlyToggle = () => this.toggleFly();
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.scene.add(this.sky, this.chunkGroup, this.atmo, this.moon, this.sunLight, this.sunLight.target, this.hemi, this.torchGroup);
    this.brush = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.14, depthWrite: false }));
    this.brush.visible = false; this.scene.add(this.brush);
    // view-model hand
    this.setSkin(currentSkinURL());
    this.hand.position.set(0.3, -0.28, -0.5); this.hand.rotation.set(0.1, 0.15, 0);
    this.camera.add(this.hand); this.scene.add(this.camera);
    // particles
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(200 * 3), 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(200 * 3), 3));
    this.particles = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.13, vertexColors: true }));
    this.particles.frustumCulled = false; this.scene.add(this.particles);

    this.bindHUD();
    this.inv.onChange = () => { this.ensurePhone(); this.renderHotbar(); };
    this.phone = new Phone(this);
    this.social = new Social(this);
    this.social.onUnread = () => this.phone.badge();
    this.scene.add(this.countries.group);
    this.scene.add(this.blocks.group); caster(this.blocks.group);
    this.ghostMesh.frustumCulled = false; this.ghostMesh.renderOrder = 4; this.ghostMesh.visible = false; this.scene.add(this.ghostMesh);
    this.countries.onChange = () => { if (net.active) net.send({ t: 'countries', list: this.countries.list }); };
    net.onMsg = m => this.onNet(m);
    net.onPeers = () => this.phone.badge();
    net.onClosed = why => { if (this.running) this.onKicked?.(why); };
  }

  /** Loads a 64×64 skin and rebuilds the character + first-person arm. */
  setSkin(url: string) {
    this.skinTex?.dispose();
    this.skinTex = loadSkinTexture(url);
    if (this.fpArm) this.hand.remove(this.fpArm);
    this.fpArm = buildFPArm(this.skinTex);
    this.fpArm.position.set(0.02, -0.05, 0.05);
    this.hand.add(this.fpArm);
    if (this.avatar) this.scene.remove(this.avatar.root);
    this.avatar = buildAvatar(this.skinTex);
    this.avatar.root.visible = false;
    caster(this.avatar.root);
    this.scene.add(this.avatar.root);
    this.setName(playerName());
    this.handId = -1; // re-attach held item
  }

  private tag: THREE.Sprite | null = null;
  setName(name: string) {
    if (this.tag) { this.tag.parent?.remove(this.tag); (this.tag.material as THREE.SpriteMaterial).map?.dispose(); }
    this.tag = nameTag(name);
    this.avatar.root.add(this.tag);
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % 3;
    toast(['Primera persona', 'Tercera persona', 'Vista frontal'][this.camMode]);
  }

  // ------------------------------------------------------------------ settings
  applySettings() {
    const s = this.settings;
    const pr = [0.6, 0.85, 1.25][s.q] ?? 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pr * (window.devicePixelRatio > 1 ? 1.5 : 1)));
    this.camera.fov = s.fov; this.camera.updateProjectionMatrix();
    this.input.sens = s.sens;
    this.sfx.setVolume(s.vol);
    U.uGrassFar.value = s.q === 0 ? 0 : s.q === 1 ? 34 : 55;
    this.shadows.configure(s.q, s.sh);
    $('info').style.display = '';
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ world lifecycle
  async start(meta: WorldMeta, saved: any | null, progress: (f: number, msg: string) => void) {
    this.meta = meta;
    this.world = new World(meta.seed);
    this.player = new Player(this.world);
    this.mobs = new Mobs(this.world);
    this.mobs.peaceful = !!meta.peaceful;
    this.scene.add(this.mobs.group);
    this.player.onLand = s => this.onLand(s);
    this.player.onStep = () => this.sfx.step(false);
    this.vehicles = new Vehicles(this.world); this.scene.add(this.vehicles.group);
    this.vehicles.collide = (pos, vel) => { const a = this.blocks.collide(pos, vel, 1.0, 1.4); const b = this.modern?.collide(pos, vel, 1.0, 1.4) ?? false; return a || b; };
    this.player.extraCollide = (pos, vel) => { const a = this.blocks.collide(pos, vel); const b = this.modern?.collide(pos, vel) ?? false; return a || b; };
    progress(0.05, 'Esculpiendo continentes…');
    await tick();
    const land = buildLandMap(this.world.terrain);
    progress(0.25, 'Llenando océanos…');
    await tick();
    this.ocean = oceanMesh(land); this.scene.add(this.ocean);
    this.lod = lodPlanet(this.world.terrain); this.scene.add(this.lod);
    progress(0.45, 'Formando nubes…');
    await tick();
    this.clouds = cloudLayer(meta.seed); this.scene.add(this.clouds);

    if (saved) {
      if (saved.ops) this.world.deserialize(saved.ops);
      this.spawn.fromArray(saved.spawn);
      this.player.spawnAt(new THREE.Vector3().fromArray(saved.pos));
      if (saved.fwd) this.player.fwd.fromArray(saved.fwd);
      this.player.pitch = saved.pitch ?? 0;
      this.player.flying = !!saved.flying && meta.mode === 'creative';
      this.health = saved.health ?? 20; this.hunger = saved.hunger ?? 20;
      this.time = saved.time ?? 0;
      this.inv.load(saved.inv ?? []);
      if (saved.mod) { Object.assign(this.mod, saved.mod); if (saved.mod.brush === 2) this.mod.brush = 1; }
      for (const t of saved.torches ?? []) this.addTorch(t[0], t[1], t[2]);
      this.pendingMobs = saved.mobs ?? [];
      this.countries.load(saved.countries, this.world.terrain);
      this.blocks.load(saved.blocks);
      this.vehicles.load(saved.vehicles);
    } else {
      this.blocks.clear();
      progress(0.5, 'Buscando un lugar para aterrizar…');
      await tick();
      const sp = this.findBiomeSpot([Biome.PLAINS, Biome.FOREST, Biome.BIRCH, Biome.SAVANNA], meta.seed) ?? new THREE.Vector3(0, SEA_R + 30, 0);
      this.spawn.copy(sp);
      this.player.spawnAt(sp);
      const lon = Math.atan2(sp.z, sp.x);
      this.time = timeForHour(0, sp, 8.5); // day 1, 08:30 local time
      this.health = 20; this.hunger = 20;
      if (meta.mode === 'creative') this.fillCreativeHotbar();
      else { const a: any[] = new Array(36).fill(null); a[8] = { id: I.PHONE, n: 1 }; this.inv.load(a); }
    }
    progress(0.55, 'Fundando ciudades…');
    await tick();
    this.cities = planCities(this.world.terrain, meta.seed, this.spawn);
    setTreeBlockers(cityAreas(this.cities));
    this.mobs.noSpawn = p => !!this.cityAt(p);
    this.modern = new ModernCities(this.world.terrain, this.cities);
    this.scene.add(this.modern.group);
    this.modern.update(0, this.player.pos, true);
    // a new world starts looking at the nearest city
    if (!saved && this.cities[0] && this.cities[0].dir.angleTo(this.player.pos) * SEA_R < 400) {
      const up = this.player.pos.clone().normalize(), to = this.cities[0].dir.clone().sub(up);
      const f = to.addScaledVector(up, -to.dot(up)).normalize();
      this.player.fwd.copy(f); this.player.right.crossVectors(f, up).normalize(); this.player.pitch = 0.05;
    }
    progress(0.6, 'Generando terreno cercano…');
    // synchronous initial load around the player
    this.streamChunks(true);
    const total = this.queue.length || 1;
    while (this.queue.length) {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 30) this.buildNext();
      progress(0.6 + 0.4 * (1 - this.queue.length / total), 'Generando terreno cercano…');
      await tick();
    }
    if (!saved) this.countries.load([], this.world.terrain);
    this.lastCountry = undefined;
    // settle on the ground
    this.dropToGround();
    this.blocks.update();
    if (this.pendingMobs) { this.mobs.load(this.pendingMobs); this.pendingMobs = null; }
    this.applyMode();
    this.renderHotbar();
    for (const [id, me] of this.skins) if (id !== net.myId && !this.remotes.has(id)) this.addRemote(id, me.name, me.skin);
    this.running = true; this.paused = false;
    this.lastFrame = performance.now();
    setTimeout(() => toast(meta.remote ? `👥 Te uniste a ${meta.name}` : `¡Hola, ${playerName()}! Bienvenido a ${meta.name}`), 400);
    requestAnimationFrame(t => this.frame(t));
  }

  /** Finds a surface point in one of the wanted biomes (deterministic by seed). */
  findBiomeSpot(biomes: Biome[], seed: number, near?: THREE.Vector3): THREE.Vector3 | null {
    const t = this.world.terrain;
    let s = seed % 100000 + 1;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 6000; i++) {
      let d: THREE.Vector3;
      if (near && i < 3000) {
        const up = near.clone().normalize();
        const t1 = new THREE.Vector3(0, 1, 0).cross(up); if (t1.lengthSq() < 0.01) t1.set(1, 0, 0).cross(up); t1.normalize();
        const t2 = up.clone().cross(t1);
        const ang = r() * Math.PI * 2, dist = 0.05 + (i / 3000) * 3;
        d = up.clone().multiplyScalar(Math.cos(dist)).addScaledVector(t1.multiplyScalar(Math.cos(ang)).add(t2.multiplyScalar(Math.sin(ang))), Math.sin(dist)).normalize();
      } else {
        const u = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
        d = new THREE.Vector3(q * Math.cos(a), u * 0.8, q * Math.sin(a)).normalize();
      }
      const sf = t.surface(d.x, d.y, d.z);
      if (biomes.includes(sf.biome) && (sf.h > 2.5 || biomes.includes(Biome.OCEAN))) return d.multiplyScalar(SEA_R + Math.max(sf.h, 0) + 3);
    }
    return null;
  }

  dropToGround() {
    const p = this.player.pos, up = p.clone().normalize();
    const top = up.clone().multiplyScalar(p.length() + 40);
    const d = this.world.raycast(top.x, top.y, top.z, -up.x, -up.y, -up.z, 140);
    if (d >= 0) p.copy(top).addScaledVector(up, -d + 0.15);
    this.player.vel.set(0, 0, 0);
  }

  applyMode() {
    const cr = this.meta.mode === 'creative';
    $('bMod').classList.toggle('hidden', !cr);
    $('bFly').classList.toggle('hidden', !cr);
    $('bars').classList.toggle('hidden', cr);
    if (!cr) { this.player.flying = false; this.player.noclip = false; this.mod.ultra = false; }
    this.applyMods();
  }

  applyMods() {
    const p = this.player, cr = this.meta.mode === 'creative';
    p.noclip = cr && this.mod.noclip && p.flying;
    p.flyMult = cr && this.mod.ultra ? this.mod.flySpeed : 1;
    p.walkMult = cr ? this.mod.walk : 1;
    p.jumpMult = cr ? this.mod.jump : 1;
    p.gravityMult = cr ? this.mod.gravity : 1;
    U.uNV.value = cr && this.mod.night ? 0.55 : 0;
    $('bFly').classList.toggle('on', p.flying);
  }

  toggleFly() {
    if (this.meta?.mode !== 'creative' || this.paused) return;
    this.player.flying = !this.player.flying;
    if (!this.player.flying) this.mod.ultra = false;
    this.applyMods();
    toast(this.player.flying ? 'Vuelo activado' : 'Vuelo desactivado');
  }

  fillCreativeHotbar() {
    const ids = [I.PLANK_BLOCK, I.WINDOW_BLOCK, I.DOOR_LEAF, I.DOOR_BLOCK, M.DIRT, M.STONE, M.SAND, I.TORCH, I.PHONE];
    this.inv.load(ids.map(id => ({ id, n: id === I.PHONE ? 1 : 99 })));
  }

  /** Every player always carries a phone (any mode). */
  ensurePhone() {
    if (this.inv.count(I.PHONE)) return;
    const s = this.inv.slots;
    let i = -1;
    for (let k = 8; k >= 0 && i < 0; k--) if (!s[k]) i = k;
    if (i < 0) i = s.findIndex((x, k) => k >= 9 && !x);
    if (i < 0) i = 35;
    s[i] = { id: I.PHONE, n: 1 };
    this.inv.onChange?.();
  }

  /** Teleports (creative): loads the terrain there and lands on it. */
  teleportTo(p: THREE.Vector3 | null, msg: string) {
    if (!p) { toast('No encontré ese lugar'); return; }
    this.player.spawnAt(p); this.player.flying = this.meta.mode === 'creative'; this.applyMods();
    if (p.length() < SEA_R + 200) { this.streamChunks(true); for (let i = 0; i < 200 && this.queue.length; i++) this.buildNext(); this.dropToGround(); }
    hide('mod'); this.paused = false; toast(msg); this.sfx.whoosh();
  }

  stop() {
    this.phone.cameraOff(false); this.phone.nav = null; hide('phone'); $('nav').classList.add('hidden');
    this.social.hangup(true);
    this.save();
    this.running = false;
    if (net.active) net.close();
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
    this.skins.clear();
    for (const c of this.world.chunks.values()) this.disposeChunk(c);
    this.world.chunks.clear();
    this.mobs.clear(); this.scene.remove(this.mobs.group);
    for (const t of this.torches) this.torchGroup.remove(t.obj);
    this.torches = [];
    this.blocks.clear(); this.blocks.update();
    if (this.modern) { this.modern.clear(); this.scene.remove(this.modern.group); this.modern = null; }
    if (this.driving) this.exitCar();
    if (this.vehicles) { this.vehicles.clear(); this.scene.remove(this.vehicles.group); this.vehicles = null; }
    if (this.routeMesh) this.routeMesh.visible = false;
    [this.ocean, this.lod].forEach(o => { if (o) { this.scene.remove(o); o.geometry.dispose(); } });
    if (this.clouds) { this.scene.remove(this.clouds); this.clouds.traverse(o => (o as THREE.Mesh).geometry?.dispose()); }
  }

  save(): boolean {
    if (!this.world || !this.meta || this.meta.remote) return false;
    const p = this.player;
    const data = {
      ops: this.world.serialize(), spawn: this.spawn.toArray(), pos: p.pos.toArray(), fwd: p.fwd.toArray(), pitch: p.pitch,
      flying: p.flying, health: this.health, hunger: this.hunger, time: this.time, inv: this.inv.toJSON(), mod: this.mod,
      torches: this.torches.map(t => [+t.x.toFixed(2), +t.y.toFixed(2), +t.z.toFixed(2)]),
      mobs: this.mobs.serialize(),
      countries: this.countries.list,
      blocks: this.blocks.serialize(),
      vehicles: this.vehicles?.serialize() ?? [],
    };
    try {
      localStorage.setItem('orbia.w.' + this.meta.id, JSON.stringify(data));
      this.meta.played = Date.now();
      const idx: WorldMeta[] = JSON.parse(localStorage.getItem('orbia.index') || '[]');
      const i = idx.findIndex(w => w.id === this.meta.id);
      if (i >= 0) idx[i] = this.meta; else idx.push(this.meta);
      localStorage.setItem('orbia.index', JSON.stringify(idx));
      return true;
    } catch { toast('⚠ No se pudo guardar (almacenamiento lleno)'); return false; }
  }

  // ------------------------------------------------------------------ Moon trips
  placeName(): string {
    const p = this.player.pos;
    if (this.player.onMoon) return '🌕 La Luna';
    if (p.length() - SEA_R > ATMO_H) return '🚀 Espacio';
    const r = p.length(), s = this.world.terrain.surface(p.x / r, p.y / r, p.z / r);
    return BIOME_NAMES[s.biome];
  }

  /** Rocket: flies you to the Moon, or back home when you are on it. */
  launchRocket() {
    if (this.travel) return;
    const p = this.player, toMoon = !p.onMoon;
    const a = p.pos.clone();
    const b = toMoon ? moonLandingSpot(Math.floor(Math.random() * 1000)) : this.spawn.clone().setLength(this.spawn.length() + 2);
    const upA = upAt(a), upB = upAt(b);
    const span = a.distanceTo(b);
    this.travel = { a, b, c1: a.clone().addScaledVector(upA, span * 0.45), c2: b.clone().addScaledVector(upB, span * 0.35), t: 0, dur: 9, toMoon };
    p.flying = true; this.input.release();
    this.sfx.whoosh(); setTimeout(() => this.sfx.whoosh(), 400);
    toast(toMoon ? '🚀 ¡Despegue! Rumbo a la Luna' : `🚀 ¡Despegue! Volviendo a ${this.planetName()}`);
  }

  private updateTravel(dt: number) {
    const tr = this.travel!, p = this.player;
    tr.t = Math.min(1, tr.t + dt / tr.dur);
    const s = tr.t * tr.t * (3 - 2 * tr.t);
    const bez = (u: number, out: THREE.Vector3) => {
      const v = 1 - u;
      return out.copy(tr.a).multiplyScalar(v * v * v).addScaledVector(tr.c1, 3 * v * v * u).addScaledVector(tr.c2, 3 * v * u * u).addScaledVector(tr.b, u * u * u);
    };
    const prev = p.pos.clone();
    bez(s, p.pos);
    p.vel.copy(p.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    // orientation: up of the nearest body, look along the flight path (and at the target at the end)
    const tgt = upAt(p.pos);
    p.up.lerp(tgt, 1 - Math.exp(-dt * 3)).normalize();
    p.onMoon = p.pos.distanceTo(MOON_C) < MOON_R + MOON_SOI;
    const ahead = bez(Math.min(1, s + 0.04), new THREE.Vector3()).sub(p.pos);
    if (ahead.lengthSq() > 1e-4) {
      ahead.normalize();
      const f = ahead.clone().addScaledVector(p.up, -ahead.dot(p.up));
      if (f.lengthSq() > 1e-4) p.fwd.copy(f.normalize());
      p.right.crossVectors(p.fwd, p.up).normalize();
      p.pitch = THREE.MathUtils.lerp(p.pitch, Math.asin(THREE.MathUtils.clamp(ahead.dot(p.up), -1, 1)) * 0.8, 1 - Math.exp(-dt * 2));
    }
    if (Math.random() < dt * 30) this.debris(p.pos.clone().addScaledVector(p.vel.clone().normalize(), -3), 0xffa040, 2);
    if (tr.t >= 1) {
      this.travel = null;
      p.vel.set(0, 0, 0); p.pitch = 0;
      p.flying = false;
      if (!tr.toMoon) { this.player.spawnAt(tr.b); this.streamChunks(true); for (let i = 0; i < 200 && this.queue.length; i++) this.buildNext(); this.dropToGround(); }
      this.sfx.splash();
      toast(tr.toMoon ? '🌕 ¡Has aterrizado en la Luna! Usa el cohete otra vez para volver' : `🏠 De vuelta en ${this.planetName()}`);
    }
  }

  // ------------------------------------------------------------------ identity
  myName() { return playerName(); }
  planetName() { return this.meta?.name || 'Orbia'; }
  /** Renames the planet (= the world) and tells the other players. */
  renamePlanet(name: string, fromNet = false) {
    name = name.trim().slice(0, 28); if (!name) return;
    this.meta.name = name;
    if (!fromNet && net.active) net.send({ t: 'planet', name });
    this.save();
  }

  // ------------------------------------------------------------------ local multiplayer
  /** Host: start accepting players. */
  openToLan() { net.startHost(this.myName()); this.skins.set('h', { name: this.myName(), skin: currentSkinURL() }); }

  private worldPacket() {
    return {
      t: 'world', meta: { name: this.meta.name, seed: this.meta.seed, mode: this.meta.mode },
      ops: this.world.serialize(), time: this.time, spawn: this.player.pos.toArray(), home: this.spawn.toArray(),
      countries: this.countries.list, torches: this.torches.map(t => [t.x, t.y, t.z]),
      blocks: this.blocks.serialize(),
      vehicles: this.vehicles?.serialize() ?? [],
    };
  }

  private onNet(m: Msg) {
    const from = m.from ?? '';
    switch (m.t) {
      case 'link-open':
        if (net.role === 'host') {
          net.sendTo(from, this.worldPacket());
          for (const [id, me] of this.skins) net.sendTo(from, { t: 'me', from: id, name: me.name, skin: me.skin });
        } else net.send({ t: 'me', name: this.myName(), skin: currentSkinURL() });
        return;
      case 'world': if (!this.running) this.onWorldOffer?.(m); return;
      case 'bye': net.close(); if (this.running) this.onKicked?.(m.why || 'El anfitrión cerró la partida'); return;
      case 'me': {
        const name = String(m.name || 'Jugador').slice(0, 16);
        const isNew = !net.names.has(from);
        net.names.set(from, name);
        this.skins.set(from, { name, skin: String(m.skin || '') });
        if (this.running) { this.removeRemote(from); this.addRemote(from, name, String(m.skin || '')); }
        if (isNew && this.running) { toast(`👥 ${name} se unió a la partida`); this.social.system(`${name} se unió`); this.sfx.pickup(); }
        this.phone.badge();
        return;
      }
      case 'left': {
        const name = m.name ?? net.names.get(m.id) ?? 'Un jugador';
        net.names.delete(m.id); this.skins.delete(m.id); this.removeRemote(m.id);
        this.social.peerLeft(m.id);
        toast(`👋 ${name} salió de la partida`); this.social.system(`${name} salió`);
        return;
      }
      case 'st': {
        const r = this.remotes.get(from); if (!r) return;
        r.target.fromArray(m.p); r.fwd.fromArray(m.f); r.pitch = m.pi; r.flying = !!m.fl; if (m.sw) r.swing = 1; r.seen = performance.now();
        return;
      }
      case 'op': {
        if (!this.running) return;
        const o = m.op; const op = { x: +o.x, y: +o.y, z: +o.z, r: Math.min(20, +o.r), add: !!o.add, mat: +o.mat | 0 };
        for (const c of this.world.sculpt(op)) this.remesh(c);
        if (!op.add) for (const t of [...this.torches]) if (Math.hypot(t.x - op.x, t.y - op.y, t.z - op.z) < op.r + 0.3) this.removeTorch(t, false);
        if (m.lamp) this.addTorch(op.x, op.y, op.z, true);
        return;
      }
      case 'tree': {
        if (!this.running) return;
        this.world.removedTrees.add(+m.id);
        const c = this.world.get(Math.floor(m.x / CHUNK), Math.floor(m.y / CHUNK), Math.floor(m.z / CHUNK));
        if (c) this.remesh(c);
        return;
      }
      case 'torch': if (this.running) this.addTorch(+m.x, +m.y, +m.z); return;
      case 'blk': {
        if (!this.running || !m.s || !Array.isArray(m.c)) return;
        const st = this.blocks.siteFrom(m.s); const [i, j, k, t, rot, door] = m.c.map((x: any) => x | 0);
        if (m.a) this.blocks.add(st, i, j, k, t as BK, rot, door);
        else { const c = this.blocks.get(st, i, j, k, rot); if (c) this.blocks.remove(c); }
        return;
      }
      case 'door': {
        if (!this.running || !m.s || !Array.isArray(m.c)) return;
        const st = this.blocks.siteFrom(m.s); const [i, j, k, rot] = m.c.map((x: any) => x | 0);
        const c = this.blocks.get(st, i, j, k, rot); if (c) this.blocks.toggleDoor(c, m.d === 2 ? 2 : 1);
        return;
      }
      case 'time': if (net.role === 'guest' && this.running) this.time = +m.time; return;
      case 'chat': this.social.receive(m); return;
      case 'call': this.social.onSignal(m); return;
      case 'countries': if (this.running && Array.isArray(m.list)) { const on = this.countries.onChange; this.countries.onChange = () => { }; this.countries.set(m.list as Country[], this.world.terrain); this.countries.onChange = on; this.phone.refreshIf('countries'); } return;
      case 'planet': if (this.running) { this.renamePlanet(String(m.name), true); toast(`🪐 El planeta ahora se llama ${this.meta.name}`); } return;
    }
  }

  private addRemote(id: string, name: string, skin: string) {
    const tex = loadSkinTexture(skin && skin.startsWith('data:image') ? skin : currentSkinURL());
    const av = buildAvatar(tex);
    caster(av.root);
    const tag = nameTag(name); av.root.add(tag);
    this.scene.add(av.root);
    const p = this.player.pos.clone();
    this.remotes.set(id, { id, name, avatar: av, tex, tag, pos: p.clone(), target: p.clone(), fwd: this.player.fwd.clone(), pitch: 0, flying: false, swing: 0, walk: 0, seen: 0 });
    av.root.visible = false;
  }
  private removeRemote(id: string) {
    const r = this.remotes.get(id); if (!r) return;
    if (r.avatar) this.scene.remove(r.avatar.root);
    r.tex?.dispose(); (r.tag?.material as THREE.SpriteMaterial | undefined)?.map?.dispose();
    this.remotes.delete(id);
  }

  private updateNet(dt: number) {
    if (!net.active) return;
    const p = this.player;
    this.netT -= dt;
    if (this.netT <= 0) {
      this.netT = 0.1;
      net.send({ t: 'st', p: p.pos.toArray().map(v => +v.toFixed(2)), f: p.fwd.toArray().map(v => +v.toFixed(3)), pi: +p.pitch.toFixed(2), fl: p.flying ? 1 : 0, sw: this.swing > 0.6 ? 1 : 0 });
    }
    if (net.role === 'host') { this.timeT -= dt; if (this.timeT <= 0) { this.timeT = 5; net.send({ t: 'time', time: this.time }); } }
    for (const r of this.remotes.values()) {
      const av = r.avatar; if (!av) continue;
      if (!r.seen) continue;
      const k = 1 - Math.exp(-dt * 12);
      const before = r.pos.clone();
      if (r.pos.distanceTo(r.target) > 30) r.pos.copy(r.target); else r.pos.lerp(r.target, k);
      av.root.visible = true;
      av.root.position.copy(r.pos);
      const up = upAt(r.pos);
      const f = r.fwd.clone().addScaledVector(up, -r.fwd.dot(up)).normalize();
      const right = new THREE.Vector3().crossVectors(f, up).normalize();
      av.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right.negate(), up, f));
      const v = before.distanceTo(r.pos) / Math.max(dt, 1e-3);
      r.walk += dt * Math.min(v, 8) * 1.6;
      r.swing = Math.max(0, r.swing - dt * 4);
      animateAvatar(av, r.walk, Math.min(1, v / 4), r.swing, r.pitch, r.flying);
    }
  }

  // ------------------------------------------------------------------ chunk streaming
  private streamChunks(force = false) {
    const p = this.player.pos;
    const alt = p.length() - SEA_R;
    if (!force && alt > ATMO_H + 150) { this.queue.length = 0; return; } // only LOD in orbit
    const RD = this.settings.rd;
    const n = Math.ceil(RD / CHUNK) + 1;
    const pcx = Math.floor(p.x / CHUNK), pcy = Math.floor(p.y / CHUNK), pcz = Math.floor(p.z / CHUNK);
    const t = this.world.terrain;
    const want: Chunk[] = [];
    const wantKeys = new Set<string>();
    for (let cz = pcz - n; cz <= pcz + n; cz++) for (let cy = pcy - n; cy <= pcy + n; cy++) for (let cx = pcx - n; cx <= pcx + n; cx++) {
      if (!World.relevant(cx, cy, cz)) continue;
      const mx = (cx + 0.5) * CHUNK, my = (cy + 0.5) * CHUNK, mz = (cz + 0.5) * CHUNK;
      const dist = Math.hypot(mx - p.x, my - p.y, mz - p.z);
      if (dist > RD + 28) continue;
      const k = chunkKey(cx, cy, cz);
      const has = this.world.chunks.get(k);
      if (!has && !this.world.opIndex.has(k)) {
        const cr = Math.hypot(mx, my, mz);
        const hc = t.height(mx / cr, my / cr, mz / cr);
        if (cr - 28 > SEA_R + Math.max(hc, 0) + 32) continue;                    // empty sky
        if (cr + 28 < SEA_R + hc - 36 && dist > 40) continue;                     // deep rock, out of sight
      }
      const c = has ?? this.world.ensureLazy(cx, cy, cz);
      c.dist = dist;
      wantKeys.add(k);
      if (!c.meshed || c.dirty) want.push(c);
    }
    want.sort((a, b) => a.dist - b.dist);
    this.queue = want;
    // unload far chunks
    for (const [k, c] of this.world.chunks) {
      if (wantKeys.has(k)) continue;
      const mx = (c.cx + 0.5) * CHUNK, my = (c.cy + 0.5) * CHUNK, mz = (c.cz + 0.5) * CHUNK;
      if (Math.hypot(mx - p.x, my - p.y, mz - p.z) > RD + 70) { this.disposeChunk(c); this.world.chunks.delete(k); }
    }
    U.uHole.value = alt < 200 ? Math.max(0, RD - 22) : 0;
  }

  private buildNext() {
    const c = this.queue.shift();
    if (!c) return;
    if (!c.generated) this.world.generateLazy(c);
    this.remesh(c);
  }

  private remesh(c: Chunk) {
    this.disposeChunk(c);
    c.dirty = false; c.meshed = true;
    const md = meshChunk(this.world, c);
    if (!md || md.idx.length === 0) { c.trees = []; return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(md.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(md.nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(md.col, 3));
    g.setAttribute('sky', new THREE.BufferAttribute(md.sky, 1));
    g.setAttribute('dug', new THREE.BufferAttribute(md.dug, 1));
    g.setIndex(new THREE.BufferAttribute(md.idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.termMat);
    caster(mesh);
    this.chunkGroup.add(mesh);
    c.mesh = mesh;
    const f = buildFlora(md.ground, this.world.terrain.seed, this.world.removedTrees, this.settings.grass && this.settings.q > 0);
    c.trees = f.trees;
    const grp = new THREE.Group();
    if (f.idx.length) {
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
      fg.setAttribute('normal', new THREE.Float32BufferAttribute(f.nor, 3));
      fg.setAttribute('color', new THREE.Float32BufferAttribute(f.col, 3));
      fg.setAttribute('sway', new THREE.Float32BufferAttribute(f.sway, 1));
      fg.setIndex(f.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(f.idx, 1) : new THREE.Uint16BufferAttribute(f.idx, 1));
      fg.computeBoundingSphere();
      const fm = new THREE.Mesh(fg, this.floraMat); caster(fm);
      grp.add(fm);
    }
    if (f.gidx.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(f.gpos, 3));
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(f.guv, 2));
      gg.setAttribute('color', new THREE.Float32BufferAttribute(f.gcol, 3));
      gg.setAttribute('sway', new THREE.Float32BufferAttribute(f.gsway, 1));
      gg.setIndex(f.gidx);
      gg.computeBoundingSphere();
      grp.add(new THREE.Mesh(gg, this.grassMat));
    }
    if (grp.children.length) { this.chunkGroup.add(grp); c.flora = grp; }
  }

  private disposeChunk(c: Chunk) {
    if (c.mesh) { this.chunkGroup.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; }
    if (c.flora) { this.chunkGroup.remove(c.flora); c.flora.children.forEach((m: any) => m.geometry.dispose()); c.flora = null; }
    c.meshed = false;
  }

  private nearbyTrees(p: THREE.Vector3, rad: number) {
    const out: any[] = [];
    const n = Math.ceil(rad / CHUNK);
    const pcx = Math.floor(p.x / CHUNK), pcy = Math.floor(p.y / CHUNK), pcz = Math.floor(p.z / CHUNK);
    for (let cz = pcz - n; cz <= pcz + n; cz++) for (let cy = pcy - n; cy <= pcy + n; cy++) for (let cx = pcx - n; cx <= pcx + n; cx++) {
      const c = this.world.get(cx, cy, cz);
      if (c) for (const t of c.trees) if (Math.abs(t.x - p.x) < rad && Math.abs(t.y - p.y) < rad && Math.abs(t.z - p.z) < rad) out.push(t);
    }
    return out;
  }

  // ------------------------------------------------------------------ frame
  private frame(now: number) {
    if (!this.running) return;
    requestAnimationFrame(t => this.frame(t));
    let dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    if (this.paused) { this.render(); return; }
    U.uTime.value += dt;
    const cr = this.meta.mode === 'creative';
    if (!(cr && this.mod.freeze)) this.time += dt;

    // streaming
    this.streamT -= dt;
    if (this.streamT < 0 || this.lastStream.distanceTo(this.player.pos) > 10) {
      this.streamT = 0.35; this.lastStream.copy(this.player.pos); this.streamChunks();
    }
    const budget = this.settings.q === 0 ? 5 : 8;
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budget) this.buildNext();

    // player
    const ctl = this.input.poll();
    const trees = this.nearbyTrees(this.player.pos, 4);
    if (this.travel) this.updateTravel(dt);
    else if (this.driving) this.driveFrame(dt, ctl);
    else this.player.update(dt, ctl, trees);
    this.vehicles?.idle(dt, this.driving);
    this.updateRoute(dt);

    // sun & sky
    const a = (this.time / DAY_LENGTH) * Math.PI * 2, tilt = 0.32;
    const sun = U.uSun.value.set(Math.cos(a) * Math.cos(tilt), Math.sin(tilt) * 0.6, Math.sin(a) * Math.cos(tilt)).normalize();
    const up = this.player.up;
    const dayP = THREE.MathUtils.smoothstep(up.dot(sun), -0.2, 0.25);

    this.updateCamera(dt);
    this.updateTarget();
    this.interact(dt);
    this.updateGhost();
    this.modern?.update(dt, this.player.pos);
    if ((this.cityCheck -= dt) < 0) {
      this.cityCheck = 1;
      const cc = this.cityAt(this.player.pos);
      if (cc?.id !== this.inCity) { this.inCity = cc?.id; if (cc) toast(`🏙 Bienvenido a ${cc.name}`); }
    }
    if (!cr) this.survival(dt);
    const pr = this.player.pos.length();
    const underground = SEA_R + this.world.terrain.height(up.x, up.y, up.z) - pr > 5;
    this.mobs.update(dt, this.player.pos, dayP, !cr || this.mod.mobs, !cr, (d, from, who) => this.damage(d, `Te atacó: ${who}`, from), this.player.altitude() < 120 && (!cr || this.mod.mobs), underground);
    this.updateParticles(dt);
    this.updateTorches(dt);
    this.phone.update(dt);
    this.updateNet(dt);

    // lights for standard materials (mobs, torches, hand)
    this.sunLight.position.copy(this.player.pos).addScaledVector(sun, 50);
    this.sunLight.target.position.copy(this.player.pos);
    this.sunLight.intensity = 1.3 * THREE.MathUtils.smoothstep(up.dot(sun), -0.05, 0.15);
    this.hemi.intensity = 0.15 + 0.5 * dayP;
    this.hemi.position.copy(up);

    // ambient sound
    const sp = this.player.vel.length();
    this.sfx.ambient(this.player.altitude() > 30 ? 0.6 : 0.25, this.player.flying ? sp : 0);

    this.saveT += dt;
    if (this.saveT > 30) { this.saveT = 0; this.save(); }
    this.updateHUD(dt);
    if (this.player.altitude() < 300) this.shadows.update(this.renderer, this.scene, this.player.pos, sun, up.dot(sun), this.fps < 35);
    else U.uShadowOn.value = 0;
    this.render();
  }

  private updateCamera(dt: number) {
    const p = this.player, cam = this.camera;
    p.eyePos(tv);
    const bob = Math.sin(p.bob * 2) * 0.04;
    tv.addScaledVector(p.up, bob);
    cam.up.copy(p.up);
    p.lookDir(tv2);
    if (this.camMode === 0) {
      cam.position.copy(tv);
      cam.lookAt(tv3.copy(tv).add(tv2));
    } else {
      // third person: pull the camera back (or in front) along the view ray, stopping at terrain
      const dir = this.camMode === 1 ? -1 : 1;
      const want = 4.2;
      const o = tv.clone();
      const ray = tv2.clone().multiplyScalar(dir);
      let dist = want;
      if (!this.player.noclip) { const h = this.world.raycast(o.x, o.y, o.z, ray.x, ray.y, ray.z, want); if (h >= 0) dist = Math.max(0.6, h - 0.3); }
      cam.position.copy(o).addScaledVector(ray, dist);
      cam.lookAt(o);
    }
    // character model
    const av = this.avatar;
    av.root.visible = this.camMode !== 0;
    if (av.root.visible) {
      av.root.position.copy(p.pos);
      const m = new THREE.Matrix4().makeBasis(p.right.clone().negate(), p.up, p.fwd);
      av.root.quaternion.setFromRotationMatrix(m);
      const hs = p.vel.clone().addScaledVector(p.up, -p.vel.dot(p.up)).length();
      this.walkPhase += dt * Math.min(hs, 8) * 1.6;
      animateAvatar(av, this.walkPhase, Math.min(1, hs / 4), this.swing, p.pitch, p.flying);
    }
    // dynamic clip planes: tight on the ground, huge in orbit
    const alt = Math.max(0, p.bodyAltitude());
    const r = p.pos.length();
    cam.near = alt > 600 ? Math.min(alt * 0.02, 50) : p.onMoon ? 0.2 : 0.08;
    cam.far = Math.max(3500, r + SEA_R * 2.5 + 4000);
    cam.updateProjectionMatrix();
    this.sky.position.copy(cam.position);
    this.sky.scale.setScalar(cam.far * 0.9);
    U.uCam.value.copy(cam.position);
    const under = this.player.headInWater;
    setFogFromSky(cam.position, U.uSun.value, under);
    // celestial bodies
    const sun = U.uSun.value;
    this.clouds.userData.rot.value += dt * 0.0006;
    sortClouds(this.clouds, cam.position.length());
    this.blocks.update();
    const fade = THREE.MathUtils.smoothstep(alt, 60, 260);
    (this.atmo.material as THREE.ShaderMaterial).uniforms.uFade.value = fade;
    // hand animation
    this.swing = Math.max(0, this.swing - dt * 4);
    const s = Math.sin(this.swing * Math.PI);
    this.hand.position.set(0.3, -0.28 + Math.sin(p.bob * 2) * 0.015 - s * 0.05, -0.5 - s * 0.1);
    this.hand.rotation.set(0.1 - s * 0.9, 0.15, 0);
    this.hand.visible = !this.paused && this.camMode === 0 && !this.photoMode;
    const hid = this.inv.heldId();
    if (hid !== this.handId) this.setHandItem(hid);
    $('waterfx').style.opacity = under ? '1' : '0';
  }

  private setHandItem(id: number) {
    this.handId = id;
    if (this.handItem) { this.hand.remove(this.handItem); this.handItem = null; }
    if (this.avatarItem) { this.avatarItem.parent?.remove(this.avatarItem); this.avatarItem = null; }
    const d = item(id); if (!d) return;
    let o: THREE.Object3D;
    if (d.block) { o = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.018), new THREE.MeshLambertMaterial({ map: (() => { const tx = new THREE.TextureLoader().load(itemIcon(d.id)); tx.colorSpace = THREE.SRGBColorSpace; return tx; })() })); o.rotation.set(0.1, 0.9, 0); }
    else if (d.mat) { o = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), new THREE.MeshLambertMaterial({ color: d.color, emissive: d.mat === M.LAMP ? 0x806020 : 0 })); o.rotation.set(0.35, 0.6, 0); }
    else if (d.id === I.ROCKET) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.26, 10), new THREE.MeshLambertMaterial({ color: 0xeeeeee })); g.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 10), new THREE.MeshLambertMaterial({ color: 0xe53935 })); nose.position.y = 0.175; g.add(nose);
      for (let k = 0; k < 3; k++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.07, 0.05), new THREE.MeshLambertMaterial({ color: 0xe53935 })); f.position.set(Math.cos(k * 2.1) * 0.045, -0.1, Math.sin(k * 2.1) * 0.045); f.rotation.y = -k * 2.1; g.add(f); }
      g.rotation.x = -0.3; o = g;
    }
    else if (d.tool || d.id === I.STICK || d.id === I.TORCH) {
      const g = new THREE.Group();
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.4, 5), new THREE.MeshLambertMaterial({ color: 0x6b4d2e }));
      g.add(h);
      if (d.tool) {
        const head = new THREE.Mesh(d.tool.type === 'sword' ? new THREE.BoxGeometry(0.03, 0.45, 0.012) : new THREE.BoxGeometry(d.tool.type === 'pick' ? 0.3 : 0.12, 0.06, 0.03), new THREE.MeshLambertMaterial({ color: d.color }));
        head.position.y = d.tool.type === 'sword' ? 0.35 : 0.18; g.add(head);
      }
      if (d.id === I.TORCH) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffb030 })); f.position.y = 0.22; g.add(f); }
      g.rotation.x = -0.7;
      o = g;
    } else if (d.id === I.PHONE) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.15, 0.009), new THREE.MeshLambertMaterial({ color: 0x15181f })));
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.136), new THREE.MeshBasicMaterial({ color: 0x3d7dff }));
      scr.position.z = 0.0047; g.add(scr);
      const cam = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.003, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }));
      cam.rotation.x = Math.PI / 2; cam.position.set(-0.022, 0.055, -0.006); g.add(cam);
      g.rotation.set(-0.35, -0.35, -0.1);
      o = g;
    } else o = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), new THREE.MeshLambertMaterial({ color: d.color }));
    o.position.set(0, 0.05, -0.32);
    if (d.id === I.PHONE) o.position.set(-0.02, 0.02, -0.24);
    this.hand.add(o); this.handItem = o;
    // third-person copy in the character's right hand
    const o2 = o.clone(); o2.position.set(0, 0, 0.05); o2.rotation.set(d.tool ? Math.PI / 2 : 0, 0, 0); o2.scale.setScalar(1.6);
    this.avatar.hand.add(o2); this.avatarItem = o2;
  }

  renderNow() { this.render(); }

  private render() {
    this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------------ targeting & interaction
  private updateTarget() {
    const p = this.player, cr = this.meta.mode === 'creative';
    const reach = cr ? 12 : 6;
    const o = p.eyePos(tv), d = p.lookDir(tv2).normalize();
    const tg = this.target; tg.kind = 'none';
    let best = reach;
    const mp = this.mobs.pick(o, d, reach);
    if (mp) { best = mp.t; tg.kind = 'mob'; tg.mob = mp.m; tg.d = mp.t; tg.p.copy(o).addScaledVector(d, mp.t); }
    for (const t of this.nearbyTrees(o, reach + 4)) {
      const info = TREE_INFO[t.type];
      const tt = rayTree(o, d, t, info.r * t.scale + 0.25, Math.max(1, info.h * t.scale * 0.75));
      if (tt >= 0 && tt < best) { best = tt; tg.kind = 'tree'; tg.tree = t; tg.d = tt; tg.p.copy(o).addScaledVector(d, tt); }
    }
    const hit = this.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, best);
    if (hit >= 0 && hit < best) {
      tg.kind = 'terrain'; tg.d = hit; tg.p.copy(o).addScaledVector(d, hit);
      const n = [0, 0, 0]; this.world.normal(tg.p.x, tg.p.y, tg.p.z, n); tg.n.set(n[0], n[1], n[2]);
      best = hit;
    }
    const bh = this.blocks.raycast(o, d, best);
    if (bh && bh.t < best) { tg.kind = 'block'; tg.d = bh.t; tg.p.copy(bh.p); tg.n.copy(bh.n); tg.cell = bh.cell; best = bh.t; }
    const ch = this.modern?.raycast(o, d, best);
    if (ch && ch.t < best) { tg.kind = 'city'; tg.d = ch.t; tg.p.copy(o).addScaledVector(d, ch.t); tg.n.copy(ch.n); best = ch.t; }
    const vh = this.driving ? null : this.vehicles?.pick(o, d, best);
    if (vh && vh.t < best) { tg.kind = 'car'; tg.car = vh.v; tg.d = vh.t; tg.p.copy(o).addScaledVector(d, vh.t); best = vh.t; }
    // brush preview
    const held = item(this.inv.heldId());
    this.brush.visible = false; // no wireframe sphere: the dig/place spot is shown by the crosshair only
    if (this.brush.visible) {
      const r = this.brushRadius(!!held?.mat);
      this.brush.scale.setScalar(r);
      this.brush.position.copy(tg.p);
      if (held?.mat) this.brush.position.addScaledVector(tg.n, r * 0.55);
      (this.brush.material as THREE.MeshBasicMaterial).color.setHex(held?.mat ? 0x7fd0ff : 0xffffff);
    }
    // label
    let label = '';
    if (tg.kind === 'mob') label = `${this.mobs.name(tg.mob)} ❤${Math.max(0, Math.ceil(tg.mob.hp))}`;
    else if (tg.kind === 'tree') label = TREE_NAMES[tg.tree.type];
    else if (tg.kind === 'terrain') label = MATS[this.materialAt(tg.p)].name;
    else if (tg.kind === 'block') label = BLOCK_NAMES[tg.cell!.t];
    else if (tg.kind === 'car') label = 'Carro · toca ✋ para subir';
    else if (tg.kind === 'city') label = tg.n.dot(tg.p.clone().normalize()) > 0.7 ? 'Calle' : 'Edificio';
    $('target').textContent = label;
  }

  private brushRadius(placing: boolean) {
    if (this.meta.mode === 'creative') return this.mod.brush * (placing ? 0.8 : 1);
    return placing ? 0.8 : 0.85; // small, precise holes
  }

  /** Material at a world point (placed or natural). */
  materialAt(p: THREE.Vector3): M {
    const m = this.world.matAt(p.x, p.y, p.z);
    if (m) return m;
    const r = p.length();
    const t = this.world.terrain;
    const s = t.surface(p.x / r, p.y / r, p.z / r);
    return t.naturalMat(p.x, p.y, p.z, Math.max(0, SEA_R + s.h - r + 0.3), s.biome);
  }

  private interact(dt: number) {
    const cr = this.meta.mode === 'creative';
    const tg = this.target;
    this.actCd -= dt;
    const held = this.inv.held();
    const hd = item(held?.id ?? 0);
    let progress = 0;
    if (this.photoMode) { this.input.useQueued = false; $('digarc').setAttribute('stroke-dashoffset', '119.4'); return; }
    if (this.driving) { if (this.input.useQueued) { this.input.useQueued = false; this.exitCar(); } return; }
    if (this.input.digging && tg.kind !== 'none') {
      if (tg.kind === 'mob') { if (this.actCd <= 0) this.attack(tg.mob); }
      else if (tg.kind === 'tree') {
        const key = 't' + tg.tree.id;
        if (this.digTarget !== key) { this.digTarget = key; this.digAcc = 0; }
        const axe = hd?.tool?.type === 'axe' ? hd.tool.speed : 1;
        const per = cr ? 0.12 : tg.tree.type === TT.ROCK ? (hd?.tool?.type === 'pick' ? 0.5 : 1.4) : 0.65 / Math.sqrt(axe);
        this.digAcc += dt; progress = this.digAcc / per;
        if (this.digAcc >= per) { this.digAcc = 0; this.chop(tg.tree, cr); }
      } else if (tg.kind === 'city') {
        // streets and buildings can't be dug
      } else if (tg.kind === 'car') {
        const key = 'car';
        if (this.digTarget !== key) { this.digTarget = key; this.digAcc = 0; }
        const per = cr ? 0.3 : 1.2;
        this.digAcc += dt; progress = this.digAcc / per;
        if (this.digAcc >= per) { this.digAcc = 0; this.vehicles!.remove(tg.car!); this.sfx.chop(); if (!cr) this.give(I.CAR, 1); toast('Recogiste el carro'); }
      } else if (tg.kind === 'block') {
        const c = tg.cell!; const key = 'b' + c.s.id + c.i + ',' + c.j + ',' + c.k;
        if (this.digTarget !== key) { this.digTarget = key; this.digAcc = 0; }
        const axe = hd?.tool?.type === 'axe' ? hd.tool.speed : 1;
        const per = cr ? (this.mod.instant ? 0.09 : 0.25) : 1.1 / Math.sqrt(axe);
        this.digAcc += dt; progress = this.digAcc / per;
        if (Math.random() < dt * 12) this.debris(tg.p, 0xb88a58, 2);
        if (this.digAcc >= per) { this.digAcc = 0; this.breakBlock(c, cr); }
      } else {
        const mat = this.materialAt(tg.p);
        const key = 'g' + Math.round(tg.p.x) + ',' + Math.round(tg.p.y) + ',' + Math.round(tg.p.z);
        if (this.digTarget !== key) { this.digTarget = key; this.digAcc = 0; }
        const tm = cr ? (this.mod.instant ? 0.09 : 0.25) : digTime(mat, held?.id ?? 0);
        if (!isFinite(tm)) { toast('Ese material es indestructible'); this.digAcc = 0; }
        else {
          this.digAcc += dt; progress = this.digAcc / tm;
          if (Math.random() < dt * 12) this.debris(tg.p, MATS[mat].color, 2);
          if (this.digAcc >= tm) { this.digAcc = 0; this.digTerrain(tg.p, mat, cr); }
        }
      }
      if (Math.random() < dt * 8) this.swing = 1;
    } else { this.digAcc = 0; this.digTarget = ''; }
    const arc = $('digarc');
    arc.setAttribute('stroke-dashoffset', String(119.4 * (1 - Math.min(1, progress))));
    $('digring').style.opacity = progress > 0.02 ? '1' : '0';

    if (this.input.useQueued) {
      this.input.useQueued = false;
      this.swing = 1;
      if (tg.kind === 'mob') { this.attack(tg.mob); return; }
      if (hd?.id === I.PHONE) { this.phone.open(); return; }
      if (hd?.id === I.ROCKET) { this.launchRocket(); return; }
      if (hd?.food !== undefined) { this.eat(hd.id, hd.food, cr); return; }
      if (tg.kind === 'tree' && tg.tree.type === TT.BERRY) { this.chop(tg.tree, cr); return; }
      if (tg.kind === 'block' && tg.cell!.door) { this.useDoor(tg.cell!); return; }
      if (tg.kind === 'block' && tg.cell!.t === BK.BED && !hd?.block) { this.useBed(tg.cell!); return; }
      if (tg.kind === 'car') { this.enterCar(tg.car!); return; }
      if ((tg.kind === 'terrain' || tg.kind === 'block' || tg.kind === 'city') && hd?.id === I.CAR) {
        const up = tg.p.clone().normalize();
        if (tg.n.dot(up) < 0.5) { toast('Pon el carro en el suelo'); return; }
        this.vehicles!.add(tg.p.clone().addScaledVector(up, 0.1), this.player.fwd);
        this.sfx.place(); if (!cr) this.inv.consumeHeld();
        toast('🚗 Toca el carro con ✋ para subir');
        return;
      }
      if ((tg.kind === 'terrain' || tg.kind === 'block' || tg.kind === 'city') && hd?.id === I.HOUSE) { this.placeHouse(cr); return; }
      if ((tg.kind === 'terrain' || tg.kind === 'block' || tg.kind === 'city') && hd?.block) { this.placeBlock(hd.block as BK, cr); return; }
      if ((tg.kind === 'terrain' || tg.kind === 'block' || tg.kind === 'city') && hd?.id === I.TORCH) {
        const p = tg.p.clone().addScaledVector(tg.n, 0.05);
        this.addTorch(p.x, p.y, p.z); this.sfx.place();
        if (net.active) net.send({ t: 'torch', x: p.x, y: p.y, z: p.z });
        if (!cr) this.inv.consumeHeld();
        return;
      }
      if (tg.kind === 'terrain' && hd?.mat) {
        const r = this.brushRadius(true);
        const c = tg.p.clone().addScaledVector(tg.n, r * 0.55);
        // don't entomb the player
        const pp = this.player.pos, up = this.player.up;
        const rel = c.clone().sub(pp); const along = THREE.MathUtils.clamp(rel.dot(up), 0, 1.8);
        const closest = pp.clone().addScaledVector(up, along);
        if (closest.distanceTo(c) < r + 0.35 && !this.player.noclip) { toast('Demasiado cerca de ti'); return; }
        const op = { x: c.x, y: c.y, z: c.z, r, add: true, mat: hd.mat };
        const touched = this.world.sculpt(op);
        if (net.active) net.send({ t: 'op', op, lamp: hd.mat === M.LAMP });
        for (const ch of touched) this.remesh(ch);
        if (hd.mat === M.LAMP) this.addTorch(c.x, c.y, c.z, true);
        this.sfx.place();
        if (!cr) this.inv.consumeHeld();
        return;
      }
      if (tg.kind === 'terrain' && !hd) { /* bare-hand tap on ground: quick dig stroke */ }
    }
  }

  /** Where the held panel would go: a wall, floor, diagonal or sloped panel, depending on the chosen position. */
  private planBlock(t: BK): { st: Site; i: number; j: number; k: number; a: number; cells: [number, BK][]; door: number; err?: string } | null {
    const tg = this.target, B = this.blocks, p = this.player;
    const door = (t as number) === 5 ? 1 : 0; // "Puerta": a door frame with its door
    if (door) t = BK.DOOR;
    if (tg.kind !== 'terrain' && tg.kind !== 'block' && tg.kind !== 'city') return null;
    if (isSolidPiece(t)) return this.planPiece(t);
    const q = tg.p.clone().addScaledVector(tg.n, 0.05);
    let st = tg.kind === 'block' ? tg.cell!.s : B.siteNear(q);
    if (!st) { const g = tg.p.clone(); st = B.makeSite(g.setLength(g.length() - 0.15), p.fwd); }
    const [x, y, z] = B.local(st, q);
    const lf = p.lookDir(new THREE.Vector3());
    const lr = lf.dot(st.r), lu = lf.dot(st.u), lfw = lf.dot(st.f);
    let mode = BUILD_MODES[this.buildMode];
    if (t === BK.DOOR && (mode === 'Suelo' || mode === 'Inclinada')) mode = 'Pared';
    const wallAx = Math.abs(lfw) >= Math.abs(lr) ? 0 : 1;
    let a = mode === 'Suelo' ? 2
      : mode === 'Diagonal' ? (Math.abs(lfw - lr) >= Math.abs(lfw + lr) ? 3 : 4)
        : mode === 'Inclinada' ? (wallAx === 0 ? (lfw > 0 ? 5 : 6) : (lr > 0 ? 7 : 8))
          : mode === 'Auto' && t === BK.PLANKS && Math.abs(lu) > 0.72 ? 2 : wallAx;
    let i: number, j: number, k: number;
    if (a === 2) { i = Math.floor(x + 0.5); k = Math.floor(z + 0.5); j = Math.round(y - 0.05); }
    else if (a === 0) { i = Math.floor(x + 0.5); k = Math.round(z + 0.5); j = Math.floor(y + 0.02); }
    else if (a === 1) { i = Math.round(x + 0.5); k = Math.floor(z + 0.5); j = Math.floor(y + 0.02); }
    else { i = Math.floor(x + lr * 0.3 + 0.5); k = Math.floor(z + lfw * 0.3 + 0.5); j = Math.floor(y + 0.02); }
    const cellsAt = (jj: number): [number, BK][] => t === BK.DOOR ? [[jj, BK.DOOR], [jj + 1, BK.DOOR_TOP]] : [[jj, t]];
    const free = () => cellsAt(j).every(([jj]) => !B.get(st!, i, jj, k, a));
    // aiming at a panel that is already there: walls stack up, floors extend forward, slopes climb on
    if (!free()) {
      if (a === 2) { if (Math.abs(lr) > Math.abs(lfw)) i += Math.sign(lr); else k += Math.sign(lfw); }
      else if (a >= 5) { if (a === 5) k++; else if (a === 6) k--; else if (a === 7) i++; else i--; j++; }
      else j += t === BK.DOOR ? 2 : 1;
    }
    const cells = cellsAt(j);
    const plan = { st, i, j, k, a, cells, door } as { st: Site; i: number; j: number; k: number; a: number; cells: [number, BK][]; door: number; err?: string };
    if (!free()) plan.err = 'Ahí ya hay una tabla';
    else if (!p.noclip && cells.some(([jj, tt]) => B.blocksBody(p.pos, 0.3, 1.8, st!, i, jj, k, tt, a))) plan.err = 'Demasiado cerca de ti';
    return plan;
  }

  /** Stairs and beds: they fill the cell on top of what you aim at, facing away from you. */
  private planPiece(t: BK) {
    const tg = this.target, B = this.blocks, p = this.player;
    const q = tg.p.clone().addScaledVector(tg.n, 0.3);
    let st = tg.kind === 'block' ? tg.cell!.s : B.siteNear(q);
    if (!st) { const g = tg.p.clone(); st = B.makeSite(g.setLength(g.length() - 0.05), p.fwd); }
    const [x, y, z] = B.local(st, q);
    const lf = p.fwd, lr = lf.dot(st.r), lfw = lf.dot(st.f);
    const a = Math.abs(lfw) >= Math.abs(lr) ? (lfw > 0 ? 9 : 10) : (lr > 0 ? 11 : 12);
    const i = Math.floor(x + 0.5), k = Math.floor(z + 0.5), j = Math.floor(y + 0.05);
    const plan = { st, i, j, k, a, cells: [[j, t]] as [number, BK][], door: 0 } as { st: Site; i: number; j: number; k: number; a: number; cells: [number, BK][]; door: number; err?: string };
    // a bed also covers the next cell along its length
    const dk = t === BK.BED ? (a === 9 ? [0, 1] : a === 10 ? [0, -1] : [0]) : [0], di = t === BK.BED ? (a === 11 ? [0, 1] : a === 12 ? [0, -1] : [0]) : [0];
    let busy = false;
    for (const ii of di) for (const kk of dk) for (let aa = 9; aa <= 12; aa++) if (B.get(st, i + ii, j, k + kk, aa)) busy = true;
    if (busy) plan.err = 'Ahí ya hay algo';
    else if (!p.noclip && B.blocksBody(p.pos, 0.3, 1.8, st, i, j, k, t, a)) plan.err = 'Demasiado cerca de ti';
    return plan;
  }

  /** Lie down in a bed: it becomes your respawn point, and at night you sleep until morning. */
  private useBed(c: Cell) {
    const B = this.blocks, ctr = B.center(c, new THREE.Vector3());
    this.spawn.copy(ctr).addScaledVector(ctr.clone().normalize(), 0.7);
    const h = gameDate(this.time, this.player.pos).hour;
    if (h >= 19 || h < 6) {
      if (net.role === 'guest') { toast('🛏 Punto de reaparición fijado · solo el anfitrión puede pasar la noche'); return; }
      const fade = document.createElement('div');
      fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity .8s;z-index:50;pointer-events:none;display:flex;align-items:center;justify-content:center;color:#fff;font:600 22px system-ui';
      fade.textContent = '💤 Durmiendo...';
      document.body.appendChild(fade);
      requestAnimationFrame(() => { fade.style.opacity = '1'; });
      setTimeout(() => {
        let t = timeForHour(this.time, this.player.pos, 7);
        while (t <= this.time) t += DAY_LENGTH;
        this.time = t;
        if (net.active) net.send({ t: 'time', time: this.time });
        for (const m of [...this.mobs.list]) if (MOBS[m.type].burns) this.mobs.remove(m);
        fade.style.opacity = '0';
        setTimeout(() => fade.remove(), 900);
        toast('☀️ ¡Buenos días! Tu cama es tu punto de reaparición');
      }, 1400);
    } else toast('🛏 Punto de reaparición fijado · puedes dormir de noche (19:00–6:00)');
    this.sfx.place();
  }

  /** A ready-made wooden house (4 × 4 m) in front of you: floor, walls with a door and windows, ceiling, a gabled roof and a bed. */
  private placeHouse(cr: boolean) {
    const tg = this.target, B = this.blocks, p = this.player;
    const up = tg.p.clone().normalize();
    if (tg.n.dot(up) < 0.5) { toast('Pon la casa sobre el suelo'); return; }
    // the front wall goes 1 m past the spot you aim at; the house is centred on your line of sight
    const o = tg.p.clone().addScaledVector(p.fwd.clone().addScaledVector(up, -p.fwd.dot(up)).normalize(), 1.5);
    o.setLength(o.length() - 0.1);
    // the floor sits at the ground height in the middle; the plot is levelled: earth above it is dug out, holes below are filled
    const st = B.makeSite(o, p.fwd);
    const mid = o.clone().addScaledVector(st.r, -0.5).addScaledVector(st.f, 1.5).addScaledVector(st.u, 4);
    const dm = this.world.raycast(mid.x, mid.y, mid.z, -st.u.x, -st.u.y, -st.u.z, 12);
    if (dm >= 0) st.o.addScaledVector(st.u, 4 - dm - 0.05);
    const touched = new Set<Chunk>();
    const sculpt = (op: Op) => { for (const c of this.world.sculpt(op)) touched.add(c); if (net.active) net.send({ t: 'op', op }); };
    for (let i = -2; i <= 1; i++) for (let k = 0; k <= 3; k++) {
      const q = st.o.clone().addScaledVector(st.r, i).addScaledVector(st.f, k);
      sculpt({ x: q.x + st.u.x * 0.6, y: q.y + st.u.y * 0.6, z: q.z + st.u.z * 0.6, r: 0.9, add: false, mat: 0, pit: 0.75 });
      const f = q.clone().addScaledVector(st.u, -1.25);
      sculpt({ x: f.x, y: f.y, z: f.z, r: 1.2, add: true, mat: M.DIRT }); // packed earth: no grass through the floor
    }
    for (const c of touched) this.remesh(c);
    B.sites.push(st);
    const cells: [number, number, number, BK, number, number][] = []; // i j k type ori door
    const I0 = -2, I1 = 1, K0 = 0, K1 = 3;
    for (let i = I0; i <= I1; i++) for (let k = K0; k <= K1; k++) { cells.push([i, 0, k, BK.PLANKS, 2, 0]); cells.push([i, 2, k, BK.PLANKS, 2, 0]); }
    for (let i = I0; i <= I1; i++) {
      // front: door in the middle-left, a window to the right; back: two windows
      if (i === -1) { cells.push([i, 0, K0, BK.DOOR, 0, 1]); cells.push([i, 1, K0, BK.DOOR_TOP, 0, 1]); }
      else { cells.push([i, 0, K0, BK.PLANKS, 0, 0]); cells.push([i, 1, K0, i === 1 ? BK.WINDOW : BK.PLANKS, 0, 0]); }
      cells.push([i, 0, K1 + 1, BK.PLANKS, 0, 0]); cells.push([i, 1, K1 + 1, i === I0 || i === I1 ? BK.WINDOW : BK.PLANKS, 0, 0]);
      // roof: two slopes meeting over the middle
      cells.push([i, 2, K0, BK.PLANKS, 5, 0]); cells.push([i, 3, K0 + 1, BK.PLANKS, 5, 0]);
      cells.push([i, 2, K1, BK.PLANKS, 6, 0]); cells.push([i, 3, K1 - 1, BK.PLANKS, 6, 0]);
    }
    for (let k = K0; k <= K1; k++) for (const i of [I0, I1 + 1]) { cells.push([i, 0, k, BK.PLANKS, 1, 0]); cells.push([i, 1, k, k === 1 || k === 2 ? BK.WINDOW : BK.PLANKS, 1, 0]); }
    // the gable ends: walls under the roof
    for (const i of [I0, I1 + 1]) for (const k of [K0 + 1, K1 - 1]) cells.push([i, 2, k, BK.PLANKS, 1, 0]);
    // a bed in the back corner
    cells.push([I1, 0, K1 - 1, BK.BED, 9, 0]);
    for (const [i, j, k, t, a, d] of cells) {
      B.add(st, i, j, k, t, a, d);
      if (net.active) net.send({ t: 'blk', a: 1, s: B.siteData(st), c: [i, j, k, t, a, d] });
    }
    this.sfx.place();
    toast('🏠 ¡Casa lista! Toca la puerta con ✋ para abrirla');
    if (!cr) this.inv.consumeHeld();
  }

  /** Puts the held panel where the preview shows it. */
  private placeBlock(t: BK, cr: boolean) {
    const pl = this.planBlock(t), B = this.blocks;
    if (!pl) return;
    if (pl.err) { toast(pl.err); return; }
    if (!B.sites.includes(pl.st)) B.sites.push(pl.st);
    for (const [jj, tt] of pl.cells) {
      B.add(pl.st, pl.i, jj, pl.k, tt, pl.a, pl.door);
      if (net.active) net.send({ t: 'blk', a: 1, s: B.siteData(pl.st), c: [pl.i, jj, pl.k, tt, pl.a, pl.door] });
    }
    this.sfx.place();
    if (!cr) this.inv.consumeHeld();
  }

  /** The city you are in, if any. */
  cityAt(p: THREE.Vector3) { return this.cities.find(c => c.dir.angleTo(p) * SEA_R < cityRadius(c)); }

  // ---------------------------------------------------------------- driving
  private enterCar(v: Vehicle) {
    this.driving = v; this.camBeforeDrive = this.camMode; this.camMode = 1;
    this.player.flying = false; this.player.vel.set(0, 0, 0);
    this.player.fwd.copy(v.fwd); this.player.pitch = -0.25;
    let sp = document.getElementById('speedo');
    if (!sp) { sp = document.createElement('div'); sp.id = 'speedo'; $('hud').appendChild(sp); }
    sp.classList.remove('hidden');
    toast('🚗 Joystick / WASD para manejar · ✋ o salto para bajar');
    this.sfx.place();
  }
  exitCar() {
    const v = this.driving; if (!v) return;
    this.driving = null; this.camMode = this.camBeforeDrive;
    v.speed = 0;
    const up = v.pos.clone().normalize(), side = new THREE.Vector3().crossVectors(v.fwd, up).normalize();
    this.player.pos.copy(v.pos).addScaledVector(side, -2).addScaledVector(up, 1.2);
    this.player.vel.set(0, 0, 0);
    document.getElementById('speedo')?.classList.add('hidden');
  }
  private driveFrame(dt: number, ctl: { mx: number; mz: number; look: [number, number]; jump: boolean }) {
    const v = this.driving!, p = this.player;
    if (ctl.jump) { this.exitCar(); return; }
    const turn = this.vehicles!.drive(v, dt, { throttle: ctl.mz, steer: ctl.mx });
    const up = v.pos.clone().normalize();
    p.up.copy(up);
    // the view turns with the car; you can still look around
    p.fwd.addScaledVector(up, -p.fwd.dot(up)).normalize();
    p.right.crossVectors(p.fwd, up).normalize();
    const [dx, dy] = ctl.look; ctl.look[0] = 0; ctl.look[1] = 0;
    const yaw = turn + dx;
    if (yaw) { p.fwd.multiplyScalar(Math.cos(yaw)).addScaledVector(p.right, Math.sin(yaw)).normalize(); p.right.crossVectors(p.fwd, up).normalize(); }
    p.pitch = Math.max(-1.2, Math.min(0.8, p.pitch - dy));
    p.pos.copy(v.pos).addScaledVector(up, 0.35).addScaledVector(v.fwd, -0.4);
    p.vel.set(0, 0, 0); p.grounded = true;
    const sp = document.getElementById('speedo'); if (sp) sp.textContent = `${Math.round(Math.abs(v.speed) * 3.6)} km/h`;
  }

  // ---------------------------------------------------------------- route arrows
  /** Blue arrows on the ground from you to the destination chosen in Maps. */
  private updateRoute(dt: number) {
    const nav = this.phone.nav;
    if (!this.routeMesh) {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0.75); sh.lineTo(0.7, 0.05); sh.lineTo(0.32, 0.05); sh.lineTo(0.32, -0.7); sh.lineTo(-0.32, -0.7); sh.lineTo(-0.32, 0.05); sh.lineTo(-0.7, 0.05); sh.closePath();
      const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI); // lies flat, points along +z
      const m = new THREE.MeshBasicMaterial({ color: 0x2f8bff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
      this.routeMesh = new THREE.InstancedMesh(g, m, 48); this.routeMesh.frustumCulled = false; this.routeMesh.renderOrder = 5;
      this.routeMesh.count = 0; this.scene.add(this.routeMesh);
    }
    const rm = this.routeMesh;
    if (!nav || this.paused) { rm.visible = !!nav && rm.visible; if (!nav) rm.count = 0; return; }
    rm.visible = true;
    (rm.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.3 * Math.sin(U.uTime.value * 4);
    if ((this.routeT -= dt) > 0) return;
    this.routeT = 0.25;
    const a = this.player.pos.clone().normalize(), b = nav.pos.clone().normalize();
    const total = a.angleTo(b) * SEA_R;
    const n = Math.min(48, Math.floor((total - 3) / 3.5));
    const axis = new THREE.Vector3().crossVectors(a, b);
    if (axis.lengthSq() < 1e-12 || n <= 0) { rm.count = 0; return; }
    axis.normalize();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), d = new THREE.Vector3();
    let k = 0;
    for (let i = 0; i < n; i++) {
      const s = 3 + i * 3.5;
      d.copy(a).applyAxisAngle(axis, s / SEA_R);
      const up = d.clone();
      // ground (or street) height under the arrow
      const top = d.clone().multiplyScalar(this.player.pos.length() + 40);
      const h = this.world.raycast(top.x, top.y, top.z, -up.x, -up.y, -up.z, 120);
      let r = h >= 0 ? top.length() - h : SEA_R;
      r = Math.max(r, SEA_R);
      const ch = this.modern?.raycast(top, up.clone().negate(), 120);
      if (ch) r = Math.max(r, top.length() - ch.t);
      const pos = up.clone().multiplyScalar(r + 0.12);
      const fwd = new THREE.Vector3().crossVectors(axis, up).normalize(); // direction of travel
      const x = new THREE.Vector3().crossVectors(up, fwd);
      m.makeBasis(x, up, fwd); q.setFromRotationMatrix(m);
      m.compose(pos, q, new THREE.Vector3(1, 1, 1));
      rm.setMatrixAt(k++, m);
    }
    rm.count = k; rm.instanceMatrix.needsUpdate = true;
  }

  /** Opens or closes a door you tap. */
  private useDoor(c: Cell) {
    const d = this.blocks.toggleDoor(c);
    this.sfx.place();
    if (net.active) net.send({ t: 'door', s: this.blocks.siteData(c.s), c: [c.i, c.t === BK.DOOR_TOP ? c.j - 1 : c.j, c.k, c.rot], d });
  }

  /** Next panel position (R key or the ↻ button). */
  cycleBuildMode() {
    this.buildMode = (this.buildMode + 1) % BUILD_MODES.length;
    this.updateRotBtn(true);
    toast(`Posición: ${BUILD_MODES[this.buildMode]}`);
  }
  private rotShown = false;
  private updateRotBtn(force = false) {
    const d = item(this.inv.heldId());
    const show = !!d?.block && this.running;
    if (show !== this.rotShown || force) {
      this.rotShown = show;
      $('bRot').classList.toggle('hidden', !show);
      $('bRot').innerHTML = `↻<small>${BUILD_MODES[this.buildMode]}</small>`;
    }
  }
  /** Transparent preview of where the held panel will go. */
  private updateGhost() {
    this.updateRotBtn();
    const d = item(this.inv.heldId());
    const onDoor = this.target.kind === 'block' && !!this.target.cell?.door;
    const pl = d?.block && !this.paused && this.running && !onDoor ? this.planBlock(d.block as BK) : null;
    const g = this.ghostMesh;
    if (!pl) { g.visible = false; this.ghostKey = ''; return; }
    const key = `${pl.st.id}|${pl.i},${pl.j},${pl.k},${pl.a},${d!.block}`;
    if (key !== this.ghostKey) { this.ghostKey = key; g.geometry.dispose(); g.geometry = this.blocks.ghost(pl.st, pl.i, pl.k, pl.a, pl.cells, pl.door); }
    (g.material as THREE.MeshBasicMaterial).color.set(pl.err ? 0xff5040 : 0xfff2c0);
    g.visible = true;
  }

  private breakBlock(c: Cell, cr: boolean) {
    const B = this.blocks;
    const p = B.toWorld(c.s, c.i, c.j, c.k, c.rot === 1 ? 0 : 0.5, c.rot === 2 ? 0.05 : 0.5, c.rot === 0 ? 0 : 0.5, new THREE.Vector3());
    const t = c.t === BK.DOOR_TOP ? BK.DOOR : c.t;
    if (net.active) {
      net.send({ t: 'blk', a: 0, s: B.siteData(c.s), c: [c.i, c.j, c.k, c.t, c.rot] });
    }
    B.remove(c);
    this.debris(p, 0xb88a58, 14);
    this.sfx.chop();
    if (!cr) this.give(t === BK.WINDOW ? I.WINDOW_BLOCK : t === BK.DOOR ? (c.door ? I.DOOR_LEAF : I.DOOR_BLOCK) : t === BK.STAIRS ? I.STAIRS : t === BK.BED ? I.BED : I.PLANK_BLOCK, 1);
  }

  private digTerrain(p: THREE.Vector3, mat: M, cr: boolean) {
    const r = this.brushRadius(false);
    if (p.length() < CORE_R + 2) { toast('Has llegado al núcleo de basalto'); return; }
    // small brushes dig a clean pit with straight earth walls and the turf left at the rim; big creative brushes stay round
    const op: Op = { x: p.x, y: p.y, z: p.z, r, add: false, mat: 0 };
    if (r <= 1.6) { op.r = Math.min(0.7, r * 0.7); op.pit = 0.8; }
    const touched = this.world.sculpt(op);
    if (net.active) net.send({ t: 'op', op });
    for (const c of touched) this.remesh(c);
    this.debris(p, MATS[mat].color, 12);
    this.sfx.dig(MATS[mat].tool === 'pick');
    // remove torches caught in the brush
    for (const t of [...this.torches]) if (Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) < r + 0.3) this.removeTorch(t, !cr);
    if (cr) return;
    const held = this.inv.heldId();
    const hd = item(held);
    if (hd?.tool && (hd.tool.type === MATS[mat].tool)) { if (this.inv.wear()) toast('¡Tu herramienta se rompió!'); }
    this.exhaustion += 0.05;
    if (!canHarvest(mat, held)) { toast(`Necesitas un pico mejor para obtener ${MATS[mat].name.toLowerCase()}`); return; }
    const drop = mineDrop(mat);
    if (drop > 0) { this.give(drop, 1); }
    if (mat === M.GRASS && Math.random() < 0.08) this.give(I.WHEAT, 1);
    if (mat === M.STONE && Math.random() < 0.05) this.give(I.FLINT, 1);
  }

  private chop(t: any, cr: boolean) {
    const info = TREE_INFO[t.type];
    this.sfx.chop();
    this.debris(new THREE.Vector3(t.x, t.y, t.z).addScaledVector(new THREE.Vector3(t.ux, t.uy, t.uz), 1), t.type === TT.ROCK ? 0x777777 : 0x6b4d2e, 6);
    if (!cr) {
      const held = item(this.inv.heldId());
      t.hp -= held?.tool?.type === 'axe' || (held?.tool?.type === 'pick' && t.type === TT.ROCK) ? 2 : 1;
      if (held?.tool) this.inv.wear();
      if (t.hp > 0) return;
    }
    // felled
    this.world.removedTrees.add(t.id);
    if (net.active) net.send({ t: 'tree', id: t.id, x: t.x, y: t.y, z: t.z });
    const c = this.world.get(Math.floor(t.x / CHUNK), Math.floor(t.y / CHUNK), Math.floor(t.z / CHUNK));
    if (c) this.remesh(c);
    if (cr) return;
    if (info.wood) this.give(M.WOOD, Math.max(1, Math.round(info.wood * t.scale)));
    if (t.type === TT.OAK && Math.random() < 0.5) this.give(I.APPLE, 1 + (Math.random() < 0.3 ? 1 : 0));
    if (t.type === TT.JUNGLE || t.type === TT.PALM) this.give(I.FIBER, 2);
    if (t.type === TT.BERRY) this.give(I.BERRIES, 2 + (Math.random() * 3 | 0));
    if (t.type === TT.ROCK) this.give(M.STONE, 3);
    if (t.type === TT.DEAD) this.give(I.STICK, 2);
    if (t.type === TT.CACTUS) this.give(I.FIBER, 1);
  }

  private attack(m: any) {
    const cr = this.meta.mode === 'creative';
    this.actCd = 0.45; this.swing = 1;
    const hd = item(this.inv.heldId());
    const dmg = cr ? 100 : hd?.tool ? hd.tool.dmg : 1.5;
    const drops = this.mobs.hit(m, dmg, this.player.pos);
    this.sfx.hit();
    if (hd?.tool && !cr) this.inv.wear();
    if (drops && !cr) for (const [id, n] of drops) this.give(id, n);
  }

  private eat(id: number, food: number, cr: boolean) {
    if (!cr && this.hunger >= 20) { toast('No tienes hambre'); return; }
    this.hunger = Math.min(20, this.hunger + food);
    if (id === I.MEAT && Math.random() < 0.3) { toast('La carne cruda te sentó mal'); this.hunger = Math.max(0, this.hunger - 2); }
    this.sfx.eat();
    if (!cr) this.inv.consumeHeld();
    toast(`Comiste: ${item(id)?.name}`);
  }

  give(id: number, n: number) {
    const left = this.inv.add(id, n);
    if (left < n) { toast(`+${n - left} ${item(id)?.name}`); this.sfx.pickup(); }
    if (left > 0) toast('Inventario lleno');
  }

  // ------------------------------------------------------------------ torches & lights
  addTorch(x: number, y: number, z: number, lamp = false) {
    const g = new THREE.Group();
    if (!lamp) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.6, 5), new THREE.MeshLambertMaterial({ color: 0x6b4d2e }));
      stick.position.y = 0.3; g.add(stick);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
      flame.position.y = 0.66; flame.scale.y = 1.5; g.add(flame);
    }
    g.position.set(x, y, z);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tv.set(x, y, z).normalize());
    caster(g);
    this.torchGroup.add(g);
    this.torches.push({ x, y, z, obj: g });
  }

  private removeTorch(t: Torch, refund: boolean) {
    this.torchGroup.remove(t.obj);
    this.torches.splice(this.torches.indexOf(t), 1);
    if (refund) this.give(I.TORCH, 1);
  }

  private updateTorches(dt: number) {
    const cam = this.camera.position;
    const L = U.uL.value; let n = 0;
    if (this.inv.heldId() === I.TORCH) { L[n++].set(cam.x, cam.y, cam.z, 9); }
    const sorted = this.torches.map(t => ({ t, d: (t.x - cam.x) ** 2 + (t.y - cam.y) ** 2 + (t.z - cam.z) ** 2 })).sort((a, b) => a.d - b.d);
    for (const { t, d } of sorted) {
      if (n >= 8 || d > 70 * 70) break;
      const fl = 10.5 + Math.sin(U.uTime.value * 9 + t.x) * 0.4 + Math.sin(U.uTime.value * 23 + t.z) * 0.25;
      const up = tv.set(t.x, t.y, t.z).normalize();
      L[n++].set(t.x + up.x * 0.7, t.y + up.y * 0.7, t.z + up.z * 0.7, fl);
    }
    U.uLN.value = n;
  }

  // ------------------------------------------------------------------ particles
  private debris(p: THREE.Vector3, color: number, n: number) {
    for (let i = 0; i < n; i++) {
      if (this.pData.length >= 200) this.pData.shift();
      const up = p.clone().normalize();
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4).addScaledVector(up, 3);
      (this.pData as any).push({ p: p.clone(), v, life: 0.6 + Math.random() * 0.5, c: color });
    }
  }

  private updateParticles(dt: number) {
    const pos = this.particles.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.particles.geometry.attributes.color as THREE.BufferAttribute;
    let i = 0;
    for (const q of [...this.pData]) {
      q.life -= dt;
      if (q.life <= 0) { this.pData.splice(this.pData.indexOf(q), 1); continue; }
      const up = tv.copy(q.p).normalize();
      q.v.addScaledVector(up, -18 * dt);
      q.p.addScaledVector(q.v, dt);
      if (this.world.density(q.p.x, q.p.y, q.p.z) > 0) q.v.multiplyScalar(-0.2);
      const c = (q as any).c as number;
      pos.setXYZ(i, q.p.x, q.p.y, q.p.z);
      col.setXYZ(i, ((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
      i++;
    }
    this.particles.geometry.setDrawRange(0, i);
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  // ------------------------------------------------------------------ survival
  private survival(dt: number) {
    const p = this.player;
    // hunger
    const moving = p.vel.length() > 0.5 && p.grounded;
    this.exhaustion += dt * (0.012 + (moving ? 0.01 : 0) + (this.input.c.sprint && moving ? 0.03 : 0));
    if (this.exhaustion > 1) { this.exhaustion -= 1; this.hunger = Math.max(0, this.hunger - 1); }
    if (this.hunger <= 0) { this.starveT += dt; if (this.starveT > 4) { this.starveT = 0; this.damage(1, 'Moriste de hambre'); } }
    if (this.hunger >= 16 && this.health < 20) { this.regenT += dt; if (this.regenT > 3) { this.regenT = 0; this.health = Math.min(20, this.health + 1); this.exhaustion += 0.6; } }
    // oxygen
    if (p.headInWater) {
      this.oxygen = Math.max(0, this.oxygen - dt / 1.5);
      if (this.oxygen <= 0) { this.drownT += dt; if (this.drownT > 1) { this.drownT = 0; this.damage(2, 'Te ahogaste'); } }
    } else this.oxygen = Math.min(10, this.oxygen + dt * 4);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);
    $('vignette').style.opacity = String(Math.max(this.hurtFlash, this.health <= 4 ? 0.35 + Math.sin(U.uTime.value * 4) * 0.15 : 0));
  }

  private onLand(speed: number) {
    if (this.player.inWater) return;
    if (speed > 6) this.sfx.step(false);
    if (this.meta.mode === 'creative') return;
    if (speed > 13) this.damage(Math.round((speed - 13) * 0.9), 'Caíste desde muy alto');
  }

  damage(n: number, why: string, from?: THREE.Vector3) {
    if (this.meta.mode === 'creative' || this.health <= 0 || n <= 0) return;
    this.health -= n; this.hurtFlash = 1; this.sfx.hurt();
    if (from) this.player.vel.add(this.player.pos.clone().sub(from).normalize().multiplyScalar(6)).addScaledVector(this.player.up, 3);
    if (this.health <= 0) {
      this.health = 0;
      this.paused = true; this.input.release();
      $('deathWhy').textContent = why;
      show('death');
    }
  }

  respawn() {
    hide('death');
    this.health = 20; this.hunger = 20; this.oxygen = 10;
    this.player.spawnAt(this.spawn);
    this.streamChunks(true);
    while (this.queue.length) this.buildNext();
    this.dropToGround();
    this.ensurePhone();
    this.paused = false;
  }

  // ------------------------------------------------------------------ HUD
  private bindHUD() {
    this.input.bindButton($('bJump'), 'jump');
    this.input.bindButton($('bDown'), 'down');
    this.input.bindButton($('bDig'), 'dig');
    this.input.bindButton($('bUse'), 'use');
    const rb = $('bRot');
    rb.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.cycleBuildMode(); });
    rb.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    window.addEventListener('keydown', e => { if (e.code === 'KeyR' && this.running && !this.paused && !(e.target instanceof HTMLInputElement)) this.cycleBuildMode(); });
    $('bFly').addEventListener('click', () => this.toggleFly());
    $('bCam').addEventListener('click', () => this.cycleCamera());
    window.addEventListener('keydown', e => { if (e.code === 'F5' || e.code === 'KeyV') { e.preventDefault(); if (this.running) this.cycleCamera(); } });
    window.addEventListener('keydown', e => {
      if (!this.running) return;
      if (e.code.startsWith('Digit')) { const n = +e.code.slice(5) - 1; if (n >= 0 && n < 9) { this.inv.sel = n; this.renderHotbar(); } }
    });
    window.addEventListener('wheel', e => { if (!this.running || this.paused) return; this.inv.sel = (this.inv.sel + (e.deltaY > 0 ? 1 : 8)) % 9; this.renderHotbar(); });
  }

  renderHotbar() {
    const hb = $('hotbar');
    hb.innerHTML = this.inv.slots.slice(0, 9).map((s, i) => slotHTML(s, i === this.inv.sel ? 'sel' : '')).join('');
    Array.from(hb.children).forEach((el, i) => {
      const pick = (e: Event) => { e.preventDefault(); e.stopPropagation(); this.inv.sel = i; this.renderHotbar(); this.sfx.ui(); const s = this.inv.slots[i]; if (s) toast(item(s.id)?.name ?? ''); };
      el.addEventListener('touchstart', pick, { passive: false });
      el.addEventListener('mousedown', pick);
    });
  }

  private hudT = 0;
  private updateHUD(dt: number) {
    this.hudT -= dt;
    const p = this.player;
    const alt = p.altitude();
    // orbit banner
    const space = alt > ATMO_H;
    if (space !== this.spaceShown) { this.spaceShown = space; $('space').classList.toggle('hidden', !space); if (space) this.sfx.whoosh(); }
    if (space) {
      const ma = p.pos.distanceTo(MOON_C) - MOON_R;
      $('space').textContent = this.travel ? `🚀 ${this.travel.toMoon ? 'Rumbo a la Luna' : 'Volviendo a ' + this.planetName()} · ${(p.vel.length() * 3.6).toFixed(0)} km/h`
        : p.onMoon && p.bodyAltitude() < 40 ? `🌕 En la Luna · gravedad 1/6 · ${this.planetName()} está a ${(alt / 1000).toFixed(1)} km`
        : `🚀 En el espacio · ${(alt / 1000).toFixed(2)} km sobre ${this.planetName()} · Luna a ${(Math.max(0, ma) / 1000).toFixed(2)} km · ${(p.vel.length() * 3.6).toFixed(0)} km/h`;
    }
    if (this.hudT > 0) return;
    this.hudT = 0.25;
    const r = p.pos.length();
    const s = this.world.terrain.surface(p.pos.x / r, p.pos.y / r, p.pos.z / r);
    const lon = Math.atan2(p.pos.z, p.pos.x);
    const gd = gameDate(this.time, p.pos);
    // longitude shown so that "east" is on your right when you face north (as on the in-game map)
    const lat = Math.asin(p.pos.y / r) * 180 / Math.PI, lonD = -lon * 180 / Math.PI;
    const ct = p.onMoon ? null : this.countries.at(p.pos);
    $('info').innerHTML = `<b>${this.placeName()}</b>${ct ? ` · <span style="color:${ct.color}">${ct.emblem} ${esc(ct.name)}</span>` : ''}<br/>Altitud ${(p.onMoon ? p.bodyAltitude() : alt).toFixed(0)} m · ${hhmm(gd)} · Día ${gd.day}<br/>` +
      `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lonD).toFixed(1)}°${lonD >= 0 ? 'E' : 'O'}` +
      (this.settings.fps ? `<br/>${this.fps} FPS · ${this.world.chunks.size} chunks` : '') +
      (p.flying ? `<br/>✈ Volando${this.mod.ultra ? ' ULTRA x' + this.mod.flySpeed : ''}` : '') +
      (net.active ? `<br/>👥 ${net.peers().length + 1} jugadores` : '');
    // crossing borders
    const cid = ct?.id ?? null;
    if (this.lastCountry !== undefined && cid !== this.lastCountry) {
      if (ct) { toast(`${ct.emblem} Bienvenido a ${ct.name}`); this.sfx.pickup(); }
      else { const prev = this.countries.list.find(c => c.id === this.lastCountry); if (prev) toast(`Saliste de ${prev.name} · territorio libre`); }
    }
    this.lastCountry = cid;
    if (this.meta.mode === 'survival') {
      const icons = (v: number, cls: string, max = 10) => { let h = ''; for (let i = 0; i < max; i++) { const x = v - i * 2; h += `<span class="${cls} ${x >= 2 ? '' : x >= 1 ? 'half' : 'empty'}"></span>`; } return h; };
      $('hearts').innerHTML = icons(this.health, 'heart');
      $('foods').innerHTML = icons(this.hunger, 'food');
      $('bubbles').innerHTML = p.headInWater || this.oxygen < 10 ? icons(this.oxygen * 2, 'bub') : '';
    }
    $('bDown').style.display = p.flying || p.inWater ? 'flex' : 'none';
  }

  // ------------------------------------------------------------------ inventory screens
  openInventory(tab?: string) {
    if (!this.running) return;
    this.paused = true; this.input.release();
    const cr = this.meta.mode === 'creative';
    const tabs = cr ? [['mat', 'Materiales'], ['tools', 'Herramientas'], ['misc', 'Objetos y comida'], ['bag', 'Mochila'], ['phone', '📱 Teléfono']] : [['bag', 'Mochila'], ['craft', 'Fabricar'], ['phone', '📱 Teléfono']];
    const cur = tab ?? tabs[0][0];
    if (cur === 'phone') { hide('inv'); this.phone.open(); return; }
    $('invTitle').textContent = cr ? 'Creativo' : 'Inventario';
    $('invTabs').innerHTML = tabs.map(([k, n]) => `<button data-t="${k}" class="${k === cur ? 'on' : ''}">${n}</button>`).join('');
    $('invTabs').querySelectorAll('button').forEach(b => b.addEventListener('click', () => this.openInventory((b as HTMLElement).dataset.t)));
    const body = $('invBody');
    const hotbarStrip = () => `<div class="hint">Barra rápida (toca para elegir el hueco de destino):</div><div class="grid" id="ihb">${this.inv.slots.slice(0, 9).map((s, i) => slotHTML(s, i === this.inv.sel ? 'sel' : '')).join('')}</div>`;
    if (cur === 'bag') {
      body.innerHTML = `<div class="cols"><div>${hotbarStrip()}<div class="hint" style="margin-top:12px">Mochila (toca dos huecos para intercambiarlos):</div><div class="grid" id="ibag">${this.inv.slots.slice(9).map(s => slotHTML(s)).join('')}</div></div>${cr ? '' : `<div><div class="hint">Fabricar rápido</div>${this.recipesHTML(true)}</div>`}</div>`;
      let picked = -1;
      const all = [...Array.from($('ihb').children), ...Array.from($('ibag').children)];
      all.forEach((el, idx) => el.addEventListener('click', () => {
        if (picked < 0) { picked = idx; el.classList.add('pick'); if (idx < 9) this.inv.sel = idx; }
        else { if (picked !== idx) this.inv.swap(picked, idx); picked = -1; this.openInventory('bag'); }
      }));
      this.bindRecipes();
    } else if (cur === 'craft') {
      body.innerHTML = this.recipesHTML(false); this.bindRecipes();
    } else {
      const ids = [...ITEMS.keys()].filter(id => cur === 'mat' ? !!item(id)!.mat : cur === 'tools' ? !!item(id)!.tool : !item(id)!.mat && !item(id)!.tool);
      body.innerHTML = `${hotbarStrip()}<div class="hint" style="margin-top:12px">Toca un objeto para ponerlo en el hueco seleccionado:</div><div class="grid" id="ipal">${ids.map(id => slotHTML({ id, n: 1 })).join('')}</div>`;
      Array.from($('ihb').children).forEach((el, i) => el.addEventListener('click', () => { this.inv.sel = i; this.openInventory(cur); }));
      Array.from($('ipal').children).forEach((el, i) => el.addEventListener('click', () => {
        const id = ids[i]; const d = item(id)!;
        this.inv.slots[this.inv.sel] = { id, n: d.stack, d: d.tool?.dur };
        this.inv.onChange?.(); this.sfx.ui(); toast(d.name);
        this.inv.sel = (this.inv.sel + 1) % 9;
        this.openInventory(cur);
      }));
    }
    show('inv');
  }

  private recipesHTML(compact: boolean): string {
    return RECIPES.map((r, i) => {
      const ok = r.need.every(([id, n]) => this.inv.count(id) >= n);
      if (compact && !ok) return '';
      const need = r.need.map(([id, n]) => `<span><img src="${itemIcon(id)}"/> ${n} ${item(id)?.name}</span>`).join(' + ');
      return `<div class="recipe ${ok ? '' : 'no'}"><img src="${itemIcon(r.out)}" width="36"/><b>${r.n > 1 ? r.n + '× ' : ''}${item(r.out)?.name}</b><div class="need">${need}${r.station === 'furnace' ? ' <small>🔥</small>' : ''}</div><button data-r="${i}" ${ok ? '' : 'disabled'}>Crear</button></div>`;
    }).join('') || '<div class="hint">Aún no puedes fabricar nada. Tala árboles (mantén pulsado sobre el tronco) para conseguir madera.</div>';
  }

  private bindRecipes() {
    $('invBody').querySelectorAll<HTMLElement>('button[data-r]').forEach(b => b.addEventListener('click', () => {
      const r = RECIPES[+b.dataset.r!];
      if (!r.need.every(([id, n]) => this.inv.count(id) >= n)) return;
      for (const [id, n] of r.need) this.inv.remove(id, n);
      this.give(r.out, r.n);
      const tab = $('invTabs').querySelector('.on') as HTMLElement | null;
      this.openInventory(tab?.dataset.t);
    }));
  }

  closeOverlay() { this.paused = false; }

  // ------------------------------------------------------------------ mod menu (creative only)
  openMod() {
    if (this.meta.mode !== 'creative') return;
    this.paused = true; this.input.release();
    const m = this.mod;
    const tog = (k: keyof typeof m, label: string, sub = '') => `<div class="set"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><button class="tog ${m[k] ? 'on' : ''}" data-k="${k}"></button></div>`;
    const rng = (k: keyof typeof m, label: string, min: number, max: number, step: number) => `<div class="set"><span>${label}<small id="mv_${k}">${m[k]}</small></span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${m[k]}"/></div>`;
    const biomeChips: [string, Biome[]][] = [['🏜 Desierto', [Biome.DESERT]], ['🌴 Selva', [Biome.JUNGLE]], ['🌲 Taiga', [Biome.TAIGA]], ['❄ Tundra', [Biome.TUNDRA]],
      ['⛰ Montañas', [Biome.MOUNTAIN, Biome.SNOW_PEAK]], ['🌾 Pradera', [Biome.PLAINS]], ['🌳 Bosque', [Biome.FOREST, Biome.BIRCH]], ['🦒 Sabana', [Biome.SAVANNA]], ['🐸 Pantano', [Biome.SWAMP]], ['🏖 Playa', [Biome.BEACH]], ['🌊 Océano', [Biome.OCEAN, Biome.DEEP_OCEAN]]];
    $('modBody').innerHTML = `
      <button class="bigfly ${m.ultra ? 'on' : ''}" id="mUltra">${m.ultra ? '✅ VUELO ULTRA ACTIVADO' : '🚀 VOLAR ULTRA RÁPIDO'}</button>
      <div class="hint">Vuela hacia arriba para salir de la atmósfera y ver el planeta entero desde el espacio.</div>
      ${rng('flySpeed', 'Velocidad de vuelo (x)', 2, 500, 1)}
      <div class="modsec">Movimiento</div>
      ${tog('noclip', 'Atravesar paredes', 'Mientras vuelas')}
      ${rng('walk', 'Velocidad al caminar', 1, 6, 0.5)}
      ${rng('jump', 'Súper salto', 1, 10, 0.5)}
      ${rng('gravity', 'Gravedad', 0.1, 2, 0.1)}
      <div class="modsec">Construcción</div>
      ${rng('brush', 'Tamaño del pincel', 0.6, 10, 0.2)}
      ${tog('instant', 'Excavar instantáneo')}
      <div class="chips"><button id="mBomb">💥 Explosión</button><button id="mHill">⛰ Crear colina</button><button id="mPillar">🗼 Torre de piedra</button><button id="mCrater">🕳 Cráter enorme</button></div>
      <div class="modsec">Mundo</div>
      ${tog('night', 'Visión nocturna')}
      ${tog('freeze', 'Congelar la hora')}
      <div class="set"><span>Hora del día<small id="mvHour"></small></span><input type="range" id="mHour" min="0" max="24" step="0.25"/></div>
      ${tog('mobs', 'Criaturas', 'Aparición de animales y sombras')}
      <div class="chips"><button id="mKill">☠ Eliminar criaturas</button></div>
      <div class="hint">Generar criatura cerca de ti:</div>
      <div class="chips">${MOBS.map((d, i) => `<button data-mob="${i}">${d.kind === 'hostile' ? '👹' : d.kind === 'neutral' ? '🐺' : '🐾'} ${d.name}</button>`).join('')}</div>
      <div class="modsec">Teletransporte</div>
      <div class="chips"><button id="mOrbit">🛰 Órbita</button><button id="mMoon">🌕 Luna</button><button id="mSpawn">🏠 Punto de inicio</button><button id="mAnti">🌍 Antípoda</button><button id="mNorth">🧭 Polo norte</button><button id="mSouth">🧭 Polo sur</button></div>
      <div class="chips" style="margin-top:6px">${biomeChips.map(([n], i) => `<button data-b="${i}">${n}</button>`).join('')}</div>
      <div class="modsec">Objetos</div>
      <div class="chips"><button id="mFull">📦 Llenar mochila</button><button id="mDia">💎 Kit de diamante</button></div>`;
    const body = $('modBody');
    body.querySelectorAll<HTMLElement>('.tog[data-k]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k as keyof typeof m; (m as any)[k] = !m[k]; b.classList.toggle('on', !!m[k]); this.applyMods(); this.sfx.ui();
    }));
    body.querySelectorAll<HTMLInputElement>('input[data-k]').forEach(r => r.addEventListener('input', () => {
      const k = r.dataset.k as keyof typeof m; (m as any)[k] = +r.value; $('mv_' + k).textContent = r.value; this.applyMods();
    }));
    $('mUltra').addEventListener('click', () => {
      m.ultra = !m.ultra;
      if (m.ultra) { this.player.flying = true; this.player.vel.addScaledVector(this.player.up, 30); }
      this.applyMods(); this.sfx.whoosh(); this.openMod();
      if (m.ultra) { hide('mod'); this.paused = false; toast('🚀 Vuelo ultra: mira hacia arriba y avanza'); }
    });
    const hr = $<HTMLInputElement>('mHour');
    const curHour = gameDate(this.time, this.player.pos).frac * 24;
    hr.value = String(curHour); $('mvHour').textContent = curHour.toFixed(1) + ' h';
    hr.addEventListener('input', () => { const h = Math.min(23.99, +hr.value); this.time = timeForHour(this.time, this.player.pos, h); $('mvHour').textContent = h.toFixed(1) + ' h'; });
    const tp = (p: THREE.Vector3 | null, msg: string) => this.teleportTo(p, msg);
    $('mOrbit').addEventListener('click', () => { const p = this.player.pos.clone().setLength(SEA_R + 1400); this.player.spawnAt(p); this.player.pitch = -1.4; this.player.flying = true; m.ultra = true; this.applyMods(); hide('mod'); this.paused = false; toast('🛰 En órbita: mira el planeta'); });
    $('mSpawn').addEventListener('click', () => tp(this.spawn.clone(), 'Punto de inicio'));
    $('mMoon').addEventListener('click', () => { const p = moonLandingSpot(Date.now() % 997); this.player.spawnAt(p); this.player.flying = false; this.player.vel.set(0, 0, 0); m.ultra = false; this.applyMods(); hide('mod'); this.paused = false; toast('🌕 Bienvenido a la Luna: salta, ¡aquí la gravedad es 1/6!'); this.sfx.whoosh(); });
    $('mAnti').addEventListener('click', () => tp(this.findBiomeSpot([Biome.PLAINS, Biome.FOREST, Biome.DESERT, Biome.SAVANNA, Biome.JUNGLE, Biome.TAIGA, Biome.BEACH, Biome.MOUNTAIN, Biome.TUNDRA, Biome.BIRCH, Biome.SWAMP], Date.now() % 9999, this.player.pos.clone().negate()), 'Al otro lado del planeta'));
    $('mNorth').addEventListener('click', () => tp(this.findBiomeSpot([Biome.TUNDRA, Biome.SNOW_PEAK, Biome.FROZEN_OCEAN, Biome.TAIGA], 7, new THREE.Vector3(0, 1, 0)), 'Polo norte'));
    $('mSouth').addEventListener('click', () => tp(this.findBiomeSpot([Biome.TUNDRA, Biome.SNOW_PEAK, Biome.FROZEN_OCEAN, Biome.TAIGA], 9, new THREE.Vector3(0, -1, 0)), 'Polo sur'));
    body.querySelectorAll<HTMLElement>('button[data-b]').forEach(b => b.addEventListener('click', () => {
      const [n, bs] = biomeChips[+b.dataset.b!];
      tp(this.findBiomeSpot(bs, (Date.now() % 99991) + 1, this.player.pos), n);
    }));
    const atTarget = () => this.target.kind !== 'none' ? this.target.p.clone() : this.player.pos.clone().addScaledVector(this.player.lookDir(new THREE.Vector3()), 8);
    const big = (r: number, add: boolean, mat = M.STONE, at?: THREE.Vector3) => { const c = at ?? atTarget(); const op = { x: c.x, y: c.y, z: c.z, r, add, mat }; const t = this.world.sculpt(op); for (const ch of t) this.remesh(ch); if (net.active) net.send({ t: 'op', op }); };
    $('mBomb').addEventListener('click', () => { big(6, false); this.sfx.splash(); hide('mod'); this.paused = false; });
    $('mCrater').addEventListener('click', () => { big(16, false); hide('mod'); this.paused = false; });
    $('mHill').addEventListener('click', () => { const c = atTarget(); big(9, true, M.GRASS, c.addScaledVector(c.clone().normalize(), -4)); hide('mod'); this.paused = false; });
    $('mPillar').addEventListener('click', () => { const c = atTarget(); const up = c.clone().normalize(); for (let i = 0; i < 12; i++) big(1.6, true, M.STONE, c.clone().addScaledVector(up, i * 1.5)); hide('mod'); this.paused = false; });
    $('mKill').addEventListener('click', () => { this.mobs.clear(); toast('Criaturas eliminadas'); });
    body.querySelectorAll<HTMLElement>('button[data-mob]').forEach(b => b.addEventListener('click', () => {
      const t = +b.dataset.mob! as MobType;
      const s = this.mobs.findSpot(this.player.pos, 3, 7, t === MobType.FISH);
      if (s) { this.mobs.spawn(t, s.pos); toast(MOBS[t].name); } else toast(t === MobType.FISH ? 'Acércate al mar' : 'No hay sitio aquí');
    }));
    $('mFull').addEventListener('click', () => { for (const id of ITEMS.keys()) if (item(id)!.mat) this.inv.add(id, 99); toast('Mochila llena'); });
    $('mDia').addEventListener('click', () => { for (const id of [I.DPICK, I.DAXE, I.DSHOVEL, I.DSWORD]) this.inv.add(id, 1); toast('Kit de diamante'); });
    show('mod');
  }
}

function tick() { return new Promise<void>(r => setTimeout(r, 0)); }

/** Ray vs. tree axis capsule; returns distance or -1. */
function rayTree(o: THREE.Vector3, d: THREE.Vector3, t: any, r: number, h: number): number {
  // sample along the ray (cheap & robust for short reach)
  for (let s = 0; s < 14; s += 0.15) {
    const x = o.x + d.x * s - t.x, y = o.y + d.y * s - t.y, z = o.z + d.z * s - t.z;
    const along = x * t.ux + y * t.uy + z * t.uz;
    if (along < -0.3 || along > h) continue;
    const px = x - t.ux * along, py = y - t.uy * along, pz = z - t.uz * along;
    if (px * px + py * py + pz * pz < r * r) return s;
  }
  return -1;
}

function esc(s: string) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)); }
