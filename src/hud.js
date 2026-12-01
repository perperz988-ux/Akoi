import { WORLD } from './terrain.js';
import { WEAPONS } from './player.js';

const h = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };

export class Hud {
  constructor(game, root) {
    this.game = game; this.root = root;
    const hud = (this.el = h('div', 'hud')); root.appendChild(hud);
    this.mini = h('canvas', 'minimap'); this.mini.width = this.mini.height = 200; hud.appendChild(this.mini);
    this.bars = h('div', 'bars', '<div class="hp"><i></i></div><div class="ar"><i></i></div>'); hud.appendChild(this.bars);
    this.tr = h('div', 'tr', '<div class="clock"></div><div class="money"></div><div class="stars"></div><div class="weap"></div>'); hud.appendChild(this.tr);
    this.obj = h('div', 'objective'); hud.appendChild(this.obj);
    this.sub = h('div', 'subtitle'); hud.appendChild(this.sub);
    this.cross = h('div', 'cross'); hud.appendChild(this.cross);
    this.hit = h('div', 'hitm'); hud.appendChild(this.hit);
    this.banner = h('div', 'banner'); root.appendChild(this.banner);
    this.toasts = h('div', 'toasts'); hud.appendChild(this.toasts);
    this.dmg = h('div', 'dmg'); root.appendChild(this.dmg);
    this.timer = h('div', 'timer'); hud.appendChild(this.timer);
    this.prog = h('div', 'mprog'); hud.appendChild(this.prog);
    this.fade = h('div', 'fade'); root.appendChild(this.fade);
    this.mapEl = h('div', 'bigmap hidden', '<canvas></canvas><div class="close">CERRAR</div>'); root.appendChild(this.mapEl);
    this.mapEl.querySelector('.close').onclick = () => this.toggleMap(false);
    this.menu = h('div', 'menu hidden'); root.appendChild(this.menu);
    this.loading = h('div', 'loading', '<div class="logo">ISLA <b>BRAVA</b></div><div class="lbar"><i></i></div><div class="ltxt">Cargando…</div>'); root.appendChild(this.loading);
    this.starFlash = 0; this.subT = 0; this.mapOpen = false;
  }
  setLoading(f, txt) { this.loading.querySelector('i').style.width = Math.round(f * 100) + '%'; if (txt) this.loading.querySelector('.ltxt').textContent = txt; }
  hideLoading() { this.loading.classList.add('gone'); setTimeout(() => this.loading.remove(), 800); }
  show(v) { this.el.style.display = v ? '' : 'none'; }

  toast(t, dur = 3) { const e = h('div', 'toast', t); this.toasts.appendChild(e); setTimeout(() => e.classList.add('out'), dur * 1000); setTimeout(() => e.remove(), dur * 1000 + 600); while (this.toasts.children.length > 3) this.toasts.firstChild.remove(); }
  subtitle(who, text, dur = 4) { this.sub.innerHTML = who ? `<b>${who}:</b> ${text}` : text; this.sub.classList.add('on'); this.subT = dur; }
  objective(t) { this.obj.innerHTML = t || ''; this.obj.classList.toggle('on', !!t); }
  bigBanner(title, sub = '', color = '#ffd23a', dur = 3.5) {
    this.banner.innerHTML = `<div class="t" style="color:${color}">${title}</div><div class="s">${sub}</div>`;
    this.banner.classList.remove('on'); void this.banner.offsetWidth; this.banner.classList.add('on');
    clearTimeout(this._bt); this._bt = setTimeout(() => this.banner.classList.remove('on'), dur * 1000);
  }
  flashStars() { this.starFlash = 2; }
  damageFlash() { this.dmg.classList.remove('on'); void this.dmg.offsetWidth; this.dmg.classList.add('on'); }
  hitmarker(kill) { this.hit.className = 'hitm on' + (kill ? ' kill' : ''); clearTimeout(this._ht); this._ht = setTimeout(() => (this.hit.className = 'hitm'), 120); }
  async fadeOut(v, ms = 500) { this.fade.style.transition = `opacity ${ms}ms`; this.fade.style.opacity = v ? 1 : 0; await new Promise((r) => setTimeout(r, ms)); }

