// Tiny procedural sound effects + ambient wind/ocean bed (no audio files).
export class Sfx {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  private wind: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  volume = 0.7;

  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = (window.AudioContext || (window as any).webkitAudioContext);
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(this.ctx.destination);
    // ambient noise bed
    const buf = this.noiseBuf(2);
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.windFilter = this.ctx.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 400;
    this.wind = this.ctx.createGain(); this.wind.gain.value = 0.0;
    src.connect(this.windFilter); this.windFilter.connect(this.wind); this.wind.connect(this.master); src.start();
  }

  setVolume(v: number) { this.volume = v; if (this.master) this.master.gain.value = v; }

  private noiseBuf(sec: number) {
    const ctx = this.ctx!; const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  /** amount 0..1 of wind, cutoff shifts with speed (flying fast = roaring). */
  ambient(amount: number, speed: number) {
    if (!this.ctx || !this.wind || !this.windFilter) return;
    const t = this.ctx.currentTime;
    this.wind.gain.setTargetAtTime(amount * 0.12 + Math.min(0.25, speed / 400), t, 0.3);
    this.windFilter.frequency.setTargetAtTime(300 + Math.min(3000, speed * 25), t, 0.3);
  }

  private burst(freq: number, dur: number, gain: number, q = 1, type: BiquadFilterType = 'bandpass') {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf(dur + 0.05);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur + 0.05);
  }
  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', slide = 0) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  }

  dig(hard: boolean) { this.burst(hard ? 1800 : 500, hard ? 0.09 : 0.14, 0.35, hard ? 3 : 1.2); }
  place() { this.burst(300, 0.12, 0.4, 1); this.tone(120, 0.08, 0.2); }
  chop() { this.burst(900, 0.08, 0.4, 2); this.tone(180, 0.06, 0.15, 'triangle'); }
  step(soft: boolean) { this.burst(soft ? 350 : 700, 0.06, 0.12, 1); }
  hurt() { this.tone(220, 0.25, 0.3, 'sawtooth', 0.5); }
  hit() { this.burst(1200, 0.06, 0.3, 2); this.tone(300, 0.08, 0.15, 'square', 0.6); }
  eat() { for (let i = 0; i < 3; i++) setTimeout(() => this.burst(700, 0.07, 0.25, 2), i * 120); }
  pickup() { this.tone(660, 0.07, 0.15); setTimeout(() => this.tone(990, 0.08, 0.12), 60); }
  splash() { this.burst(800, 0.4, 0.3, 0.6, 'lowpass'); }
  ui() { this.tone(880, 0.05, 0.08, 'triangle'); }
  ringtone() { [0, 180, 360].forEach((d, i) => setTimeout(() => this.tone(i === 1 ? 784 : 659, 0.15, 0.18, 'sine'), d)); }
  dialtone() { this.tone(425, 0.9, 0.08, 'sine'); }
  message() { this.tone(988, 0.06, 0.12, 'sine'); setTimeout(() => this.tone(1319, 0.08, 0.1, 'sine'), 80); }
  shutter() { this.burst(2500, 0.05, 0.25, 3); setTimeout(() => this.tone(1400, 0.03, 0.06, "triangle"), 60); }
  whoosh() { this.burst(600, 0.6, 0.25, 0.5, 'lowpass'); }
}
