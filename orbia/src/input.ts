// Phone-first input: floating joystick (left), drag-to-look + tap/hold on the world (right),
// on-screen buttons; keyboard + mouse fallback for desktop testing.
import type { Controls } from './player';

export class Input {
  c: Controls = { mx: 0, mz: 0, look: [0, 0], jump: false, down: false, sprint: false };
  digHeld = false;        // continuous mining
  useQueued = false;      // a tap → place / attack / eat
  sens = 1;
  enabled = true;
  onFlyToggle: (() => void) | null = null;
  touchMode = false;
  private keys = new Set<string>();
  private joyId = -1; private joyX = 0; private joyY = 0;
  private lookId = -1; private lookX = 0; private lookY = 0; private lookT = 0; private lookMoved = 0; private holdTimer = 0;
  private lastJump = 0;
  private btnDig = false; private btnJump = false; private btnDown = false;

  constructor(private canvas: HTMLElement, private joy: HTMLElement, private knob: HTMLElement) {
    canvas.addEventListener('touchstart', e => this.ts(e), { passive: false });
    canvas.addEventListener('touchmove', e => this.tm(e), { passive: false });
    canvas.addEventListener('touchend', e => this.te(e), { passive: false });
    canvas.addEventListener('touchcancel', e => this.te(e), { passive: false });
    window.addEventListener('keydown', e => { this.keys.add(e.code); if (e.code === 'KeyF') this.onFlyToggle?.(); if (e.code === 'Space') this.jumpTap(); });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    canvas.addEventListener('mousedown', e => {
      if (this.touchMode || !this.enabled) return;
      if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
      if (e.button === 0) this.digHeld = true;
      if (e.button === 2) this.useQueued = true;
    });
    window.addEventListener('mouseup', e => { if (e.button === 0) this.digHeld = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('mousemove', e => {
      if (document.pointerLockElement === canvas && this.enabled) { this.c.look[0] += e.movementX * 0.0024 * this.sens; this.c.look[1] += e.movementY * 0.0024 * this.sens; }
    });
  }

  bindButton(el: HTMLElement, kind: 'jump' | 'down' | 'dig' | 'use') {
    const on = (e: Event) => {
      e.preventDefault(); e.stopPropagation(); el.classList.add('on');
      if (kind === 'jump') { this.btnJump = true; this.jumpTap(); }
      if (kind === 'down') this.btnDown = true;
      if (kind === 'dig') this.btnDig = true;
      if (kind === 'use') this.useQueued = true;
    };
    const off = (e: Event) => {
      e.preventDefault(); el.classList.remove('on');
      if (kind === 'jump') this.btnJump = false;
      if (kind === 'down') this.btnDown = false;
      if (kind === 'dig') this.btnDig = false;
    };
    el.addEventListener('touchstart', on, { passive: false }); el.addEventListener('touchend', off, { passive: false }); el.addEventListener('touchcancel', off, { passive: false });
    el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); el.addEventListener('mouseleave', off);
  }

  private jumpTap() {
    const now = performance.now();
    if (now - this.lastJump < 300) this.onFlyToggle?.(); // double-tap jump toggles flight (creative)
    this.lastJump = now;
  }

  private ts(e: TouchEvent) {
    e.preventDefault(); this.touchMode = true;
    if (!this.enabled) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < window.innerWidth * 0.42 && this.joyId < 0) {
        this.joyId = t.identifier; this.joyX = t.clientX; this.joyY = t.clientY;
        this.joy.style.display = 'block'; this.joy.style.left = t.clientX - 60 + 'px'; this.joy.style.top = t.clientY - 60 + 'px';
        this.knob.style.transform = 'translate(0px,0px)';
      } else if (this.lookId < 0) {
        this.lookId = t.identifier; this.lookX = t.clientX; this.lookY = t.clientY; this.lookT = performance.now(); this.lookMoved = 0;
        clearTimeout(this.holdTimer);
        this.holdTimer = window.setTimeout(() => { if (this.lookMoved < 14) this.digHeld = true; }, 320);
      }
    }
  }
  private tm(e: TouchEvent) {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) {
        let dx = t.clientX - this.joyX, dy = t.clientY - this.joyY; const l = Math.hypot(dx, dy), max = 55;
        if (l > max) { dx *= max / l; dy *= max / l; }
        this.knob.style.transform = `translate(${dx}px,${dy}px)`;
        this.c.mx = dx / max; this.c.mz = -dy / max;
        this.c.sprint = l > max * 1.25;
      } else if (t.identifier === this.lookId) {
        const dx = t.clientX - this.lookX, dy = t.clientY - this.lookY;
        this.lookMoved += Math.abs(dx) + Math.abs(dy);
        this.c.look[0] += dx * 0.0052 * this.sens; this.c.look[1] += dy * 0.0052 * this.sens;
        this.lookX = t.clientX; this.lookY = t.clientY;
      }
    }
  }
  private te(e: TouchEvent) {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) { this.joyId = -1; this.c.mx = 0; this.c.mz = 0; this.c.sprint = false; this.joy.style.display = 'none'; }
      else if (t.identifier === this.lookId) {
        this.lookId = -1; clearTimeout(this.holdTimer);
        if (!this.digHeld && performance.now() - this.lookT < 260 && this.lookMoved < 14) this.useQueued = true;
        this.digHeld = false;
      }
    }
  }

  /** Call once per frame: merges keyboard + buttons into controls. */
  poll(): Controls {
    const k = this.keys;
    if (!this.touchMode) {
      const x = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), z = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      this.c.mx = x; this.c.mz = z; this.c.sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    }
    this.c.jump = k.has('Space') || this.btnJump;
    this.c.down = k.has('KeyC') || k.has('ControlLeft') || this.btnDown;
    return this.c;
  }

  get digging() { return this.digHeld || this.btnDig; }

  release() {
    this.joyId = -1; this.lookId = -1; this.digHeld = false; this.btnDig = this.btnJump = this.btnDown = false;
    this.c.mx = this.c.mz = 0; this.c.sprint = false; this.joy.style.display = 'none';
  }
}
