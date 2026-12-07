// In-game smartphone: Maps (map / satellite / globe, search, pins, turn-by-turn arrow), Camera
// (rear + selfie, zoom, flash), Photos (gallery stored in IndexedDB per world) and Clock & Calendar
// showing the game's own date and time.
import * as THREE from 'three';
import type { Game } from './game';
import { SEA_R, DAY_LENGTH } from './config';
import { Biome, BIOME_NAMES, M, groundColor, hexTo, Surface } from './terrain';
import { U } from './render';
import { $, toast, show, hide } from './ui';
import { net } from './net';
import { Country, COUNTRY_COLORS, EMBLEMS, centroid, areaM2, fmtArea, perimeter, isSimple, circlePts, containsDir } from './countries';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ------------------------------------------------------------------ game calendar
const WEEK = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MONTH_DAYS = 30; // 12 months × 30 days = 360-day year on Orbia

export interface GameDate {
  dayIndex: number; day: number; hour: number; minute: number; frac: number;
  weekday: number; dom: number; month: number; year: number;
}

/** Local solar date and time at a position (each longitude has its own hour, like on Earth). */
export function gameDate(time: number, pos: THREE.Vector3): GameDate {
  const lon = Math.atan2(pos.z, pos.x);
  const ld = time / DAY_LENGTH - lon / (Math.PI * 2) + 0.5;
  const dayIndex = Math.floor(ld), frac = ld - dayIndex;
  const hour = Math.floor(frac * 24), minute = Math.floor((frac * 24 - hour) * 60);
  const yd = ((dayIndex % 360) + 360) % 360;
  return {
    dayIndex, day: dayIndex + 1, hour, minute, frac,
    weekday: ((dayIndex % 7) + 7) % 7, dom: (yd % MONTH_DAYS) + 1, month: Math.floor(yd / MONTH_DAYS), year: 1 + Math.floor(dayIndex / 360),
  };
}
export const hhmm = (d: GameDate) => `${String(d.hour).padStart(2, '0')}:${String(d.minute).padStart(2, '0')}`;
export const dateLong = (d: GameDate) => `${WEEK[d.weekday]}, ${d.dom} de ${MONTHS[d.month]} · Año ${d.year}`;
export const dateShort = (d: GameDate) => `${WEEK[d.weekday].slice(0, 3)} ${d.dom} ${MONTHS[d.month].slice(0, 3)}`;

/** Sets the local hour at a position while keeping the current day. */
export function timeForHour(time: number, pos: THREE.Vector3, hour: number): number {
  const lon = Math.atan2(pos.z, pos.x);
  const d = gameDate(time, pos);
  return (d.dayIndex + hour / 24 - 0.5 + lon / (Math.PI * 2)) * DAY_LENGTH;
}

