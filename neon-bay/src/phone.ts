import * as THREE from 'three';
import { G, Cheats } from './ctx';
import { VDEFS, VMAP, Vehicle } from './vehicle';
import { WEAPONS, WMAP } from './weapons';
import { OUTFITS } from './player';
import { audio, STATIONS } from './audio';
import { JOBS } from './jobs';
import { fmtMoney, rand } from './util';
import { World } from './world';

interface CheatDef { code: string; name: string; desc: string; key?: keyof Cheats; act?: () => void }

const PRICES: Record<string, number> = { bat: 100, katana: 500, pistol: 300, smg: 1200, shotgun: 1500, rifle: 3000, sniper: 4000, minigun: 12000, rocket: 8000, grenade: 2000, blaster: 6000 };

export class Phone {
  root: HTMLDivElement; screen!: HTMLDivElement;
  open = false; app = 'home';
  waypoint: THREE.Vector3 | null = null;
  private dial = '';
  cheats: CheatDef[];

  constructor(ui: HTMLElement) {
    const P = () => G.player;
    this.cheats = [
      { code: '1111', name: 'Modo dios', desc: 'Nadie puede contigo', key: 'god' },
      { code: '2222', name: 'Todas las armas', desc: 'Arsenal completo + munición infinita', key: 'infAmmo', act: () => P().giveAll() },
      { code: '3333', name: 'Millonario', desc: '+$1.000.000', act: () => { P().money += 1_000_000; } },
      { code: '4444', name: 'Jetpack', desc: 'Mantén saltar para volar (▼ baja)', key: 'jetpack' },
      { code: '5555', name: 'Gravedad lunar', desc: 'Todo flota… muy lento', key: 'moon' },
      { code: '6666', name: 'Súper salto', desc: 'Salta edificios', key: 'superJump' },
      { code: '7777', name: 'Súper velocidad', desc: 'Corre como un rayo', key: 'superSpeed' },
      { code: '8888', name: 'Cabezones', desc: 'Cabezas gigantes para todos', key: 'bigHead' },
      { code: '9999', name: 'Modo gigante', desc: 'Eres un coloso que aplasta', key: 'giant' },
      { code: '1234', name: 'Modo mini', desc: 'Pequeñito', key: 'tiny' },
      { code: '0000', name: 'Sin policía', desc: 'Nunca te buscan', key: 'neverWanted' },
      { code: '5000', name: 'Cinco estrellas', desc: 'Que venga todo el mundo', act: () => { G.cheats.neverWanted = false; G.wanted = 5; G.wantedSeen = 0; } },
      { code: '1357', name: 'Puños explosivos', desc: 'Cada golpe explota', key: 'explosivePunch' },
      { code: '2468', name: 'Súper puñetazo', desc: 'Manda gente y coches a volar', key: 'superPunch' },
      { code: '3141', name: 'Coches voladores', desc: 'En coche: ▲ / Espacio para despegar', key: 'flyingCars' },
      { code: '4321', name: 'Nitro infinito', desc: 'Correr (Shift / 🏃) = turbo', key: 'nitro' },
      { code: '8080', name: 'Coche indestructible', desc: 'Tu vehículo no recibe daño', key: 'strongCar' },
      { code: '4040', name: 'Cámara lenta', desc: 'Todo a cámara lenta', key: 'slowmo' },
      { code: '7000', name: 'Disturbios', desc: 'Todo el mundo se pelea', key: 'riot' },
      { code: '7070', name: 'Peatones armados', desc: 'Todos llevan armas', key: 'pedsArmed' },
      { code: '9090', name: 'Fiesta', desc: 'Todo el mundo baila', key: 'dance' },
      { code: '6060', name: 'Lluvia de coches', desc: 'Caen coches del cielo', key: 'carRain' },
      { code: '3030', name: 'Lluvia de meteoritos', desc: 'Explosiones por todas partes', key: 'chaos' },
      { code: '1010', name: 'Ragdoll masivo', desc: 'Todos alrededor salen volando', act: () => { for (const a of G.actors) if (!a.isPlayer && !a.vehicle && a.pos.distanceTo(P().pos) < 40) a.ragdoll(rand(-8, 8), rand(6, 14), rand(-8, 8)); } },
      { code: '1986', name: 'Noche neón', desc: 'Salta a las 22:00', act: () => { G.world.hour = 22; } },
      { code: '1200', name: 'Mediodía', desc: 'Salta a las 12:00', act: () => { G.world.hour = 12; } },
      { code: '2525', name: 'Monster truck', desc: 'Aparece delante de ti', act: () => this.spawnVehicle('monster') },
      { code: '2626', name: 'Tanque', desc: 'Aparece delante de ti', act: () => this.spawnVehicle('tank') },
      { code: '2727', name: 'Platillo volante', desc: 'Dispara = rayo abductor', act: () => this.spawnVehicle('ufo') },
      { code: '2828', name: 'Helicóptero', desc: 'Aparece delante de ti', act: () => this.spawnVehicle('heli') },
      { code: '2929', name: 'Superdeportivo', desc: 'Aparece delante de ti', act: () => this.spawnVehicle('super') },
      { code: '5050', name: 'Salud y chaleco', desc: 'Vida y armadura al máximo', act: () => { P().hp = P().maxHp; P().armor = 100; } },
    ];
    const r = document.createElement('div'); r.id = 'phone';
    r.innerHTML = `<div class="ph"><div class="notch"></div><div class="bar"><span class="t"></span><span>📶 NeonTel 🔋</span></div><div class="scr"></div><div class="homebtn"></div></div>`;
    ui.appendChild(r); this.root = r;
    this.screen = r.querySelector('.scr') as HTMLDivElement;
    r.querySelector('.homebtn')!.addEventListener('click', () => this.app === 'home' ? this.toggle() : this.go('home'));
    r.addEventListener('click', (e) => { if (e.target === r) this.toggle(); });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) { this.toggle(); return; }
      if (this.open && this.app === 'cheats') {
        if (/^Digit\d$/.test(e.code) || /^Numpad\d$/.test(e.code)) this.press(e.code.slice(-1));
        else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.press('call');
        else if (e.code === 'Backspace') this.press('del');
      }
    });
  }

  toggle() {
    this.open = !this.open;
    this.root.classList.toggle('on', this.open);
    G.paused = this.open;
    G.input.releaseAll();
    if (this.open) { document.exitPointerLock?.(); this.go('home'); audio.beep(); }
  }

  go(app: string) {
    this.app = app; const s = this.screen;
    const h = Math.floor(G.world.hour), m = Math.floor((G.world.hour % 1) * 60);
    (this.root.querySelector('.t') as HTMLElement).textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const back = `<div class="apphead"><button data-go="home">‹</button><b>${({ cheats: '🎮 Trucos', cars: '🚗 Garaje', guns: '🔫 Armería', map: '🗺️ Mapa', world: '🌴 Mundo', clothes: '👕 Ropa', radio: '📻 Radio', jobs: '💼 Trabajos', stats: '📊 Estadísticas', settings: '⚙️ Ajustes' } as Record<string, string>)[app] ?? ''}</b></div>`;
    if (app === 'home') {
      const apps = [['cheats', '🎮', 'Trucos'], ['cars', '🚗', 'Garaje'], ['guns', '🔫', 'Armas'], ['map', '🗺️', 'Mapa'], ['world', '🌴', 'Mundo'], ['clothes', '👕', 'Ropa'], ['radio', '📻', 'Radio'], ['jobs', '💼', 'Trabajos'], ['stats', '📊', 'Stats'], ['settings', '⚙️', 'Ajustes']];
      s.innerHTML = `<div class="wall"><div class="wtime">${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</div><div class="wsub">Neon Bay · ${fmtMoney(G.player.money)}</div></div>
        <div class="apps">${apps.map(([id, ic, n]) => `<button class="app" data-go="${id}"><span>${ic}</span><small>${n}</small></button>`).join('')}</div>`;
    } else if (app === 'cheats') {
      s.innerHTML = back + `<div class="dial"><div class="disp">${this.dial || '<span class=ph2>Marca un código…</span>'}</div>
        <div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'call'].map((k) => `<button data-k="${k}" class="${k === 'call' ? 'call' : ''}">${k === 'del' ? '⌫' : k === 'call' ? '📞' : k}</button>`).join('')}</div></div>
        <div class="list">${this.cheats.map((c, i) => `<div class="row"><code>${c.code}</code><div><b>${c.name}</b><small>${c.desc}</small></div>${c.key ? `<button data-ch="${i}" class="tg ${G.cheats[c.key] ? 'on' : ''}">${G.cheats[c.key] ? 'ON' : 'OFF'}</button>` : `<button data-ch="${i}" class="tg act">USAR</button>`}</div>`).join('')}
        <div class="row"><code>----</code><div><b>Desactivar todo</b><small>Vuelve a la normalidad</small></div><button data-off class="tg act">RESET</button></div></div>`;
    } else if (app === 'cars') {
      s.innerHTML = back + `<p class="note">Gratis en Neon Bay. Aparece delante de ti.</p><div class="grid">${VDEFS.filter((d) => d.id !== 'policeheli').map((d) => `<button class="card" data-car="${d.id}"><span>${d.icon}</span><small>${d.name}</small></button>`).join('')}</div>`;
    } else if (app === 'guns') {
      s.innerHTML = back + `<p class="note">Saldo: <b>${fmtMoney(G.player.money)}</b> · Comprar de nuevo recarga munición.</p><div class="grid">${WEAPONS.filter((w) => w.id !== 'fists').map((w) => `<button class="card ${G.player.owned.includes(w.id) ? 'own' : ''}" data-gun="${w.id}"><span>${w.icon}</span><small>${w.name}</small><em>${fmtMoney(PRICES[w.id] ?? 0)}</em></button>`).join('')}</div>`;
    } else if (app === 'map') {
      s.innerHTML = back + `<canvas class="pmap" width="512" height="512"></canvas><p class="note">Toca el mapa para marcar destino.</p>
        <button class="wide" data-tpwp>✨ Teletransporte al destino</button>
        <div class="places">${Object.keys(G.world.places).map((p) => `<button data-tp="${p}">${p}</button>`).join('')}</div>`;
      this.drawMap();
      const cv = s.querySelector('.pmap') as HTMLCanvasElement;
      cv.addEventListener('click', (e) => {
        const r = cv.getBoundingClientRect(); const u = ((e.clientX - r.left) / r.width) * 512, v = ((e.clientY - r.top) / r.height) * 512;
        const [x, z] = G.world.fromMap(u, v, 512); this.waypoint = new THREE.Vector3(x, 0, z); this.drawMap(); audio.beep();
      });
    } else if (app === 'world') {
      const W = G.world;
      s.innerHTML = back + `<div class="sect">Hora: <b>${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</b></div>
        <div class="btns">${[['🌅 Amanecer', 6.5], ['☀️ Mediodía', 12], ['🌇 Atardecer', 18.6], ['🌃 Noche', 22]].map(([n, v]) => `<button data-hour="${v}">${n}</button>`).join('')}</div>
        <div class="sect">Velocidad del tiempo</div><div class="btns">${[['⏸ Parado', 0], ['Normal', 1], ['Rápido', 6]].map(([n, v]) => `<button data-ts="${v}" class="${G.timeSpeed === (v as number) / 30 ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="sect">Clima</div><div class="btns">${[['☀️ Despejado', 'clear'], ['🌧️ Lluvia', 'rain'], ['🌫️ Niebla', 'fog']].map(([n, v]) => `<button data-wx="${v}">${n}</button>`).join('')}</div>
        <div class="sect">Peatones</div><div class="btns">${[['Ninguno', 0], ['Pocos', 0.5], ['Normal', 1], ['Muchos', 1.5]].map(([n, v]) => `<button data-peds="${v}" class="${G.density.peds === v ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="sect">Tráfico</div><div class="btns">${[['Ninguno', 0], ['Poco', 0.5], ['Normal', 1], ['Mucho', 1.5]].map(([n, v]) => `<button data-traf="${v}" class="${G.density.traffic === v ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="sect">Lluvia: ${Math.round(W.rain * 100)}% · Niebla: ${Math.round(W.fog * 100)}%</div>`;
    } else if (app === 'clothes') {
      s.innerHTML = back + `<div class="list">${OUTFITS.map((o, i) => `<div class="row"><span class="sw" style="background:#${o.look.shirt.toString(16).padStart(6, '0')}"></span><div><b>${o.name}</b></div><button data-out="${i}" class="tg ${G.player.outfit === i ? 'on' : ''}">${G.player.outfit === i ? 'PUESTO' : 'PONER'}</button></div>`).join('')}</div>`;
    } else if (app === 'radio') {
      s.innerHTML = back + `<div class="list">${STATIONS.map((n, i) => `<div class="row"><div><b>${n}</b></div><button data-st="${i}" class="tg ${audio.station === i ? 'on' : ''}">${audio.station === i ? '▶' : 'SINTONIZAR'}</button></div>`).join('')}</div>`;
    } else if (app === 'jobs') {
      s.innerHTML = back + `<div class="list">${JOBS.map((j) => `<div class="row"><span class="big">${j.icon}</span><div><b>${j.name}</b><small>${j.desc}<br>Premio: ${fmtMoney(j.reward)}</small></div><button data-job="${j.id}" class="tg act">EMPEZAR</button></div>`).join('')}
        ${G.jobs.active ? '<div class="row"><div><b>Cancelar trabajo actual</b></div><button data-jobx class="tg">CANCELAR</button></div>' : ''}</div>`;
    } else if (app === 'stats') {
      const S = G.stats;
      s.innerHTML = back + `<div class="list">${[['Dinero', fmtMoney(G.player.money)], ['Flamencos', `${G.pickups.found.size}/${G.world.flamingos.length}`], ['K.O. a peatones', S.kills], ['Policías noqueados', S.copsKilled], ['Vehículos destruidos', S.carsBlown], ['Saltos acrobáticos', S.stunts], ['Mejor salto', S.bestAir.toFixed(1) + ' s'], ['Trucos usados', S.cheats]].map(([a, b]) => `<div class="row"><div><b>${a}</b></div><span class="val">${b}</span></div>`).join('')}</div>`;
    } else if (app === 'settings') {
      s.innerHTML = back + `<div class="sect">Volumen</div><input type="range" min="0" max="1" step="0.05" value="${audio.volume}" data-vol>
        <div class="sect">Controles táctiles</div><div class="btns"><button data-touch="1" class="${G.input.isTouch ? 'on' : ''}">Mostrar</button><button data-touch="0" class="${!G.input.isTouch ? 'on' : ''}">Ocultar</button></div>
        <div class="sect">Cámara (V)</div><div class="btns">${['1ª persona', '3ª persona', '3ª lejana'].map((n, i) => `<button data-cam="${i}" class="${G.cam.mode === i ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="sect">Sombras</div><div class="btns"><button data-sh="1" class="${G.world.sun.castShadow ? 'on' : ''}">Sí</button><button data-sh="0" class="${!G.world.sun.castShadow ? 'on' : ''}">No</button></div>
        <div class="sect">Pasto 3D</div><div class="btns"><button data-gr="1" class="${G.world.grassOn ? 'on' : ''}">Sí</button><button data-gr="0" class="${!G.world.grassOn ? 'on' : ''}">No</button></div>
        <div class="sect">Nubes</div><input type="range" min="0" max="1" step="0.05" value="${G.world.cloudCover}" data-cloud>
        <div class="sect">Calidad</div><div class="btns"><button data-q="0.7">Baja</button><button data-q="1">Media</button><button data-q="1.5">Alta</button></div>
        <div class="sect">Partida</div><div class="btns"><button data-save>💾 Guardar</button><button data-wipe>🗑️ Borrar partida</button></div>
        <p class="note">Teclado: WASD mover · ratón mirar · clic disparar · Espacio saltar/freno · Shift correr/nitro · F subir/bajar · G ragdoll · F entrar a edificios · Q/E armas · P teléfono · C bajar (heli/jetpack) · V cámara · H claxon</p>`;
    }
    this.bind();
  }

  private bind() {
    const s = this.screen;
    const on = (sel: string, fn: (el: HTMLElement) => void) => s.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); fn(el); }));
    on('[data-go]', (el) => this.go(el.dataset.go!));
    on('[data-k]', (el) => this.press(el.dataset.k!));
    on('[data-ch]', (el) => this.activate(this.cheats[+el.dataset.ch!], true));
    on('[data-off]', () => { for (const k of Object.keys(G.cheats) as (keyof Cheats)[]) G.cheats[k] = false; this.onCheatsChanged(); G.toast('Trucos desactivados'); this.go('cheats'); });
    on('[data-car]', (el) => { this.spawnVehicle(el.dataset.car!); this.toggle(); });
    on('[data-gun]', (el) => {
      const id = el.dataset.gun!, price = PRICES[id] ?? 0, P = G.player;
      if (P.money < price) { G.toast('No tienes suficiente dinero 💸'); return; }
      P.money -= price; P.give(id, WMAP[id].maxAmmo); P.setWeapon(id); audio.cash(); G.toast(`${WMAP[id].icon} ${WMAP[id].name} comprado`); this.go('guns');
    });
    on('[data-tp]', (el) => { const p = G.world.places[el.dataset.tp!]; G.player.teleport(p.x, p.z); this.toggle(); G.toast('✨ ' + el.dataset.tp); });
    on('[data-tpwp]', () => { if (!this.waypoint) { G.toast('Marca un destino en el mapa'); return; } G.player.teleport(this.waypoint.x, this.waypoint.z); this.toggle(); });
    on('[data-hour]', (el) => { G.world.hour = +el.dataset.hour!; this.go('world'); });
    on('[data-ts]', (el) => { G.timeSpeed = +el.dataset.ts! / 30; this.go('world'); });
    on('[data-wx]', (el) => { const w = el.dataset.wx; G.world.rain = w === 'rain' ? 1 : 0; G.world.fog = w === 'fog' ? 0.8 : 0; this.go('world'); });
    on('[data-peds]', (el) => { G.density.peds = +el.dataset.peds!; this.go('world'); });
    on('[data-traf]', (el) => { G.density.traffic = +el.dataset.traf!; this.go('world'); });
    on('[data-out]', (el) => { G.player.setOutfit(+el.dataset.out!); this.go('clothes'); G.save(); });
    on('[data-st]', (el) => { audio.setStation(+el.dataset.st!); this.go('radio'); });
    on('[data-job]', (el) => { G.jobs.start(el.dataset.job!); this.toggle(); });
    on('[data-jobx]', () => { G.jobs.fail('Cancelado'); this.go('jobs'); });
    on('[data-touch]', (el) => { G.input.showTouch(el.dataset.touch === '1'); this.go('settings'); });
    on('[data-q]', (el) => { const q = +el.dataset.q!; G.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q)); G.toast('Calidad cambiada'); });
    on('[data-cam]', (el) => { G.cam.mode = +el.dataset.cam!; this.go('settings'); });
    on('[data-sh]', (el) => { G.world.sun.castShadow = el.dataset.sh === '1'; this.go('settings'); });
    on('[data-gr]', (el) => { G.world.grassOn = el.dataset.gr === '1'; this.go('settings'); });
    on('[data-save]', () => { G.save(); G.toast('💾 Partida guardada'); });
    on('[data-wipe]', () => { if (confirm('¿Borrar la partida guardada?')) { localStorage.removeItem('neonbay-save'); location.reload(); } });
    const cl = s.querySelector<HTMLInputElement>('[data-cloud]'); cl?.addEventListener('input', () => { G.world.cloudCover = +cl.value; });
    const vol = s.querySelector<HTMLInputElement>('[data-vol]'); vol?.addEventListener('input', () => audio.setVolume(+vol.value));
  }

  private press(k: string) {
    audio.beep();
    if (k === 'del') this.dial = this.dial.slice(0, -1);
    else if (k === 'call') {
      const c = this.cheats.find((x) => x.code === this.dial);
      if (c) this.activate(c, false); else { G.toast('📵 Número equivocado'); }
      this.dial = '';
    } else if (this.dial.length < 6) this.dial += k;
    if (this.app === 'cheats') {
      const d = this.screen.querySelector('.disp'); if (d) d.innerHTML = this.dial || '<span class=ph2>Marca un código…</span>';
      if (k === 'call') this.go('cheats');
    }
  }

  activate(c: CheatDef, fromList: boolean) {
    const C = G.cheats;
    if (c.key) {
      C[c.key] = !C[c.key];
      if (c.key === 'giant' && C.giant) C.tiny = false;
      if (c.key === 'tiny' && C.tiny) C.giant = false;
      if (c.key === 'infAmmo' && C.infAmmo && c.act) c.act();
      G.toast(`🎮 ${c.name}: ${C[c.key] ? 'ACTIVADO' : 'desactivado'}`);
    } else { c.act?.(); G.toast(`🎮 ${c.name}`); }
    G.stats.cheats++;
    audio.cheat();
    this.onCheatsChanged();
    if (fromList) this.go('cheats');
  }
  onCheatsChanged() {
    const C = G.cheats;
    G.gravity = C.moon ? 3.5 : 20;
    G.timeScale = C.slowmo ? 0.35 : 1;
    if (C.neverWanted) G.wanted = 0;
    G.player.applyCheats();
  }

  spawnVehicle(id: string) {
    const P = G.player; const yaw = G.cam.yaw;
    const def = VMAP[id];
    const dist = def.len / 2 + 2.6;
    let x = P.pos.x + Math.sin(yaw) * dist, z = P.pos.z + Math.cos(yaw) * dist;
    if (P.vehicle) { x = P.vehicle.pos.x + Math.sin(yaw) * (dist + P.vehicle.def.len); z = P.vehicle.pos.z + Math.cos(yaw) * (dist + P.vehicle.def.len); }
    if (def.kind === 'boat' && !G.world.isWater(x, z)) {
      // nearest water: east of the beach
      x = 435; z = Math.max(-300, Math.min(300, P.pos.z)); G.toast('La lancha está en el agua, junto a la playa 🚤');
    }
    const v = new Vehicle(def, x, z, yaw);
    if (def.kind === 'heli' || def.kind === 'ufo') v.pos.y = Math.max(v.pos.y, P.pos.y) + 0.5;
    G.fx.confetti(x, v.pos.y + 2, z, 25);
    return v;
  }

  private drawMap() {
    const cv = this.screen.querySelector('.pmap') as HTMLCanvasElement | null; if (!cv) return;
    const c = cv.getContext('2d')!; c.drawImage(G.world.mapCanvas, 0, 0, 512, 512);
    const W = G.world, P = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
    const dot = (x: number, z: number, col: string, r: number) => { const [a, b] = W.toMap(x, z, 512); c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(a, b, r, 0, 7); c.fill(); c.stroke(); };
    W.flamingos.forEach((f, i) => { if (G.pickups.found.has(i)) dot(f.x, f.z, '#ff9ad5', 3); });
    if (this.waypoint) dot(this.waypoint.x, this.waypoint.z, '#ff2bd6', 8);
    dot(P.x, P.z, '#ffffff', 7);
    void World;
  }
}
