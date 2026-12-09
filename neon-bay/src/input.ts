// Keyboard + mouse + touch input. Actions are polled each frame by the game.
export type Action =
  | 'fire' | 'aim' | 'jump' | 'sprint' | 'enter' | 'ragdoll' | 'phone' | 'nextWeapon' | 'prevWeapon'
  | 'up' | 'down' | 'handbrake' | 'horn' | 'camera' | 'map';

const KEYMAP: Record<string, Action[]> = {
  Space: ['jump', 'handbrake', 'up'], ShiftLeft: ['sprint'], ShiftRight: ['sprint'],
  KeyF: ['enter'], Enter: ['enter'], KeyG: ['ragdoll'], KeyP: ['phone'], KeyT: ['phone'], Backquote: ['phone'],
  KeyE: ['nextWeapon'], KeyQ: ['prevWeapon'], KeyC: ['down'], ControlLeft: ['down'], KeyH: ['horn'],
  KeyV: ['camera'], KeyM: ['map'], KeyX: ['fire'],
};

export class Input {
  move = { x: 0, y: 0 };
  lookDX = 0; lookDY = 0;
  private held = new Set<Action>();
  private pressed = new Set<Action>();
  private keys = new Set<string>();
  isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  enabled = true;
  pointerLocked = false;
  touchRoot!: HTMLDivElement;
  private joyId: number | null = null; private joyCx = 0; private joyCy = 0;
  private lookId: number | null = null; private lookX = 0; private lookY = 0;
  private joyKnob!: HTMLDivElement; private joyBase!: HTMLDivElement;
  private touchHeld = new Map<Action, number>();
  mode: 'foot' | 'car' | 'air' | 'none' = 'none';

