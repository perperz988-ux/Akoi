import { G } from './ctx';
import { World } from './world';
import { WMAP } from './weapons';
import { fmtMoney } from './util';

export class Hud {
  root: HTMLDivElement;
  private el: Record<string, HTMLElement> = {};
  private mini: HTMLCanvasElement; private mc: CanvasRenderingContext2D;
  private last: Record<string, string> = {};
  private toastT = 0; private bigT = 0;
  constructor(ui: HTMLElement) {
    const r = document.createElement('div'); r.id = 'hud';
    r.innerHTML = `
      <canvas class="mini" width="300" height="300"></canvas>
      <div class="stats">
        <div class="clock"></div>
        <div class="money"></div>
        <div class="bar hp"><i></i></div><div class="bar ar"><i></i></div>
        <div class="weapon"><span class="wi"></span><span class="wa"></span></div>
        <div class="stars"></div>
        <div class="fl"></div>
      </div>
      <div class="job"></div>
      <div class="hint"></div>
      <div class="toast"></div>
      <div class="big"></div>
      <div class="cross">+</div>
      <div class="speedo"><b></b><span>km/h</span><div class="nitro"><i></i></div></div>
      <button class="phoneBtn" title="Teléfono (P)">📱</button>
    `;
    ui.appendChild(r); this.root = r;
    for (const k of ['clock', 'money', 'weapon', 'wi', 'wa', 'stars', 'fl', 'job', 'hint', 'toast', 'big', 'cross', 'speedo', 'phoneBtn']) this.el[k] = r.querySelector('.' + k) as HTMLElement;
    this.el.hp = r.querySelector('.hp i') as HTMLElement; this.el.ar = r.querySelector('.ar i') as HTMLElement; this.el.arBar = r.querySelector('.ar') as HTMLElement;
    this.el.spd = r.querySelector('.speedo b') as HTMLElement; this.el.nitro = r.querySelector('.nitro i') as HTMLElement;
    this.mini = r.querySelector('.mini') as HTMLCanvasElement; this.mc = this.mini.getContext('2d')!;
    this.el.phoneBtn.addEventListener('click', () => G.phone.toggle());
    this.el.phoneBtn.addEventListener('touchstart', (e) => { e.preventDefault(); G.phone.toggle(); }, { passive: false });
    this.el.weapon.addEventListener('click', () => G.player.cycle(1));
  }
  private set(k: string, v: string, html = false) { if (this.last[k] === v) return; this.last[k] = v; if (html) this.el[k].innerHTML = v; else this.el[k].textContent = v; }
  toast(msg: string, ms = 1800) { this.el.toast.textContent = msg; this.el.toast.classList.add('on'); this.toastT = ms / 1000; }
  big(msg: string, color = '#ff2bd6', ms = 2500) { this.el.big.innerHTML = msg; this.el.big.style.color = color; this.el.big.classList.add('on'); this.bigT = ms / 1000; }
  show(on: boolean) { this.root.style.display = on ? '' : 'none'; }