  update(dt) {
    const g = this.game, p = g.player;
    this.subT -= dt; if (this.subT <= 0) this.sub.classList.remove('on');
    this.bars.querySelector('.hp i').style.width = p.health + '%';
    this.bars.querySelector('.hp').classList.toggle('low', p.health < 30);
    this.bars.querySelector('.ar').style.display = p.armor > 0 ? '' : 'none';
    this.bars.querySelector('.ar i').style.width = p.armor + '%';
    const tr = this.tr;
    const hh = Math.floor(g.atm.hour), mm = Math.floor((g.atm.hour % 1) * 60);
    tr.querySelector('.clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    tr.querySelector('.money').textContent = '$' + Math.floor(p.money).toLocaleString('es');
    this.starFlash -= dt;
    const w = g.npcs.wanted, blink = (g.npcs.searching && Math.floor(g.time * 3) % 2) || (this.starFlash > 0 && Math.floor(g.time * 8) % 2);
    let st = ''; for (let i = 0; i < 5; i++) st += `<span class="${i < w ? (blink ? 'on dim' : 'on') : ''}">★</span>`;
    tr.querySelector('.stars').innerHTML = st;
    tr.querySelector('.weap').innerHTML = p.weapon === 'fists' ? 'Sin arma' : `${WEAPONS[p.weapon].name} <b>${p.ammo[p.weapon] || 0}</b>`;
    const armed = p.weapon !== 'fists' && p.alive && !p.swimming;
    this.cross.style.display = armed && (g.input.aiming || g.input.held.fire || p.vehicle) ? '' : 'none';
    this.drawMinimap();
    if (this.mapOpen) this.drawBigMap();
  }
  w2m(x, z, cx, cz, scale, rot, R) {
    const dx = (x - cx) * scale, dz = (z - cz) * scale;
    const c = Math.cos(rot), s = Math.sin(rot);
    return [R + dx * c - dz * s, R + dx * s + dz * c];
  }
  drawMinimap() {
    const g = this.game, p = g.player, c = this.mini, ctx = c.getContext('2d'), R = c.width / 2;
    const v = p.vehicle; const scale = v ? (v.kind === 'boat' ? 0.18 : 0.32) : 0.55;
    const px = v ? v.x : p.x, pz = v ? v.z : p.z;
    const rot = Math.PI + g.cam.yaw; // camera-up
    ctx.save(); ctx.clearRect(0, 0, c.width, c.height);
    ctx.beginPath(); ctx.arc(R, R, R - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#123a52'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(R, R); ctx.rotate(rot); ctx.scale(scale, scale);
    const img = g.mapImage, k = img.width / WORLD;
    ctx.drawImage(img, -(px + WORLD / 2), -(pz + WORLD / 2), WORLD, WORLD);
    void k;
    ctx.restore();
    // blips
    const blip = (x, z, color, size = 5, shape = 'dot', clampEdge = false) => {
      let [bx, by] = this.w2m(x, z, px, pz, scale, rot, R);
      const dx = bx - R, dy = by - R, d = Math.hypot(dx, dy);
      if (d > R - 8) { if (!clampEdge) return; bx = R + dx / d * (R - 8); by = R + dy / d * (R - 8); }
      ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); if (shape === 'sq') ctx.rect(bx - size, by - size, size * 2, size * 2); else ctx.arc(bx, by, size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    blip(g.world.poi.villa.x, g.world.poi.villa.z, '#3ad16a', 6, 'sq', true);
    for (const n of g.npcs.list) if (!n.dead && (n.team === 'cop' || g.npcs.hostile(n) || n.marked)) blip(n.x, n.z, n.team === 'cop' ? (Math.floor(g.time * 6) % 2 ? '#3a7bff' : '#ff3a3a') : '#ff3030', 3.5);
    for (const vv of g.vehicles) if (vv.blip && !vv.dead) blip(vv.x, vv.z, vv.blip, 5, 'dot', true);
    for (const m of g.missions.markers) blip(m.x, m.z, m.color || '#ffd23a', 7, 'dot', true);
    if (!g.missions.active) for (const s of g.missions.available()) blip(s.x, s.z, '#ffd23a', 6, 'sq', true);
    // player arrow
    ctx.save(); ctx.translate(R, R); ctx.rotate(rot - (v ? v.yaw : p.yaw) + Math.PI);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(R, R, R - 2, 0, Math.PI * 2); ctx.stroke();
    // north marker
    const [nx, ny] = this.w2m(px, pz - 1e5, px, pz, 1, rot, R); const nd = Math.hypot(nx - R, ny - R);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', R + (nx - R) / nd * (R - 14), R + (ny - R) / nd * (R - 14) + 5);
  }
  toggleMap(v = !this.mapOpen) { this.mapOpen = v; this.mapEl.classList.toggle('hidden', !v); this.game.paused = v; }
  drawBigMap() {
    const g = this.game, c = this.mapEl.querySelector('canvas');
    const S = Math.min(innerWidth, innerHeight) * 0.92; if (c.width !== Math.round(S)) { c.width = c.height = Math.round(S); }
    const ctx = c.getContext('2d'); ctx.drawImage(g.mapImage, 0, 0, S, S);
    const m = (x, z) => [((x + WORLD / 2) / WORLD) * S, ((z + WORLD / 2) / WORLD) * S];
    ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
    for (const isl of g.islands) { const [x, y] = m(isl.x, isl.z); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(isl.name.toUpperCase(), x + 1, y + 1); ctx.fillStyle = '#fff'; ctx.fillText(isl.name.toUpperCase(), x, y); }
    const icon = (x, z, col, label) => { const [a, b] = m(x, z); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(a, b, 7, 0, 7); ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke(); if (label) { ctx.fillStyle = '#fff'; ctx.fillText(label, a, b - 11); } };
    const P = g.world.poi;
    icon(P.villa.x, P.villa.z, '#3ad16a', 'CASA');
    icon(P.marina.x, P.marina.z, '#4ac0ff', 'PUERTO');
    icon(P.store.x, P.store.z, '#ffd23a', 'TIENDA'); icon(P.bar.x, P.bar.z, '#36f0d0', 'LA OLA');
    for (const mk of g.missions.markers) icon(mk.x, mk.z, mk.color || '#ffd23a', 'OBJETIVO');
    const p = g.player; const [px, py] = m(p.x, p.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(-p.yaw + Math.PI); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  // -------------------------------------------------------------- menus
  showMenu(title, items, sub = '') {
    this.menu.innerHTML = `<div class="mbox"><div class="mt">${title}</div>${sub ? `<div class="ms">${sub}</div>` : ''}</div>`;
    const box = this.menu.firstChild;
    for (const it of items) { const b = h('button', 'mbtn' + (it.dim ? ' dim' : ''), it.label); b.onclick = (e) => { e.stopPropagation(); this.game.audio.init(); it.run(); }; box.appendChild(b); }
    this.menu.classList.remove('hidden');
  }
  hideMenu() { this.menu.classList.add('hidden'); }
  title(items) {
    this.menu.innerHTML = `<div class="titlebox"><div class="logo">ISLA <b>BRAVA</b></div><div class="tag">Cayos de Bravura · Una historia de Dante Reyes</div></div>`;
    const box = this.menu.firstChild;
    for (const it of items) { const b = h('button', 'mbtn', it.label); b.onclick = (e) => { e.stopPropagation(); this.game.audio.init(); it.run(); }; box.appendChild(b); }
    this.menu.classList.remove('hidden');
  }
}
