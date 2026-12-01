/** Unified input: on-screen touch controls (phones), keyboard + mouse, and gamepads. */
export class Input {
  constructor(canvas, ui) {
    this.canvas = canvas; this.ui = ui;
    this.move = { x: 0, y: 0 }; this.look = { x: 0, y: 0 };
    this.held = {}; this.pressed = {};
    this.keys = {}; this.touchMode = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.sens = 1;
    this.aimToggle = false;
    this._joy = null; this._look = null;
    this.bindKeyboard();
    this.buildTouch();
  }
  // ------------------------------------------------------------------ keyboard / mouse
  bindKeyboard() {
    const map = { KeyF: 'enter', KeyE: 'action', Space: 'jump', ShiftLeft: 'sprint', KeyQ: 'weapon', KeyM: 'map', Escape: 'pause', KeyP: 'pause', KeyR: 'reload', KeyH: 'horn' };
    addEventListener('keydown', (e) => {
      if (e.repeat) return; this.keys[e.code] = true;
      const a = map[e.code]; if (a) { this.held[a] = true; this.pressed[a] = true; }
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; const a = map[e.code]; if (a) this.held[a] = false; });
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.touchMode) return;
      if (document.pointerLockElement !== this.canvas) { this.canvas.requestPointerLock?.(); return; }
      if (e.button === 0) { this.held.fire = true; this.pressed.fire = true; }
      if (e.button === 2) this.held.aim = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.held.fire = false; if (e.button === 2) this.held.aim = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { if (document.pointerLockElement === this.canvas) { this.look.x += e.movementX * 0.0022; this.look.y += e.movementY * 0.0022; } });
  }
  // ------------------------------------------------------------------ touch
  buildTouch() {
    const root = document.createElement('div'); root.id = 'touch'; this.ui.appendChild(root); this.touchRoot = root;
    if (!this.touchMode) root.style.display = 'none';
    const joy = document.createElement('div'); joy.className = 'joy'; joy.innerHTML = '<div class="knob"></div>'; root.appendChild(joy); this.joyEl = joy;
    const btn = (id, label, cls = '') => {
      const b = document.createElement('div'); b.className = 'tbtn ' + cls; b.dataset.id = id; b.innerHTML = label; root.appendChild(b);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); b.classList.add('on');
        if (id === 'aim') { this.aimToggle = !this.aimToggle; b.classList.toggle('lock', this.aimToggle); }
        else { this.held[id] = true; this.pressed[id] = true; }
      });
      const up = (e) => { e.preventDefault(); b.classList.remove('on'); if (id !== 'aim') this.held[id] = false; };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      return b;
    };
    this.btns = {
      fire: btn('fire', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5" stroke="currentColor" stroke-width="2"/></svg>', 'big'),
      aim: btn('aim', 'APUNTAR'),
      jump: btn('jump', 'SALTAR'),
      sprint: btn('sprint', 'CORRER'),
      enter: btn('enter', '<svg viewBox="0 0 24 24"><path d="M4 15l2-6h12l2 6v4h-2v-2H6v2H4z" fill="currentColor"/></svg>'),
      action: btn('action', 'USAR', 'act'),
      weapon: btn('weapon', 'ARMA'),
      brake: btn('brake', 'FRENO'),
      map: btn('map', 'MAPA', 'top'),
      pause: btn('pause', '❚❚', 'top'),
    };
    // joystick (left half) & camera look (right half)
    const zoneL = (x) => x < innerWidth * 0.42;
    root.addEventListener('pointerdown', (e) => {
      if (e.target !== root) return; e.preventDefault();
      if (zoneL(e.clientX) && !this._joy) { this._joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY }; joy.style.left = e.clientX - 70 + 'px'; joy.style.top = e.clientY - 70 + 'px'; joy.classList.add('active'); }
      else if (!this._look) this._look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    root.addEventListener('pointermove', (e) => {
      if (this._joy && e.pointerId === this._joy.id) {
        let dx = e.clientX - this._joy.ox, dy = e.clientY - this._joy.oy; const d = Math.hypot(dx, dy), m = 60;
        if (d > m) { dx *= m / d; dy *= m / d; }
        joy.firstChild.style.transform = `translate(${dx}px,${dy}px)`;
        this.move.x = dx / m; this.move.y = -dy / m;
      } else if (this._look && e.pointerId === this._look.id) {
        this.look.x += (e.clientX - this._look.x) * 0.0055 * this.sens; this.look.y += (e.clientY - this._look.y) * 0.0045 * this.sens;
        this._look.x = e.clientX; this._look.y = e.clientY;
      }
    });
    const end = (e) => {
      if (this._joy && e.pointerId === this._joy.id) { this._joy = null; this.move.x = this.move.y = 0; joy.firstChild.style.transform = ''; joy.classList.remove('active'); joy.style.left = ''; joy.style.top = ''; }
      if (this._look && e.pointerId === this._look.id) this._look = null;
    };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  }
  setContext(ctx) {
    // ctx: { vehicle, actionLabel, armed }
    if (!this.touchMode) return;
    const b = this.btns, show = (k, v) => { b[k].style.display = v ? '' : 'none'; };
    show('jump', !ctx.vehicle); show('sprint', !ctx.vehicle); show('aim', !ctx.vehicle && ctx.armed); show('brake', ctx.vehicle);
    show('action', !!ctx.actionLabel); if (ctx.actionLabel && b.action.textContent !== ctx.actionLabel) b.action.textContent = ctx.actionLabel;
    show('fire', ctx.armed); show('weapon', !ctx.vehicle);
    b.enter.classList.toggle('glow', !!ctx.canEnter);
  }
  setVisible(v) { this.touchRoot.style.display = v && this.touchMode ? '' : 'none'; }
  // ------------------------------------------------------------------ per frame
  poll() {
    if (!this.touchMode) {
      const k = this.keys;
      this.move.x = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      this.move.y = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      this.held.brake = !!k.Space;
    }
    const pads = navigator.getGamepads?.() || [];
    for (const p of pads) {
      if (!p) continue; const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
      if (dz(p.axes[0]) || dz(p.axes[1])) { this.move.x = dz(p.axes[0]); this.move.y = -dz(p.axes[1]); }
      this.look.x += dz(p.axes[2]) * 0.05; this.look.y += dz(p.axes[3]) * 0.04;
      const bt = (i) => p.buttons[i]?.pressed;
      const set = (id, v) => { if (v && !this.held[id]) this.pressed[id] = true; this.held[id] = v; };
      set('fire', bt(7)); set('aim', bt(6)); set('jump', bt(0)); set('enter', bt(3)); set('action', bt(2)); set('sprint', bt(1)); set('weapon', bt(5)); set('pause', bt(9)); set('map', bt(8)); set('brake', bt(4));
      if (this.touchMode && p.connected) { this.touchMode = false; this.setVisible(false); }
    }
  }
  get aiming() { return !!this.held.aim || this.aimToggle; }
  consume(id) { const v = !!this.pressed[id]; this.pressed[id] = false; return v; }
  takeLook() { const l = { x: this.look.x, y: this.look.y }; this.look.x = this.look.y = 0; return l; }
  endFrame() { this.pressed = {}; }
}