  update(dt: number) {
    const P = G.player;
    this.toastT -= dt; if (this.toastT <= 0) this.el.toast.classList.remove('on');
    this.bigT -= dt; if (this.bigT <= 0) this.el.big.classList.remove('on');
    const h = Math.floor(G.world.hour), m = Math.floor((G.world.hour % 1) * 60);
    this.set('clock', `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    this.set('money', fmtMoney(P.money));
    this.el.hp.style.width = Math.max(0, (P.hp / P.maxHp) * 100) + '%';
    this.el.ar.style.width = P.armor + '%'; this.el.arBar.style.display = P.armor > 0 ? '' : 'none';
    const w = WMAP[P.weapon];
    this.set('wi', w.icon);
    this.set('wa', w.maxAmmo ? (G.cheats.infAmmo ? '∞' : String(P.ammo[w.id] ?? 0)) : w.name);
    const stars = Math.ceil(G.wanted - 0.01);
    let s = '';
    for (let i = 1; i <= 5; i++) s += `<i class="${i <= stars ? 'on' : ''}${i <= stars && G.wantedSeen > 16 ? ' blink' : ''}">★</i>`;
    this.set('stars', s, true);
    this.set('fl', `🦩 ${G.pickups.found.size}/${G.world.flamingos.length}`);
    this.set('job', G.jobs.status() ?? '');
    this.el.job.style.display = G.jobs.active ? '' : 'none';
    // hints
    let hint = '';
    if (!P.vehicle && P.alive && !P.ragdolled) {
      const k = G.input.isTouch ? '🚗' : 'F';
      const spot = G.interiors.nearSpot(P.pos.x, P.pos.z);
      const { door, v } = P.interactTargets();
      if (spot) hint = `${k} · ${spot.label}`;
      else if (door) hint = `${k} · entrar a ${door.name}`;
      else if (v) hint = `${G.input.isTouch ? '🚗' : 'F'} · subir a ${v.def.icon} ${v.def.name}${v.driver ? ' (¡robar!)' : ''}`;
    }
    if (P.ragdolled && P.alive) hint = G.input.isTouch ? '🤸 para levantarte' : 'G para levantarte';
    this.set('hint', hint); this.el.hint.style.display = hint ? '' : 'none';
    const gun = !P.vehicle && w.kind !== 'melee';
    this.el.cross.style.display = (G.cam.fp && !P.vehicle) || (gun && (P.aiming || G.input.isTouch)) || (P.vehicle && (P.vehicle.def.kind === 'tank' || P.vehicle.def.kind === 'heli')) ? '' : 'none';
    if (P.vehicle) {
      this.el.speedo.style.display = '';
      this.set('spd', String(Math.round(Math.abs(P.vehicle.fwdSpeed) * 3.6 * (P.vehicle.flies ? 1 : 1))));
      this.el.nitro.style.width = (G.cheats.nitro ? 100 : P.nitro) + '%';
    } else this.el.speedo.style.display = 'none';
    this.drawMini();
  }

  private drawMini() {
    const c = this.mc, S = 300, P = G.player, pp = P.vehicle ? P.vehicle.pos : P.pos;
    const mapPx = G.world.mapCanvas.width; const scale = 1.15; // canvas px per world metre
    const k = (mapPx / World.MAP.size);
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#1c7fa6'; c.fillRect(0, 0, S, S);
    c.translate(S / 2, S / 2); c.rotate(G.cam.yaw + Math.PI);
    const [mx, my] = G.world.toMap(pp.x, pp.z, mapPx);
    c.scale(scale / k, scale / k); c.translate(-mx, -my);
    c.drawImage(G.world.mapCanvas, 0, 0);
    const dot = (x: number, z: number, col: string, r = 5) => { const [a, b] = G.world.toMap(x, z, mapPx); c.fillStyle = col; c.beginPath(); c.arc(a, b, r * k / scale, 0, Math.PI * 2); c.fill(); };
    for (const a of G.actors) {
      if (a === P || !a.alive) continue;
      const ap = a.vehicle ? a.vehicle.pos : a.pos;
      if (Math.abs(ap.x - pp.x) > 150 || Math.abs(ap.z - pp.z) > 150) continue;
      if (a.kind === 'cop' && G.wanted > 0) dot(ap.x, ap.z, Math.floor(G.time * 4) % 2 ? '#ff2040' : '#2060ff', 6);
      else if (a.kind === 'gang' && (G.peds.gangAngry > 0)) dot(ap.x, ap.z, '#ff7a30', 4);
    }
    const t = G.jobs.target; if (t) dot(t.x, t.z, '#ffe600', 9);
    const wp = G.phone.waypoint; if (wp) dot(wp.x, wp.z, '#ff2bd6', 8);
    c.restore();
    // player arrow
    c.save(); c.translate(S / 2, S / 2); c.rotate(-(P.heading - G.cam.yaw) + (P.vehicle ? -(P.vehicle.heading - P.heading) : 0));
    c.fillStyle = '#fff'; c.strokeStyle = '#ff2bd6'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, -16); c.lineTo(11, 12); c.lineTo(0, 6); c.lineTo(-11, 12); c.closePath(); c.fill(); c.stroke();
    c.restore();
    c.strokeStyle = '#ff2bd6'; c.lineWidth = 6; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#fff'; c.font = 'bold 26px sans-serif'; c.textAlign = 'center';
    const ny = -Math.cos(G.cam.yaw + Math.PI), nx = Math.sin(G.cam.yaw + Math.PI);
    c.fillText('N', S / 2 + nx * 0 - Math.sin(-(G.cam.yaw + Math.PI)) * 120, S / 2 - Math.cos(-(G.cam.yaw + Math.PI)) * 120 + 9);
    void ny;
  }
}
