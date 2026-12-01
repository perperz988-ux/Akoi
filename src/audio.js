/** Procedural WebAudio: engines, guns, explosions, sirens, surf ambience, simple music bed. */
export class Audio {
  constructor(game) { this.game = game; this.ctx = null; this.vol = 0.8; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = (this.ctx = new C());
    this.master = ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.connect(this.master); this.out = comp;
    // noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = nb;
    // surf / wind ambience
    const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    this.surf = ctx.createGain(); this.surf.gain.value = 0.05; src.connect(lp).connect(this.surf).connect(this.out); src.start();
    this.surfLfo = 0;
    // engine
    this.eng = ctx.createOscillator(); this.eng.type = 'sawtooth'; this.eng2 = ctx.createOscillator(); this.eng2.type = 'square';
    const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 600; this.engF = ef;
    this.engG = ctx.createGain(); this.engG.gain.value = 0;
    this.eng.connect(ef); this.eng2.connect(ef); ef.connect(this.engG).connect(this.out); this.eng.start(); this.eng2.start();
    // siren
    this.sir = ctx.createOscillator(); this.sir.type = 'triangle'; this.sirG = ctx.createGain(); this.sirG.gain.value = 0;
    this.sir.connect(this.sirG).connect(this.out); this.sir.start(); this.sirenOn = false;
    // music bed (soft pad arpeggio)
    this.musG = ctx.createGain(); this.musG.gain.value = 0.05; this.musG.connect(this.out); this.musT = 0; this.step = 0;
  }
  _pos(p) { if (!p) return 1; const c = this.game.cam.camera.position; const d = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z); return Math.max(0, 1 - d / 250) ** 1.5; }
  _burst(dur, freq, vol, type = 'bandpass', q = 0.8) {
    if (!this.ctx || vol <= 0.001) return; const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  _tone(freq, dur, vol, type = 'sine', slide = 0) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  }
  gun(p, kind, v = 1) { const a = this._pos(p) * v; this._burst(kind === 'rifle' ? 0.18 : 0.25, kind === 'rifle' ? 1400 : 900, 0.9 * a, 'bandpass', 0.6); this._burst(0.12, 180, 0.7 * a, 'lowpass'); }
  boom(p) { const a = this._pos(p); this._burst(1.8, 120, 1.4 * a, 'lowpass'); this._burst(0.6, 600, 0.6 * a); }
  crash(p, imp) { this._burst(0.35, 300, Math.min(1, imp / 20) * this._pos(p), 'lowpass'); }
  splash(p) { this._burst(0.6, 1200, 0.4 * this._pos(p), 'highpass'); }
  whiz() { this._tone(2200, 0.15, 0.06, 'sine', -1600); }
  click() { this._tone(1800, 0.03, 0.1, 'square'); }
  door() { this._burst(0.12, 400, 0.4, 'lowpass'); }
  cash() { this._tone(1320, 0.12, 0.15, 'triangle'); setTimeout(() => this._tone(1760, 0.25, 0.15, 'triangle'), 90); }
  mission(ok = true) { const n = ok ? [523, 659, 784, 1046] : [392, 330, 262]; n.forEach((f, i) => setTimeout(() => this._tone(f, 0.5, 0.18, 'triangle'), i * 130)); }
  siren(on) { this.sirenOn = on; }
  update(dt) {
    if (!this.ctx) return;
    const g = this.game, p = g.player, t = this.ctx.currentTime;
    const v = p.vehicle;
    if (v && !v.dead) {
      const sp = Math.abs(v.speed), boat = v.kind === 'boat';
      const f = (boat ? 45 : 55) + sp * (boat ? 4.5 : 5.5) + Math.abs(v.ctl.throttle) * 15;
      this.eng.frequency.setTargetAtTime(f, t, 0.08); this.eng2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      this.engF.frequency.setTargetAtTime(300 + sp * 40 + Math.abs(v.ctl.throttle) * 400, t, 0.1);
      this.engG.gain.setTargetAtTime(0.06 + Math.abs(v.ctl.throttle) * 0.07, t, 0.1);
    } else this.engG.gain.setTargetAtTime(0, t, 0.2);
    // sirens: any police vehicle with siren near the camera
    let sd = 1e9; for (const x of g.vehicles) if (x.police && x.siren && !x.dead) sd = Math.min(sd, Math.hypot(x.x - p.x, x.z - p.z));
    const sv = sd < 300 ? (1 - sd / 300) * 0.12 : 0;
    this.sir.frequency.setTargetAtTime(700 + Math.sin(t * 6) * 250, t, 0.02); this.sirG.gain.setTargetAtTime(sv, t, 0.2);
    // surf louder near shores / at sea
    this.surf.gain.setTargetAtTime(0.04 + (p.y < 4 ? 0.05 : 0) + (v?.kind === 'boat' ? Math.min(0.12, Math.abs(v.speed) * 0.005) : 0), t, 0.5);
    // music: gentle tropical arpeggio (more tense when wanted)
    this.musT -= dt;
    if (this.musT <= 0) {
      const tense = g.npcs.wanted > 0 || g.missions.combat;
      this.musT = tense ? 0.16 : 0.32;
      const prog = tense ? [[220, 261, 329], [207, 246, 311]] : [[261, 329, 392, 493], [220, 277, 329, 440], [246, 311, 369, 466], [196, 246, 293, 392]];
      const chord = prog[Math.floor(this.step / 8) % prog.length]; const f = chord[this.step % chord.length] * (this.step % 3 === 0 ? 2 : 1);
      const o = this.ctx.createOscillator(); o.type = tense ? 'sawtooth' : 'sine'; o.frequency.value = f;
      const gg = this.ctx.createGain(); gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(tense ? 0.25 : 0.4, t + 0.02); gg.gain.exponentialRampToValueAtTime(0.001, t + (tense ? 0.25 : 0.6));
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = tense ? 900 : 1800;
      o.connect(lp).connect(gg).connect(this.musG); o.start(t); o.stop(t + 0.7);
      this.step++;
    }
  }
}