// ------------------------------------------------------------------ photo storage (IndexedDB, memory fallback)
export interface Photo { id: string; world: string; url: string; thumb: string; pos: number[]; place: string; when: string; real: number; }
let dbP: Promise<IDBDatabase | null> | null = null;
const memPhotos: Photo[] = [];
function db(): Promise<IDBDatabase | null> {
  if (!dbP) dbP = new Promise(res => {
    try {
      const rq = indexedDB.open('orbia-photos', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('photos', { keyPath: 'id' });
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbP;
}
async function store(mode: IDBTransactionMode) { const d = await db(); return d ? d.transaction('photos', mode).objectStore('photos') : null; }
const wrap = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export async function listPhotos(world: string): Promise<Photo[]> {
  try { const s = await store('readonly'); if (s) return (await wrap(s.getAll() as IDBRequest<Photo[]>)).filter(p => p.world === world).sort((a, b) => b.real - a.real); } catch { /* fall back */ }
  return memPhotos.filter(p => p.world === world).sort((a, b) => b.real - a.real);
}
async function addPhoto(p: Photo): Promise<boolean> {
  try { const s = await store('readwrite'); if (s) { await wrap(s.put(p)); return true; } } catch { /* fall back */ }
  memPhotos.push(p); return false;
}
async function delPhoto(id: string) {
  try { const s = await store('readwrite'); if (s) await wrap(s.delete(id)); } catch { /* ignore */ }
  const i = memPhotos.findIndex(p => p.id === id); if (i >= 0) memPhotos.splice(i, 1);
}
async function getPhoto(id: string): Promise<Photo | undefined> {
  try { const s = await store('readonly'); if (s) return await wrap(s.get(id) as IDBRequest<Photo | undefined>); } catch { /* fall back */ }
  return memPhotos.find(p => p.id === id);
}
/** Deletes every photo of a world (used when the world is deleted). */
export async function deleteWorldPhotos(world: string) { for (const p of await listPhotos(world)) await delPhoto(p.id); }

// ------------------------------------------------------------------ map colours
const MAP_COL: Record<number, number> = {
  [Biome.BEACH]: 0xf6ecc8, [Biome.PLAINS]: 0xcfe8b0, [Biome.FOREST]: 0xa3d08a, [Biome.BIRCH]: 0xbadf9c, [Biome.TAIGA]: 0xa5c6a2,
  [Biome.TUNDRA]: 0xeef2f6, [Biome.DESERT]: 0xf4e4b6, [Biome.SAVANNA]: 0xe8dea2, [Biome.JUNGLE]: 0x8ccb76, [Biome.SWAMP]: 0xa9bb8e,
  [Biome.MOUNTAIN]: 0xd8d3ca, [Biome.SNOW_PEAK]: 0xffffff, [Biome.OCEAN]: 0xa8d6f7, [Biome.DEEP_OCEAN]: 0x86c0ee, [Biome.FROZEN_OCEAN]: 0xd6ecf8,
};
const ZOOMS = [40, 100, 250, 600, 1400, 2250]; // view radius in metres (the planet's half circumference is ~2200 m)

interface Pin { name: string; pos: THREE.Vector3; kind: 'home' | 'photo' | 'saved' | 'dest' | 'search' | 'city'; photo?: string; }
interface SavedPin { name: string; p: number[]; }

type App = 'home' | 'maps' | 'photos' | 'clock' | 'viewer' | 'chats' | 'thread' | 'calls' | 'countries' | 'found';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

export class Phone {
  isOpen = false;
  app: App = 'home';
  nav: { name: string; pos: THREE.Vector3 } | null = null;
  camOn = false;
  private tickId = 0;
  private prevCam = 0;
  private prevFov = 75;
  // maps state
  private zoom = 2;
  private layer: 'map' | 'sat' | 'globe' = 'map';
  private center = new THREE.Vector3(1, 0, 0);   // unit direction at the map centre
  private follow = true;
  private sel: Pin | null = null;
  private photos: Photo[] = [];
  private job = 0;
  private wallpaper: string | null = null;
  private draw: number[][] | null = null;      // border being drawn on the map
  private editing: Country | null = null;       // country being founded / edited

  constructor(private g: Game) {
    $('phClose').addEventListener('click', () => this.close());
    $('phone').addEventListener('click', e => { if (e.target === $('phone')) this.close(); });
    $('phHome').addEventListener('click', () => this.openApp('home'));
    $('navX').addEventListener('click', () => { this.nav = null; $('nav').classList.add('hidden'); });
    $('camShot').addEventListener('click', () => this.shoot());
    $('camFlip').addEventListener('click', () => { this.g.camMode = this.g.camMode === 2 ? 0 : 2; this.g.sfx.ui(); });
    $('camExit').addEventListener('click', () => this.cameraOff(true));
    $('camThumb').addEventListener('click', () => { this.cameraOff(false); this.open('photos'); });
    const zm = $<HTMLInputElement>('camZoom');
    zm.addEventListener('input', () => { this.g.camera.fov = this.prevFov / +zm.value; this.g.camera.updateProjectionMatrix(); $('camZv').textContent = (+zm.value).toFixed(1) + '×'; });
  }

  private get worldId() { return this.g.meta.id; }
  private date() { return gameDate(this.g.time, this.g.player.pos); }

  // ------------------------------------------------------------------ open / close
  open(app: App = 'home') {
    if (!this.g.running) return;
    if (this.camOn) this.cameraOff(false);
    this.isOpen = true;
    this.g.paused = true; this.g.input.release(); document.exitPointerLock?.();
    this.wallpaper = localStorage.getItem('orbia.wall.' + this.worldId);
    show('phone');
    this.openApp(app);
    clearInterval(this.tickId);
    this.tickId = window.setInterval(() => this.tick(), 1000);
    this.tick();
    this.g.sfx.ui();
  }

  close() {
    this.isOpen = false; this.job++;
    clearInterval(this.tickId);
    hide('phone');
    if (['inv', 'mod', 'pause', 'death'].every(x => $(x).classList.contains('hidden'))) this.g.closeOverlay();
  }

  private tick() {
    const d = this.date();
    $('phTime').textContent = hhmm(d);
    if (this.app === 'home') { const t = document.getElementById('hwTime'); if (t) t.textContent = hhmm(d); const dd = document.getElementById('hwDate'); if (dd) dd.textContent = dateLong(d); }
    if (this.app === 'clock') this.drawClock();
  }

  private openApp(app: App) {
    this.app = app; this.job++;
    const body = $('phBody');
    body.className = 'ph-body app-' + app;
    if (app === 'home') this.home(body);
    else if (app === 'maps') this.maps(body);
    else if (app === 'photos') this.gallery(body);
    else if (app === 'clock') this.clock(body);
    else if (app === 'chats') this.g.social.renderList(body, k => this.openThread(k));
    else if (app === 'calls') this.g.social.renderCalls(body);
    else if (app === 'countries') this.countriesApp(body);
    else if (app === 'found') this.foundForm(body);
  }

  private openThread(k: string) {
    this.app = 'thread'; this.job++;
    const body = $('phBody'); body.className = 'ph-body app-thread';
    this.g.social.renderThread(body, k, () => this.openApp('chats'));
  }

  /** Opens a chat directly (e.g. from a notification). */
  openChat(k: string) { this.open('chats'); this.openThread(k); }

  /** Re-renders an app if it is on screen (after network updates). */
  refreshIf(app: App) { if (this.isOpen && this.app === app) this.openApp(app); }

  /** Unread-message badge on the home screen icon. */
  badge() {
    const n = this.g.social?.totalUnread() ?? 0;
    const b = document.getElementById('bdgChats'); if (b) { b.textContent = String(n); b.style.display = n ? '' : 'none'; }
    if (this.isOpen && (this.app === 'chats')) this.openApp('chats');
  }

  // ------------------------------------------------------------------ home screen
  private home(body: HTMLElement) {
    const d = this.date(), p = this.g.player;
    const r = p.pos.length(), s = this.g.world.terrain.surface(p.pos.x / r, p.pos.y / r, p.pos.z / r);
    const bg = this.wallpaper ? `background-image:url(${this.wallpaper})` : '';
    body.innerHTML = `<div class="ph-wall" style="${bg}"></div>
      <div class="ph-homegrid">
        <div class="ph-widget"><div class="hw-time" id="hwTime">${hhmm(d)}</div><div id="hwDate">${dateLong(d)}</div>
          <div class="hw-loc">📍 ${this.g.placeName()} · 🪐 ${esc(this.g.planetName())}${(() => { const c = this.g.countries.at(p.pos); return c ? ` · ${c.emblem} ${esc(c.name)}` : ''; })()}</div>
          ${net.active ? `<div class="hw-loc">👥 Partida local · ${net.peers().length + 1} jugadores</div>` : ''}
          ${this.nav ? `<div class="hw-loc">🧭 Ruta a ${this.nav.name}</div>` : ''}</div>
        <div class="ph-apps">
          <button data-app="maps"><i class="ic ic-maps"><svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z" fill="#fff"/><circle cx="12" cy="9" r="2.6" fill="#e2443a"/></svg></i>Mapas</button>
          <button data-app="camera"><i class="ic ic-cam"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="3" fill="#fff"/><path d="M8 7l1.5-3h5L16 7z" fill="#fff"/><circle cx="12" cy="13.5" r="4" fill="#333"/><circle cx="12" cy="13.5" r="2.2" fill="#6aa8ff"/></svg></i>Cámara</button>
          <button data-app="photos"><i class="ic ic-photos"><svg viewBox="0 0 24 24"><path d="M12 3a5 5 0 0 1 0 9z" fill="#f4b400"/><path d="M21 12a5 5 0 0 1-9 0z" fill="#0f9d58"/><path d="M12 21a5 5 0 0 1 0-9z" fill="#4285f4"/><path d="M3 12a5 5 0 0 1 9 0z" fill="#db4437"/></svg></i>Fotos</button>
          <button data-app="clock"><i class="ic ic-clock"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff"/><path d="M12 6v6l4 2" stroke="#222" stroke-width="2" fill="none" stroke-linecap="round"/></svg></i>Reloj</button>
          <button data-app="chats"><i class="ic ic-chat"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z" fill="#fff"/><path d="M8.6 7.8c.3-.6.6-.6.9-.6h.6c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.5.7c-.1.2-.2.3 0 .6a6.6 6.6 0 0 0 3 2.6c.3.1.5.1.6-.1l.8-.9c.2-.2.3-.2.6-.1l1.8.9c.3.1.4.2.4.4 0 .5-.2 1.4-1 1.8-.7.4-1.6.6-3.6-.3a10 10 0 0 1-4.4-4.2c-.8-1.4-.6-2.9-.6-3.7z" fill="#25a85a"/></svg><b class="bdg" id="bdgChats" style="display:none">0</b></i>Chats</button>
          <button data-app="calls"><i class="ic ic-calls"><svg viewBox="0 0 24 24"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" fill="#fff"/></svg></i>Teléfono</button>
          <button data-app="countries"><i class="ic ic-flag"><svg viewBox="0 0 24 24"><path d="M5 21V4" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M6 4h12l-2.5 4L18 12H6z" fill="#fff"/></svg></i>Países</button>
        </div>
      </div>`;
    body.querySelectorAll<HTMLElement>('[data-app]').forEach(b => b.addEventListener('click', () => {
      this.g.sfx.ui();
      const a = b.dataset.app!;
      if (a === 'camera') this.cameraOn(); else this.openApp(a as App);
    }));
    this.badge();
  }

  // ------------------------------------------------------------------ clock & calendar
  private clock(body: HTMLElement) {
    const d = this.date();
    const first = ((d.weekday - (d.dom - 1)) % 7 + 7) % 7;
    let cal = WEEK.map(w => `<b>${w[0]}</b>`).join('');
    for (let i = 0; i < first; i++) cal += '<span></span>';
    for (let k = 1; k <= MONTH_DAYS; k++) cal += `<span class="${k === d.dom ? 'today' : ''}">${k}</span>`;
    const real = new Date();
    body.innerHTML = `<div class="ph-head">Reloj y calendario</div>
      <div class="clk">
        <div><canvas id="clkC" width="300" height="300"></canvas><div class="clk-dig" id="clkD"></div><div class="hint" id="clkDate" style="text-align:center"></div></div>
        <div>
          <div class="cal-h">${MONTHS[d.month][0].toUpperCase() + MONTHS[d.month].slice(1)} · Año ${d.year}</div>
          <div class="cal">${cal}</div>
          <div class="clk-info">
            <div>☀️ Amanecer ≈ 06:00 · 🌙 Anochecer ≈ 18:00</div>
            <div>📅 Día ${d.day} en este mundo</div>
            <div>⏱ 1 día en ${esc(this.g.planetName())} = ${Math.round(DAY_LENGTH / 60)} min reales</div>
            <div>🌍 La hora depende de tu longitud: al otro lado del planeta es de noche</div>
            <div style="opacity:.6">Hora real del dispositivo: ${real.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          </div>
        </div>
      </div>`;
    this.drawClock();
  }

  private drawClock() {
    const c = document.getElementById('clkC') as HTMLCanvasElement | null; if (!c) return;
    const d = this.date();
    const g = c.getContext('2d')!, R = 140;
    g.clearRect(0, 0, 300, 300); g.save(); g.translate(150, 150);
    const day = d.hour >= 6 && d.hour < 18;
    const gr = g.createRadialGradient(0, -40, 20, 0, 0, R);
    gr.addColorStop(0, day ? '#fdfdfd' : '#2b3550'); gr.addColorStop(1, day ? '#dfe6ee' : '#141a2c');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    g.lineWidth = 4; g.strokeStyle = day ? '#9aa6b4' : '#55627e'; g.stroke();
    g.fillStyle = day ? '#222' : '#e8ecf5'; g.font = 'bold 22px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2; g.fillText(String(i), Math.sin(a) * (R - 28), -Math.cos(a) * (R - 28)); }
    g.font = '24px system-ui'; g.fillText(day ? '☀️' : '🌙', 0, 46);
    const hand = (a: number, len: number, w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(-Math.sin(a) * 12, Math.cos(a) * 12); g.lineTo(Math.sin(a) * len, -Math.cos(a) * len); g.stroke(); };
    const hf = d.frac * 24;
    hand(((hf % 12) / 12) * Math.PI * 2, R * 0.5, 7, day ? '#222' : '#fff');
    hand(((hf * 60) % 60) / 60 * Math.PI * 2, R * 0.75, 4, day ? '#444' : '#cdd6ea');
    g.fillStyle = '#e2443a'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill();
    g.restore();
    $('clkD').textContent = hhmm(d);
    $('clkDate').textContent = dateLong(d);
  }

  // ------------------------------------------------------------------ camera
  cameraOn() {
    hide('phone'); clearInterval(this.tickId); this.isOpen = false;
    this.camOn = true; this.g.photoMode = true;
    this.prevCam = this.g.camMode; this.g.camMode = 0;
    this.prevFov = this.g.camera.fov;
    $<HTMLInputElement>('camZoom').value = '1'; $('camZv').textContent = '1.0×';
    $('hud').classList.add('cam'); $('camui').classList.remove('hidden');
    this.g.closeOverlay();
    this.refreshThumb();
    toast('📷 Mueve la cámara con el dedo y pulsa el botón blanco');
  }

  cameraOff(backToPhone: boolean) {
    if (!this.camOn) return;
    this.camOn = false; this.g.photoMode = false;
    this.g.camMode = this.prevCam;
    this.g.camera.fov = this.prevFov; this.g.camera.updateProjectionMatrix();
    $('hud').classList.remove('cam'); $('camui').classList.add('hidden');
    if (backToPhone) this.open('home');
  }

  private async refreshThumb() {
    const ph = await listPhotos(this.worldId);
    const t = $<HTMLImageElement>('camThumb');
    if (ph[0]) { t.style.backgroundImage = `url(${ph[0].thumb})`; t.textContent = ''; } else { t.style.backgroundImage = ''; t.textContent = '🖼'; }
  }

  private async shoot() {
    const g = this.g;
    g.renderNow(); // capture right after drawing, while the WebGL buffer is still valid
    const src = g.renderer.domElement;
    const w = Math.min(1280, src.width), h = Math.round(src.height * w / src.width);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(src, 0, 0, w, h);
    const tw = 256, th = Math.round(h * tw / w);
    const tc = document.createElement('canvas'); tc.width = tw; tc.height = th;
    tc.getContext('2d')!.drawImage(c, 0, 0, tw, th);
    const fl = $('camFlash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
    g.sfx.shutter();
    const d = this.date(), p = g.player.pos;
    const r = p.length(), s = g.world.terrain.surface(p.x / r, p.y / r, p.z / r);
    const photo: Photo = {
      id: Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), world: this.worldId,
      url: c.toDataURL('image/jpeg', 0.86), thumb: tc.toDataURL('image/jpeg', 0.7),
      pos: p.toArray().map(x => +x.toFixed(1)), place: g.placeName().replace(/^\S+ (?=La Luna|Espacio)/, ''),
      when: `${dateShort(d)} · ${hhmm(d)} · Día ${d.day}`, real: Date.now(),
    };
    const persisted = await addPhoto(photo);
    $<HTMLElement>('camThumb').style.backgroundImage = `url(${photo.thumb})`; $('camThumb').textContent = '';
    toast(persisted ? '📸 Foto guardada en Fotos' : '📸 Foto tomada (no se guardará al cerrar el juego en este navegador)');
  }

  // ------------------------------------------------------------------ photos
  private async gallery(body: HTMLElement) {
    const job = this.job;
    body.innerHTML = `<div class="ph-head">Fotos <small id="gCount"></small></div><div class="gal" id="gal"><div class="hint">Cargando…</div></div>`;
    const ph = await listPhotos(this.worldId);
    if (job !== this.job) return;
    $('gCount').textContent = ph.length ? `${ph.length} foto${ph.length > 1 ? 's' : ''}` : '';
    const gal = $('gal');
    if (!ph.length) { gal.innerHTML = `<div class="hint" style="grid-column:1/-1;text-align:center;padding:30px">Aún no tienes fotos de este mundo.<br/>Abre la <b>Cámara</b> y haz tu primera foto.</div>`; return; }
    gal.innerHTML = ph.map(p => `<button data-id="${p.id}" style="background-image:url(${p.thumb})"><span>${p.place}</span></button>`).join('');
    gal.querySelectorAll<HTMLElement>('button[data-id]').forEach(b => b.addEventListener('click', () => this.viewer(b.dataset.id!)));
  }

  private async viewer(id: string) {
    const p = await getPhoto(id); if (!p) return;
    this.app = 'viewer'; this.job++;
    const body = $('phBody'); body.className = 'ph-body app-viewer';
    body.innerHTML = `<img class="pv-img" src="${p.url}"/>
      <div class="pv-bar"><button id="pvBack">‹ Fotos</button><div class="pv-info"><b>${p.place}</b><small>${p.when}</small></div>
      <button id="pvMap">🗺 Mapa</button><button id="pvWall">🖼 Fondo</button><button id="pvDl">⬇ Guardar</button><button id="pvDel" class="danger">🗑</button></div>`;
    $('pvBack').onclick = () => this.openApp('photos');
    $('pvMap').onclick = () => { this.center.fromArray(p.pos).normalize(); this.follow = false; this.zoom = 1; this.sel = { name: p.place, pos: new THREE.Vector3().fromArray(p.pos), kind: 'photo', photo: p.id }; this.openApp('maps'); };
    $('pvWall').onclick = () => {
      try { localStorage.setItem('orbia.wall.' + this.worldId, p.thumb.length < 60000 ? p.url.length < 400000 ? p.url : p.thumb : p.thumb); this.wallpaper = localStorage.getItem('orbia.wall.' + this.worldId); toast('Fondo de pantalla cambiado'); }
      catch { toast('No hay espacio para el fondo'); }
    };
    $('pvDl').onclick = () => { const a = document.createElement('a'); a.href = p.url; a.download = `orbia-${p.id}.jpg`; document.body.appendChild(a); a.click(); a.remove(); toast('Descargando la foto…'); };
    let armed = 0;
    $('pvDel').onclick = async () => {
      if (Date.now() - armed > 2500) { armed = Date.now(); $('pvDel').textContent = '¿Borrar?'; return; }
      await delPhoto(p.id); toast('Foto borrada'); this.openApp('photos');
    };
  }

  // ------------------------------------------------------------------ maps
  private pins(): Pin[] {
    const out: Pin[] = [{ name: 'Casa (punto de inicio)', pos: this.g.spawn.clone(), kind: 'home' }];
    for (const c of this.g.cities ?? []) out.push({ name: 'Ciudad ' + c.name, pos: c.dir.clone().multiplyScalar(SEA_R + 2), kind: 'city' });
    for (const s of this.savedPins()) out.push({ name: s.name, pos: new THREE.Vector3().fromArray(s.p), kind: 'saved' });
    for (const p of this.photos) out.push({ name: 'Foto · ' + p.place, pos: new THREE.Vector3().fromArray(p.pos), kind: 'photo', photo: p.id });
    if (this.nav) out.push({ name: this.nav.name, pos: this.nav.pos, kind: 'dest' });
    return out;
  }
  private savedPins(): SavedPin[] { try { return JSON.parse(localStorage.getItem('orbia.pins.' + this.worldId) || '[]'); } catch { return []; } }
  private setSavedPins(a: SavedPin[]) { localStorage.setItem('orbia.pins.' + this.worldId, JSON.stringify(a)); }

  private async maps(body: HTMLElement) {
    body.innerHTML = `<div class="mp">
      <canvas id="mpC"></canvas><canvas id="mpO"></canvas>
      <div class="mp-search"><button id="mpQ">🔍 Buscar un lugar o bioma…</button><button id="mpCity" class="mp-city hidden"></button></div>
      <div class="mp-btns"><button id="mpLayer" title="Capas">◧</button><button id="mpIn">＋</button><button id="mpOut">－</button><button id="mpMe" title="Mi ubicación">◎</button></div>
      <div class="mp-scale" id="mpScale"></div>
      <div class="mp-sheet hidden" id="mpSheet"></div>
      <div class="mp-list hidden" id="mpList"></div>
      <div class="mp-busy" id="mpBusy"></div>
      ${this.draw ? `<div class="mp-draw"><span id="mdInfo">Toca el mapa para marcar la frontera</span><button id="mdUndo">↶</button><button id="mdCircle" title="Zona alrededor de mí">◯ Aquí</button><button id="mdOk" class="go">✓ Listo</button><button id="mdX">✕</button></div>` : ''}
    </div>`;
    this.cityChip();
    if (this.draw) {
      $('mpQ').parentElement!.style.display = 'none';
      $('mdUndo').onclick = () => { this.draw!.pop(); this.drawInfo(); this.drawOverlay(); };
      $('mdX').onclick = () => { this.draw = null; this.editing = null; this.openApp('countries'); };
      $('mdCircle').onclick = () => { this.draw = circlePts(this.g.player.pos, 120); this.drawInfo(); this.renderMap(); };
      $('mdOk').onclick = () => {
        const d = this.draw!;
        if (d.length < 3) { toast('Marca al menos 3 puntos'); return; }
        const test: Country = { id: '', name: '', color: '', emblem: '', pts: d, founded: '', by: '' };
        if (!isSimple(test)) { toast('La frontera se cruza consigo misma: deshaz algún punto'); return; }
        if (areaM2(test) > 2 * Math.PI * SEA_R * SEA_R * 0.9) { toast('Ese país es demasiado grande'); return; }
        if (this.editing) this.editing.pts = d;
        else this.editing = { id: Date.now().toString(36), name: '', color: COUNTRY_COLORS[this.g.countries.list.length % COUNTRY_COLORS.length], emblem: EMBLEMS[this.g.countries.list.length % EMBLEMS.length], pts: d, founded: '', by: this.g.myName() };
        this.draw = null; this.openApp('found');
      };
      setTimeout(() => this.drawInfo(), 0);
    }
    if (this.follow) this.center.copy(this.g.player.pos).normalize();
    const cv = $<HTMLCanvasElement>('mpC'), ov = $<HTMLCanvasElement>('mpO');
    const box = cv.parentElement!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ov.width = box.clientWidth * dpr; ov.height = box.clientHeight * dpr;
    $('mpIn').onclick = () => { if (this.zoom > 0) { this.zoom--; this.renderMap(); } };
    $('mpOut').onclick = () => { if (this.zoom < ZOOMS.length - 1) { this.zoom++; this.renderMap(); } };
    $('mpMe').onclick = () => { this.follow = true; this.center.copy(this.g.player.pos).normalize(); this.renderMap(); };
    $('mpLayer').onclick = () => {
      this.layer = this.layer === 'map' ? 'sat' : this.layer === 'sat' ? 'globe' : 'map';
      toast(this.layer === 'map' ? 'Mapa' : this.layer === 'sat' ? 'Satélite' : 'Globo terráqueo'); this.renderMap();
    };
    $('mpQ').onclick = () => this.searchList();
    // drag to pan, tap to drop a pin
    let down: { x: number; y: number; c: THREE.Vector3 } | null = null, moved = false;
    ov.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, c: this.center.clone() }; moved = false; ov.setPointerCapture(e.pointerId); });
    ov.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 8) moved = true;
      if (moved) cv.style.transform = `translate(${dx}px,${dy}px)`;
    });
    ov.addEventListener('pointerup', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      const rect = ov.getBoundingClientRect();
      cv.style.transform = '';
      if (moved) {
        const R = this.viewR(), s = (2 * R) / Math.min(rect.width, rect.height);
        this.follow = false;
        if (this.layer === 'globe') { this.rotateCenter(-dx / (rect.width / 2) * 1.1, dy / (rect.height / 2) * 1.1, true); }
        else this.rotateCenter(-dx * s / SEA_R, dy * s / SEA_R, false);
        down = null; this.renderMap(); return;
      }
      down = null;
      const hit = this.unproject(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      if (!hit) return;
      if (this.draw) { this.draw.push(hit.toArray().map(x => +x.toFixed(6))); this.drawInfo(); this.drawOverlay(); this.g.sfx.ui(); return; }
      // tapping inside a country shows it
      const inC = [...this.g.countries.list].reverse().find(c => containsDir(c, hit));
      // tapping near an existing pin selects it
      const near = this.pins().map(p => ({ p, d: this.project(p.pos, rect.width, rect.height) })).filter(x => x.d && Math.hypot(x.d[0] - (e.clientX - rect.left), x.d[1] - (e.clientY - rect.top)) < 22);
      if (near[0]) this.select(near[0].p);
      else {
        const r = hit.clone(), t = this.g.world.terrain.surface(r.x, r.y, r.z);
        this.select({ name: BIOME_NAMES[t.biome] + (inC ? ` · ${inC.emblem} ${inC.name}` : ''), pos: r.multiplyScalar(SEA_R + Math.max(0, t.h) + 2), kind: 'search' });
      }
    });
    this.photos = await listPhotos(this.worldId);
    if (this.sel) this.select(this.sel); else this.renderMap();
  }

  private viewR() { return ZOOMS[this.zoom]; }

  private drawInfo() {
    const el = document.getElementById('mdInfo'); if (!el || !this.draw) return;
    const n = this.draw.length;
    if (n < 3) { el.textContent = n ? `${n} punto${n > 1 ? 's' : ''} · marca al menos 3` : 'Toca el mapa para marcar la frontera'; return; }
    const c: Country = { id: '', name: '', color: '', emblem: '', pts: this.draw, founded: '', by: '' };
    el.textContent = `${n} puntos · ${fmtArea(areaM2(c))}`;
  }

  /** Traces a polygon along great circles; returns false if part of it is hidden. */
  private tracePoly(g: CanvasRenderingContext2D, pts: number[][], W: number, H: number, close: boolean) {
    const A = new THREE.Vector3(), B = new THREE.Vector3(), axis = new THREE.Vector3();
    let started = false;
    const n = close ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      A.fromArray(pts[i]).normalize(); B.fromArray(pts[(i + 1) % pts.length]).normalize();
      const ang = A.angleTo(B); axis.crossVectors(A, B).normalize();
      const steps = Math.max(1, Math.ceil(ang * SEA_R / 25));
      for (let s = 0; s <= steps; s++) {
        const d = ang < 1e-6 ? A.clone() : A.clone().applyAxisAngle(axis, ang * s / steps);
        const pt = this.project(d, W, H);
        if (!pt) { started = false; continue; }
        if (!started) { g.moveTo(pt[0], pt[1]); started = true; } else g.lineTo(pt[0], pt[1]);
      }
    }
    if (close) g.closePath();
  }

  private drawCountries(g: CanvasRenderingContext2D, W: number, H: number) {
    for (const c of this.g.countries.list) {
      g.beginPath(); this.tracePoly(g, c.pts, W, H, true);
      g.globalAlpha = this.layer === 'map' ? 0.22 : 0.3; g.fillStyle = c.color; g.fill();
      g.globalAlpha = 1; g.lineWidth = 2.5; g.strokeStyle = c.color; g.setLineDash([7, 4]); g.stroke(); g.setLineDash([]);
      const cp = this.project(centroid(c), W, H);
      if (cp) {
        g.font = 'bold 13px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const label = `${c.emblem} ${c.name}`;
        g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.85)'; g.strokeText(label, cp[0], cp[1]);
        g.fillStyle = '#222'; g.fillText(label, cp[0], cp[1]);
      }
    }
    if (this.draw && this.draw.length) {
      g.beginPath(); this.tracePoly(g, this.draw, W, H, this.draw.length > 2);
      g.globalAlpha = 0.25; g.fillStyle = '#ff9800'; if (this.draw.length > 2) g.fill(); g.globalAlpha = 1;
      g.strokeStyle = '#ff6d00'; g.lineWidth = 3; g.stroke();
      for (const p of this.draw) { const pt = this.project(v1.fromArray(p), W, H); if (pt) { g.fillStyle = '#fff'; g.strokeStyle = '#ff6d00'; g.lineWidth = 2; g.beginPath(); g.arc(pt[0], pt[1], 5, 0, 7); g.fill(); g.stroke(); } }
    }
  }

  // ------------------------------------------------------------------ countries app
  private countriesApp(body: HTMLElement) {
    const list = this.g.countries.list;
    const here = this.g.countries.at(this.g.player.pos);
    body.innerHTML = `<div class="ph-head">Países</div>
      <div class="ct">
        <div class="ct-planet"><span>🪐</span><div><small>Tu planeta</small><b id="ctPlanet">${esc(this.g.planetName())}</b></div><button id="ctRen">✏ Renombrar</button></div>
        <div id="ctRenBox" class="hidden ct-ren"><input id="ctPlanetIn" maxlength="28" value="${esc(this.g.planetName())}"/><button id="ctPlanetOk">Guardar</button></div>
        <div class="hint" style="color:#556;margin:6px 2px">${here ? `Estás en <b>${here.emblem} ${esc(here.name)}</b>.` : 'Estás en territorio libre.'} ${net.active ? 'Los países se comparten con tu partida local.' : ''}</div>
        <button class="ct-new" id="ctNew">＋ Fundar un país</button>
        ${list.map(c => `<div class="ct-item"><span class="flag" style="background:${c.color}">${c.emblem}</span>
          <div class="ct-mid"><b>${esc(c.name)}</b><small>${fmtArea(areaM2(c))} · frontera ${(perimeter(c) / 1000).toFixed(2)} km · fundado ${esc(c.founded)}${c.by ? ' por ' + esc(c.by) : ''}${c.capital ? ' · capital ' + esc(c.capital) : ''}</small></div>
          <button data-go="${c.id}" title="Ver en el mapa">🗺</button><button data-ed="${c.id}" title="Editar">✏</button><button data-del="${c.id}" title="Borrar">🗑</button></div>`).join('') || '<div class="hint" style="color:#778;padding:14px 4px">Aún no hay países en este planeta. Funda el primero: dibuja su frontera en el mapa y elige nombre, color y escudo.</div>'}
      </div>`;
    $('ctRen').onclick = () => $('ctRenBox').classList.toggle('hidden');
    const pin = $<HTMLInputElement>('ctPlanetIn'); pin.addEventListener('keydown', e => e.stopPropagation());
    $('ctPlanetOk').onclick = () => { this.g.renamePlanet(pin.value); toast(`🪐 Tu planeta se llama ${this.g.planetName()}`); this.openApp('countries'); };
    $('ctNew').onclick = () => { this.editing = null; this.draw = []; this.layer = 'map'; this.follow = true; this.zoom = 3; this.sel = null; this.openApp('maps'); toast('Toca el mapa para marcar la frontera, o “◯ Aquí” para la zona que te rodea'); };
    body.querySelectorAll<HTMLElement>('[data-go]').forEach(b => b.onclick = () => {
      const c = list.find(x => x.id === b.dataset.go)!; const cen = centroid(c);
      this.sel = null; this.follow = false; this.center.copy(cen); this.layer = 'map';
      const rad = Math.max(...c.pts.map(p => v1.fromArray(p).angleTo(cen))) * SEA_R;
      this.zoom = ZOOMS.findIndex(z => z > rad * 1.3); if (this.zoom < 0) this.zoom = ZOOMS.length - 1;
      this.openApp('maps');
    });
    body.querySelectorAll<HTMLElement>('[data-ed]').forEach(b => b.onclick = () => { this.editing = list.find(x => x.id === b.dataset.ed)!; this.openApp('found'); });
    body.querySelectorAll<HTMLElement>('[data-del]').forEach(b => {
      let armed = 0;
      b.onclick = () => {
        if (Date.now() - armed > 2500) { armed = Date.now(); b.textContent = '¿Seguro?'; return; }
        this.g.countries.remove(b.dataset.del!, this.g.world.terrain); this.openApp('countries');
      };
    });
  }

  /** Name / colour / emblem form after drawing a border (or to edit a country). */
  private foundForm(body: HTMLElement) {
    const c = this.editing; if (!c) { this.openApp('countries'); return; }
    const isNew = !this.g.countries.list.includes(c);
    const sugg = ['República de', 'Reino de', 'Imperio de', 'Federación de', 'Islas de', 'Gran'][Math.floor(Math.random() * 6)];
    body.innerHTML = `<div class="ph-head">${isNew ? 'Fundar un país' : 'Editar país'}</div>
      <div class="ct">
        <div class="ct-prev"><span class="flag big" id="fPrev" style="background:${c.color}">${c.emblem}</span><div><b id="fPrevN">${esc(c.name || 'Nuevo país')}</b><small>${fmtArea(areaM2(c))} · ${c.pts.length} vértices</small></div></div>
        <label class="f">Nombre del país</label><input id="fName" maxlength="32" placeholder="${sugg} …" value="${esc(c.name)}"/>
        <label class="f">Capital (opcional)</label><input id="fCap" maxlength="32" placeholder="Ciudad capital" value="${esc(c.capital ?? '')}"/>
        <label class="f">Color de la bandera</label><div class="sw">${COUNTRY_COLORS.map(col => `<button data-col="${col}" class="${col === c.color ? 'on' : ''}" style="background:${col}"></button>`).join('')}</div>
        <label class="f">Escudo</label><div class="em">${EMBLEMS.map(e => `<button data-em="${e}" class="${e === c.emblem ? 'on' : ''}">${e}</button>`).join('')}</div>
        <div class="ct-actions"><button id="fRedraw">✏ Redibujar frontera</button><button id="fOk" class="go">${isNew ? '🏳 Fundar país' : 'Guardar cambios'}</button><button id="fX">Cancelar</button></div>
      </div>`;
    const nm = $<HTMLInputElement>('fName'), cap = $<HTMLInputElement>('fCap');
    for (const i of [nm, cap]) i.addEventListener('keydown', e => e.stopPropagation());
    nm.addEventListener('input', () => { $('fPrevN').textContent = nm.value || 'Nuevo país'; });
    body.querySelectorAll<HTMLElement>('[data-col]').forEach(b => b.onclick = () => { c.color = b.dataset.col!; $('fPrev').style.background = c.color; body.querySelectorAll('[data-col]').forEach(x => x.classList.toggle('on', x === b)); });
    body.querySelectorAll<HTMLElement>('[data-em]').forEach(b => b.onclick = () => { c.emblem = b.dataset.em!; $('fPrev').textContent = c.emblem; body.querySelectorAll('[data-em]').forEach(x => x.classList.toggle('on', x === b)); });
    $('fRedraw').onclick = () => { c.name = nm.value.trim(); c.capital = cap.value.trim() || undefined; this.draw = c.pts.slice(); this.center.copy(centroid(c)); this.follow = false; this.openApp('maps'); };
    $('fX').onclick = () => { this.editing = null; this.openApp('countries'); };
    $('fOk').onclick = () => {
      const name = nm.value.trim(); if (!name) { toast('Ponle un nombre a tu país'); nm.focus(); return; }
      c.name = name.slice(0, 32); c.capital = cap.value.trim().slice(0, 32) || undefined;
      const t = this.g.world.terrain;
      if (isNew) {
        const d = this.date(); c.founded = `${d.dom}/${d.month + 1}/año ${d.year}`;
        this.g.countries.add(c, t); toast(`${c.emblem} ¡Has fundado ${c.name}!`); this.g.sfx.pickup();
      } else { this.g.countries.update(t); toast('País actualizado'); }
      this.g.save();
      this.editing = null; this.openApp('countries');
    };
  }

  /** Moves the map centre by small angles along the local east/north axes. */
  private rotateCenter(ax: number, ay: number, globe: boolean) {
    const [e, n] = this.basis(this.center);
    void globe;
    const q = new THREE.Quaternion().setFromAxisAngle(n, ax).multiply(new THREE.Quaternion().setFromAxisAngle(e, -ay));
    this.center.applyQuaternion(q).normalize();
  }

  /** Map-right (what is on your right facing north) and north at a point. */
  private basis(c: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
    const n = new THREE.Vector3(0, 1, 0).addScaledVector(c, -c.y);
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(c, -c.x);
    n.normalize();
    const e = new THREE.Vector3().crossVectors(n, c).normalize();
    return [e, n];
  }

  /** Screen pixel → unit direction (or null outside the map/globe). */
  private unproject(x: number, y: number, W: number, H: number): THREE.Vector3 | null {
    const S = Math.min(W, H) / 2;
    const ux = (x - W / 2) / S, uy = -(y - H / 2) / S;
    const [e, n] = this.basis(this.center);
    if (this.layer === 'globe') {
      const gx = ux / 0.92, gy = uy / 0.92, r2 = gx * gx + gy * gy;
      if (r2 > 1) return null;
      return this.center.clone().multiplyScalar(Math.sqrt(1 - r2)).addScaledVector(e, gx).addScaledVector(n, gy).normalize();
    }
    const R = this.viewR(), mx = ux * R, my = uy * R, dist = Math.hypot(mx, my), th = dist / SEA_R;
    if (th > Math.PI) return null;
    if (dist < 1e-6) return this.center.clone();
    return this.center.clone().multiplyScalar(Math.cos(th)).addScaledVector(e, (mx / dist) * Math.sin(th)).addScaledVector(n, (my / dist) * Math.sin(th)).normalize();
  }

  /** World point → screen pixel (or null when hidden). */
  private project(p: THREE.Vector3, W: number, H: number): [number, number] | null {
    const S = Math.min(W, H) / 2;
    const d = v1.copy(p).normalize(), c = this.center;
    const [e, n] = this.basis(c);
    const cd = THREE.MathUtils.clamp(d.dot(c), -1, 1);
    if (this.layer === 'globe') {
      if (cd < 0) return null;
      return [W / 2 + d.dot(e) * 0.92 * S, H / 2 - d.dot(n) * 0.92 * S];
    }
    const th = Math.acos(cd), dist = th * SEA_R, R = this.viewR();
    const t = v2.copy(d).addScaledVector(c, -cd), tl = t.length();
    if (tl < 1e-7) return [W / 2, H / 2];
    const ux = (t.dot(e) / tl) * dist / R, uy = (t.dot(n) / tl) * dist / R;
    return [W / 2 + ux * S, H / 2 - uy * S];
  }

  /** Progressive render: heights first, then colours, a few rows per animation frame. */
  private renderMap() {
    const cv = document.getElementById('mpC') as HTMLCanvasElement | null; if (!cv) return;
    const job = ++this.job;
    const box = cv.parentElement!;
    const W = box.clientWidth, H = box.clientHeight;
    const q = this.g.settings.q;
    const N = q === 0 ? 150 : q === 1 ? 210 : 270;              // samples across the short side
    const S = Math.min(W, H) / 2, k = N / (2 * S);
    const NW = Math.ceil(W * k), NH = Math.ceil(H * k);
    cv.width = NW; cv.height = NH;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(NW, NH);
    const t = this.g.world.terrain;
    const layer = this.layer, R = this.viewR();
    const [e, n] = this.basis(this.center), c = this.center.clone();
    const hgt = new Float32Array(NW * NH).fill(NaN), bio = new Uint8Array(NW * NH), tmpr = new Float32Array(NW * NH);
    const sun = U.uSun.value.clone();
    const dir = new THREE.Vector3();
    const col = [0, 0, 0], tmp = [0, 0, 0];
    const mpp = (2 * R) / (2 * S * k);
    const sampleDir = (i: number, j: number): boolean => {
      const ux = ((i + 0.5) / k - W / 2) / S, uy = -((j + 0.5) / k - H / 2) / S;
      if (layer === 'globe') {
        const gx = ux / 0.92, gy = uy / 0.92, r2 = gx * gx + gy * gy;
        if (r2 > 1) return false;
        dir.copy(c).multiplyScalar(Math.sqrt(1 - r2)).addScaledVector(e, gx).addScaledVector(n, gy).normalize();
        return true;
      }
      const mx = ux * R, my = uy * R, dist = Math.hypot(mx, my), th = dist / SEA_R;
      if (th > Math.PI) return false;
      if (dist < 1e-6) { dir.copy(c); return true; }
      dir.copy(c).multiplyScalar(Math.cos(th)).addScaledVector(e, (mx / dist) * Math.sin(th)).addScaledVector(n, (my / dist) * Math.sin(th)).normalize();
      return true;
    };
    $('mpBusy').classList.add('on');
    let row = 0, pass = 0;
    const surf: Surface = { h: 0, biome: Biome.PLAINS, temp: 0, humid: 0 };
    const step = () => {
      if (job !== this.job || !document.getElementById('mpC')) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 14 && pass < 2) {
        const j = row;
        for (let i = 0; i < NW; i++) {
          const o = j * NW + i;
          if (pass === 0) {
            if (sampleDir(i, j)) { const s = t.surface(dir.x, dir.y, dir.z); hgt[o] = s.h; bio[o] = s.biome; tmpr[o] = s.temp; }
            continue;
          }
          const h = hgt[o], q4 = o * 4;
          if (Number.isNaN(h)) { // outside: space / paper
            const star = layer === 'globe' && Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1 > 0.994;
            const v = layer === 'globe' ? (star ? 230 : 8) : 228;
            img.data[q4] = v; img.data[q4 + 1] = v; img.data[q4 + 2] = layer === 'globe' ? (star ? 230 : 18) : 232; img.data[q4 + 3] = 255; continue;
          }
          const hx = hgt[o + (i < NW - 1 ? 1 : -1)], hy = hgt[o + (j < NH - 1 ? NW : -NW)];
          const gx = Number.isNaN(hx) ? 0 : (hx - h) * (i < NW - 1 ? 1 : -1), gy = Number.isNaN(hy) ? 0 : (hy - h) * (j < NH - 1 ? 1 : -1);
          const b = bio[o] as Biome;
          const land = h >= 0;
          if (layer === 'map') {
            hexTo(MAP_COL[b] ?? 0xcfe8b0, col);
            if (!land) { const deep = Math.min(1, -h / 60); col[0] = 0.66 - 0.16 * deep; col[1] = 0.84 - 0.1 * deep; col[2] = 0.97 - 0.04 * deep; if (b === Biome.FROZEN_OCEAN) { col[0] = col[1] = 0.86; col[2] = 0.96; } }
            else {
              const sh = THREE.MathUtils.clamp(1 + (-gx + gy) / mpp * 0.35, 0.82, 1.1); col[0] *= sh; col[1] *= sh; col[2] *= sh;
              // contour lines every 20 m
              if (!Number.isNaN(hx) && !Number.isNaN(hy) && (Math.floor(h / 20) !== Math.floor(hx / 20) || Math.floor(h / 20) !== Math.floor(hy / 20)) && mpp < 12) { col[0] *= 0.9; col[1] *= 0.9; col[2] *= 0.9; }
            }
            // coastline
            if (!Number.isNaN(hx) && !Number.isNaN(hy) && ((h >= 0) !== (hx >= 0) || (h >= 0) !== (hy >= 0))) { col[0] = 0.45; col[1] = 0.66; col[2] = 0.85; }
          } else {
            // realistic colours (satellite / globe)
            const r = SEA_R + Math.max(h, -80);
            if (sampleDir(i, j)) {
              const slope = 1 / Math.sqrt(1 + (gx * gx + gy * gy) / (mpp * mpp));
              surf.h = h; surf.biome = b; surf.temp = tmpr[o];
              groundColor(t, surf, M.NATURAL, dir.x * r, dir.y * r, dir.z * r, slope, 0, col);
              if (!land) { // water over the sea floor
                const f = 1 - Math.exp(h / 9);
                hexTo(b === Biome.FROZEN_OCEAN ? 0xcfe3ee : 0x1f5f8a, tmp);
                for (let m = 0; m < 3; m++) col[m] = col[m] * (1 - f) + tmp[m] * f * (0.75 + 0.25 * Math.exp(h / 80));
              } else {
                const sh = THREE.MathUtils.clamp(1 + (-gx + gy) / mpp * 0.6, 0.6, 1.25); col[0] *= sh; col[1] *= sh; col[2] *= sh;
              }
              if (layer === 'globe') { // day / night terminator
                const lit = THREE.MathUtils.smoothstep(dir.dot(sun), -0.12, 0.18);
                const l = 0.12 + 0.88 * lit;
                col[0] *= l; col[1] *= l; col[2] = col[2] * l + (1 - lit) * 0.05;
                // thin atmosphere at the limb
                const rr = 1 - Math.max(0, dir.dot(c)); const halo = Math.pow(rr, 6) * 0.6 * (0.3 + 0.7 * lit);
                col[0] += halo * 0.35; col[1] += halo * 0.55; col[2] += halo;
              }
            }
          }
          img.data[q4] = Math.min(255, col[0] * 255); img.data[q4 + 1] = Math.min(255, col[1] * 255); img.data[q4 + 2] = Math.min(255, col[2] * 255); img.data[q4 + 3] = 255;
        }
        row++;
        if (row >= NH) { row = 0; pass++; if (pass === 2) break; }
      }
      if (pass >= 1) g.putImageData(img, 0, 0);
      if (pass < 2) requestAnimationFrame(step);
      else $('mpBusy').classList.remove('on');
    };
    requestAnimationFrame(step);
    this.drawOverlay();
    // scale bar
    const sc = $('mpScale');
    if (layer === 'globe') sc.textContent = 'Planeta ' + this.g.planetName() + ' · ' + (2 * Math.PI * SEA_R / 1000).toFixed(1) + ' km de circunferencia';
    else { const mPer = R / S; const nice = [10, 20, 50, 100, 200, 500, 1000].find(v => v / mPer > 60) ?? 1000; sc.innerHTML = `<i style="width:${nice / mPer}px"></i>${nice >= 1000 ? nice / 1000 + ' km' : nice + ' m'}`; }
  }

  /** Pins, route and the player's blue dot (crisp, at device resolution). */
  private drawOverlay() {
    const ov = document.getElementById('mpO') as HTMLCanvasElement | null; if (!ov) return;
    const W = ov.clientWidth, H = ov.clientHeight, dpr = ov.width / Math.max(1, W);
    const g = ov.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const p = this.g.player;
    this.drawCountries(g, W, H);
    // route (great circle) to the destination
    if (this.nav) {
      const a = p.pos.clone().normalize(), b = this.nav.pos.clone().normalize();
      const ang = a.angleTo(b), axis = new THREE.Vector3().crossVectors(a, b).normalize();
      g.strokeStyle = '#1a73e8'; g.lineWidth = 5; g.lineCap = 'round'; g.setLineDash([]); g.beginPath();
      let started = false;
      for (let s = 0; s <= 64; s++) {
        const d = a.clone().applyAxisAngle(axis, (ang * s) / 64);
        const pt = this.project(d, W, H);
        if (!pt) { started = false; continue; }
        if (!started) { g.moveTo(pt[0], pt[1]); started = true; } else g.lineTo(pt[0], pt[1]);
      }
      g.stroke();
    }
    const icon: Record<Pin['kind'], [string, string]> = { home: ['#34a853', '🏠'], photo: ['#f4b400', '📷'], saved: ['#a142f4', '⭐'], dest: ['#ea4335', '🏁'], search: ['#ea4335', ''], city: ['#1a73e8', '🏙'] };
    const all = this.pins(); if (this.sel && this.sel.kind === 'search') all.push(this.sel);
    for (const pin of all) {
      const pt = this.project(pin.pos, W, H); if (!pt) continue;
      const [col, em] = icon[pin.kind];
      const big = this.sel === pin || (this.sel && this.sel.pos.distanceTo(pin.pos) < 0.5);
      const s = big ? 1.3 : 1;
      g.save(); g.translate(pt[0], pt[1]); g.scale(s, s);
      g.fillStyle = col; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-4, -8, -11, -12, -11, -20); g.arc(0, -20, 11, Math.PI, 0); g.bezierCurveTo(11, -12, 4, -8, 0, 0); g.fill(); g.stroke();
      if (em) { g.font = '12px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(em, 0, -20); } else { g.fillStyle = '#7a1a12'; g.beginPath(); g.arc(0, -20, 4, 0, 7); g.fill(); }
      g.restore();
    }
    // player dot with heading cone
    const pt = this.project(p.pos, W, H);
    if (pt) {
      const [e, n] = this.basis(this.center);
      const hd = Math.atan2(p.fwd.dot(e), p.fwd.dot(n));
      g.save(); g.translate(pt[0], pt[1]); g.rotate(hd);
      const cone = g.createRadialGradient(0, 0, 4, 0, 0, 40); cone.addColorStop(0, 'rgba(66,133,244,.55)'); cone.addColorStop(1, 'rgba(66,133,244,0)');
      g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 40, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.closePath(); g.fill();
      g.restore();
      g.fillStyle = 'rgba(66,133,244,.2)'; g.beginPath(); g.arc(pt[0], pt[1], 16, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(pt[0], pt[1], 8.5, 0, 7); g.fill();
      g.fillStyle = '#4285f4'; g.beginPath(); g.arc(pt[0], pt[1], 6.5, 0, 7); g.fill();
    }
    // compass rose
    g.font = 'bold 13px system-ui'; g.textAlign = 'center'; g.fillStyle = this.layer === 'map' ? '#333' : '#fff'; g.fillText('N ▲', W - 30, 22);
  }

  private dist(a: THREE.Vector3, b: THREE.Vector3) { return a.clone().normalize().angleTo(b.clone().normalize()) * SEA_R; }
  private fmtDist(m: number) { return m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m'; }

  private select(pin: Pin) {
    this.sel = pin;
    const sh = document.getElementById('mpSheet'); if (!sh) return;
    const d = this.dist(this.g.player.pos, pin.pos);
    const cr = this.g.meta.mode === 'creative';
    const walkMin = d / 4.3 / 60;
    sh.classList.remove('hidden');
    sh.innerHTML = `<div class="ms-t"><b>${pin.name}</b><small>${this.fmtDist(d)} · ${walkMin < 1 ? '< 1' : Math.round(walkMin)} min a pie</small></div>
      <div class="ms-b">
        <button class="go" id="msGo">➤ Cómo llegar</button>
        ${cr ? '<button id="msTp">✨ Teletransportar</button>' : ''}
        ${pin.kind === 'search' ? '<button id="msSave">⭐ Guardar</button>' : ''}
        ${pin.kind === 'saved' ? '<button id="msDel">🗑 Quitar</button>' : ''}
        ${pin.kind === 'photo' && pin.photo ? '<button id="msPh">🖼 Ver foto</button>' : ''}
        <button id="msX">✕</button>
      </div>`;
    $('msX').onclick = () => { this.sel = null; sh.classList.add('hidden'); this.drawOverlay(); };
    $('msGo').onclick = () => {
      this.nav = { name: pin.name, pos: pin.pos.clone() };
      $('nav').classList.remove('hidden');
      toast('🧭 Sigue la flecha azul de arriba'); this.close();
    };
    const tp = document.getElementById('msTp'); if (tp) tp.onclick = () => { this.close(); this.g.teleportTo(pin.pos.clone(), pin.name); };
    const sv = document.getElementById('msSave'); if (sv) sv.onclick = () => {
      const name = `${pin.name} ${this.savedPins().length + 1}`;
      const a = this.savedPins(); a.push({ name, p: pin.pos.toArray().map(x => +x.toFixed(1)) }); this.setSavedPins(a);
      toast('⭐ Lugar guardado'); this.select({ name, pos: pin.pos, kind: 'saved' });
    };
    const dl = document.getElementById('msDel'); if (dl) dl.onclick = () => { this.setSavedPins(this.savedPins().filter(s => s.name !== pin.name)); this.sel = null; sh.classList.add('hidden'); this.drawOverlay(); };
    const ph = document.getElementById('msPh'); if (ph) ph.onclick = () => { this.openApp('photos'); this.viewer(pin.photo!); };
    this.center.copy(pin.pos).normalize(); this.follow = false;
    // zoom out until both the player and the pin fit
    if (this.layer !== 'globe') while (this.zoom < ZOOMS.length - 1 && ZOOMS[this.zoom] < d * 1.25) this.zoom++;
    this.renderMap();
  }

  private searchList() {
    const ls = $('mpList');
    const biomes: [string, Biome[]][] = [
      ['🌾 Pradera', [Biome.PLAINS]], ['🌳 Bosque', [Biome.FOREST]], ['🌿 Bosque de abedules', [Biome.BIRCH]], ['🌲 Taiga', [Biome.TAIGA]],
      ['❄️ Tundra', [Biome.TUNDRA]], ['🏜 Desierto', [Biome.DESERT]], ['🦒 Sabana', [Biome.SAVANNA]], ['🌴 Selva', [Biome.JUNGLE]],
      ['🐸 Pantano', [Biome.SWAMP]], ['⛰ Montañas', [Biome.MOUNTAIN]], ['🏔 Picos nevados', [Biome.SNOW_PEAK]], ['🏖 Playa', [Biome.BEACH]],
      ['🌊 Océano', [Biome.OCEAN, Biome.DEEP_OCEAN]], ['🧊 Océano helado', [Biome.FROZEN_OCEAN]],
    ];
    const pins = this.pins().filter(p => p.kind !== 'dest');
    ls.innerHTML = `<div class="ml-h"><b>Buscar</b><button id="mlX">✕</button></div>
      <div class="ml-sec">Tus lugares</div>
      ${pins.map((p, i) => `<button data-p="${i}">${p.kind === 'home' ? '🏠' : p.kind === 'photo' ? '📷' : p.kind === 'city' ? '🏙' : '⭐'} ${p.name}<small>${this.fmtDist(this.dist(this.g.player.pos, p.pos))}</small></button>`).join('')}
      <div class="ml-sec">Biomas más cercanos</div>
      ${biomes.map(([n], i) => `<button data-b="${i}">${n}</button>`).join('')}
      <div class="ml-sec">Lugares del planeta</div>
      <button data-x="n">🧭 Polo norte</button><button data-x="s">🧭 Polo sur</button><button data-x="a">🌍 Antípoda (el otro lado)</button>`;
    ls.classList.remove('hidden');
    $('mlX').onclick = () => ls.classList.add('hidden');
    ls.querySelectorAll<HTMLElement>('[data-p]').forEach(b => b.onclick = () => { ls.classList.add('hidden'); this.select(pins[+b.dataset.p!]); });
    ls.querySelectorAll<HTMLElement>('[data-b]').forEach(b => b.onclick = () => {
      const [n, bs] = biomes[+b.dataset.b!];
      const p = this.g.findBiomeSpot(bs, 1 + Math.floor(this.g.player.pos.x * 13 + this.g.player.pos.z * 7) % 9973, this.g.player.pos);
      ls.classList.add('hidden');
      if (!p) { toast('No encontré ese bioma'); return; }
      this.select({ name: n.replace(/^\S+\s/, ''), pos: p, kind: 'search' });
    });
    ls.querySelectorAll<HTMLElement>('[data-x]').forEach(b => b.onclick = () => {
      const x = b.dataset.x!;
      const dir = x === 'n' ? new THREE.Vector3(0, 1, 0) : x === 's' ? new THREE.Vector3(0, -1, 0) : this.g.player.pos.clone().normalize().negate();
      const s = this.g.world.terrain.surface(dir.x, dir.y, dir.z);
      ls.classList.add('hidden');
      this.select({ name: x === 'n' ? 'Polo norte' : x === 's' ? 'Polo sur' : 'Antípoda', pos: dir.multiplyScalar(SEA_R + Math.max(0, s.h) + 2), kind: 'search' });
    });
  }

  // ------------------------------------------------------------------ per-frame (navigation arrow)
  private navT = 0;
  /** The nearest city and how far it is (0 when you are in it). */
  nearestCity() {
    const p = this.g.player.pos;
    let best: { name: string; pos: THREE.Vector3; d: number; inside: boolean } | null = null;
    for (const c of this.g.cities ?? []) {
      const pos = c.dir.clone().multiplyScalar(SEA_R + 2), dc = this.dist(p, pos);
      if (!best || dc < best.d) best = { name: c.name, pos, d: dc, inside: this.g.cityAt(p)?.id === c.id };
    }
    return best;
  }
  private cityChip() {
    const el = document.getElementById('mpCity'); if (!el) return;
    const n = this.nearestCity();
    if (!n || this.draw) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.innerHTML = n.inside ? `🏙 Estás en <b>${n.name}</b>` : `🏙 <b>${n.name}</b> está a <b>${this.fmtDist(n.d)}</b>`;
    el.onclick = () => { this.center.copy(n.pos).normalize(); this.follow = false; this.select({ name: 'Ciudad ' + n.name, pos: n.pos, kind: 'city' }); };
  }

  private chipT = 0;
  update(dt: number) {
    if (this.isOpen && this.app === 'maps' && (this.chipT -= dt) < 0) { this.chipT = 0.25; this.cityChip(); }
    this.navT -= dt;
    if (!this.nav || this.navT > 0) return;
    this.navT = 0.1;
    const p = this.g.player;
    const d = this.dist(p.pos, this.nav.pos);
    if (d < 12) { toast(`🏁 Has llegado: ${this.nav.name}`); this.nav = null; $('nav').classList.add('hidden'); this.g.sfx.pickup(); return; }
    const up = p.pos.clone().normalize();
    const t = this.nav.pos.clone().normalize().addScaledVector(up, -this.nav.pos.clone().normalize().dot(up)).normalize();
    const rel = Math.atan2(t.dot(p.right), t.dot(p.fwd));
    $('navArrow').style.transform = `rotate(${rel}rad)`;
    $('navName').textContent = this.nav.name;
    $('navDist').textContent = this.fmtDist(d);
  }
}