  constructor(private canvas: HTMLCanvasElement, ui: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Tab') e.preventDefault();
      if (!this.keys.has(e.code)) {
        for (const a of KEYMAP[e.code] ?? []) this.pressed.add(a);
        if (e.code.startsWith('Digit')) this.digit = Number(e.code.slice(5));
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseButtons = 0; });
    canvas.addEventListener('mousedown', (e) => {
      if (this.isTouchEvent) return;
      if (!this.pointerLocked && this.enabled) { canvas.requestPointerLock?.(); }
      this.mouseButtons |= 1 << e.button;
      if (e.button === 0) this.pressed.add('fire');
    });
    window.addEventListener('mouseup', (e) => { this.mouseButtons &= ~(1 << e.button); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === canvas; });
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) { this.lookDX += e.movementX * 0.0025; this.lookDY += e.movementY * 0.0025; }
    });
    window.addEventListener('wheel', (e) => { if (e.deltaY > 0) this.pressed.add('nextWeapon'); else this.pressed.add('prevWeapon'); });
    this.buildTouch(ui);
  }
  digit = -1;
  private mouseButtons = 0;
  private isTouchEvent = false;

  private buildTouch(ui: HTMLElement) {
    const r = document.createElement('div');
    r.id = 'touch';
    r.innerHTML = `
      <div class="zone left"></div><div class="zone right"></div>
      <div class="joy"><div class="knob"></div></div>
      <div class="tbtn" data-a="fire" data-m="foot car air" style="right:22px;bottom:100px;width:86px;height:86px">🔫</div>
      <div class="tbtn" data-a="nextWeapon" data-m="foot car" style="right:30px;bottom:22px;width:60px;height:60px">⟳</div>
      <div class="tbtn" data-a="enter" data-m="foot car air" style="right:124px;bottom:118px;width:62px;height:62px">🚗</div>
      <div class="tbtn" data-a="jump" data-m="foot" style="right:118px;bottom:26px">⤒</div>
      <div class="tbtn" data-a="sprint" data-m="foot car" style="right:198px;bottom:26px">🏃</div>
      <div class="tbtn" data-a="ragdoll" data-m="foot" style="right:204px;bottom:112px;width:54px;height:54px">🤸</div>
      <div class="tbtn" data-a="down" data-m="foot" style="right:270px;bottom:30px;width:50px;height:50px;font-size:20px">▼</div>
      <div class="tbtn" data-a="handbrake" data-m="car" style="right:118px;bottom:26px">⛐</div>
      <div class="tbtn" data-a="horn" data-m="car" style="right:204px;bottom:112px;width:54px;height:54px">📯</div>
      <div class="tbtn" data-a="up" data-m="air" style="right:118px;bottom:26px">▲</div>
      <div class="tbtn" data-a="down" data-m="air" style="right:198px;bottom:26px">▼</div>
      <div class="tbtn" data-a="camera" data-m="foot car air" style="left:20px;top:240px;width:46px;height:46px;font-size:18px">🎥</div>
    `;
    ui.appendChild(r);
    this.touchRoot = r;
    this.joyBase = r.querySelector('.joy') as HTMLDivElement;
    this.joyKnob = r.querySelector('.knob') as HTMLDivElement;
    if (!this.isTouch) r.style.display = 'none';
    const left = r.querySelector('.zone.left') as HTMLDivElement;
    const right = r.querySelector('.zone.right') as HTMLDivElement;
    left.addEventListener('touchstart', (e) => {
      e.preventDefault(); this.isTouchEvent = true;
      const t = e.changedTouches[0];
      if (this.joyId === null) {
        this.joyId = t.identifier; this.joyCx = t.clientX; this.joyCy = t.clientY;
        this.joyBase.style.left = t.clientX - 60 + 'px'; this.joyBase.style.top = t.clientY - 60 + 'px';
        this.joyBase.classList.add('on');
      }
    }, { passive: false });
    right.addEventListener('touchstart', (e) => {
      e.preventDefault(); this.isTouchEvent = true;
      const t = e.changedTouches[0];
      if (this.lookId === null) { this.lookId = t.identifier; this.lookX = t.clientX; this.lookY = t.clientY; }
    }, { passive: false });
    const move = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joyId) {
          let dx = t.clientX - this.joyCx, dy = t.clientY - this.joyCy;
          const l = Math.hypot(dx, dy), m = 55;
          if (l > m) { dx *= m / l; dy *= m / l; }
          this.move.x = dx / m; this.move.y = -dy / m;
          this.joyKnob.style.transform = `translate(${dx}px,${dy}px)`;
        } else if (t.identifier === this.lookId) {
          this.lookDX += (t.clientX - this.lookX) * 0.006; this.lookDY += (t.clientY - this.lookY) * 0.006;
          this.lookX = t.clientX; this.lookY = t.clientY;
        }
      }
    };
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joyId) {
          this.joyId = null; this.move.x = 0; this.move.y = 0;
          this.joyKnob.style.transform = ''; this.joyBase.classList.remove('on');
        } else if (t.identifier === this.lookId) this.lookId = null;
      }
    };
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
    r.querySelectorAll<HTMLDivElement>('.tbtn').forEach((b) => {
      const a = b.dataset.a as Action;
      b.addEventListener('touchstart', (e) => {
        e.preventDefault(); e.stopPropagation(); this.isTouchEvent = true;
        this.pressed.add(a); this.touchHeld.set(a, (this.touchHeld.get(a) ?? 0) + 1); b.classList.add('down');
        // allow look-drag while holding fire
        const t = e.changedTouches[0];
        if (a === 'fire' && this.lookId === null) { this.lookId = t.identifier; this.lookX = t.clientX; this.lookY = t.clientY; }
      }, { passive: false });
      const up = (e: TouchEvent) => {
        e.preventDefault();
        this.touchHeld.set(a, Math.max(0, (this.touchHeld.get(a) ?? 1) - 1)); b.classList.remove('down');
        for (const t of Array.from(e.changedTouches)) if (t.identifier === this.lookId) this.lookId = null;
      };
      b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
    });
  }

  setMode(m: 'foot' | 'car' | 'air' | 'none') {
    if (m === this.mode) return;
    this.mode = m;
    this.touchRoot.querySelectorAll<HTMLDivElement>('.tbtn').forEach((b) => {
      b.style.display = (b.dataset.m ?? '').split(' ').includes(m) ? '' : 'none';
    });
    if (m === 'none') this.touchRoot.classList.add('hidden'); else this.touchRoot.classList.remove('hidden');
  }

  showTouch(on: boolean) { this.isTouch = on; this.touchRoot.style.display = on ? '' : 'none'; }

  /** Call once per frame before reading. */
  poll() {
    if (!this.isTouchEvent || this.joyId === null) {
      let x = 0, y = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
      if (x || y || !this.isTouchEvent) { this.move.x = x; this.move.y = y; if (x && y) { this.move.x *= 0.7071; this.move.y *= 0.7071; } }
    }
    this.held.clear();
    for (const [k, acts] of Object.entries(KEYMAP)) if (this.keys.has(k)) for (const a of acts) this.held.add(a);
    if (this.mouseButtons & 1) this.held.add('fire');
    if (this.mouseButtons & 4) this.held.add('aim');
    for (const [a, n] of this.touchHeld) if (n > 0) this.held.add(a);
  }
  down(a: Action) { return this.enabled && this.held.has(a); }
  hit(a: Action) { return this.enabled && this.pressed.has(a); }
  /** Clear edge-triggered state at the end of the frame. */
  endFrame() { this.pressed.clear(); this.lookDX = 0; this.lookDY = 0; this.digit = -1; }
  releaseAll() { this.touchHeld.clear(); this.keys.clear(); this.mouseButtons = 0; this.move.x = 0; this.move.y = 0; this.joyId = null; this.lookId = null; this.joyBase.classList.remove('on'); this.joyKnob.style.transform = ''; }
}
