// Fully procedural WebAudio: SFX + three synth radio stations.
export const STATIONS = ['📻 Flamingo FM (synthwave)', '📻 Bass Coast 86 (electro)', '📻 Laser Love (pop)', '🔇 Radio off'];

class AudioSys {
  ctx: AudioContext | null = null;
  master!: GainNode; sfx!: GainNode; music!: GainNode;
  private noiseBuf!: AudioBuffer;
  station = 0;
  private nextNote = 0; private step = 0;
  private engineOsc: OscillatorNode | null = null; private engineGain!: GainNode; private engineFilter!: BiquadFilterNode;
  private sirenOsc: OscillatorNode | null = null; private sirenGain!: GainNode;
  musicOn = true;
  volume = 0.8;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.volume; this.master.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.7; this.sfx.connect(this.master);
    this.music = c.createGain(); this.music.gain.value = 0.32; this.music.connect(this.master);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // engine
    this.engineOsc = c.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 50;
    this.engineFilter = c.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 400;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.sfx); this.engineOsc.start();
    this.sirenOsc = c.createOscillator(); this.sirenOsc.type = 'square'; this.sirenOsc.frequency.value = 700;
    const sf = c.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 1500;
    this.sirenGain = c.createGain(); this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(sf).connect(this.sirenGain).connect(this.sfx); this.sirenOsc.start();
    this.nextNote = c.currentTime + 0.1;
  }
  setVolume(v: number) { this.volume = v; if (this.master) this.master.gain.value = v; }

  private noise(t: number, dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'bandpass', dest?: AudioNode) {
    const c = this.ctx!; const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(dest ?? this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  private tone(t: number, freq: number, dur: number, vol: number, type: OscillatorType = 'square', dest?: AudioNode, slideTo?: number) {
    const c = this.ctx!; const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest ?? this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  shot(kind: string, distVol = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const v = distVol;
    if (kind === 'pistol') { this.noise(t, 0.18, 1800, 0.8, 0.9 * v); this.tone(t, 180, 0.08, 0.3 * v, 'square', undefined, 60); }
    else if (kind === 'smg' || kind === 'minigun') { this.noise(t, 0.09, 2400, 1, 0.6 * v); }
    else if (kind === 'shotgun') { this.noise(t, 0.35, 900, 0.5, 1.2 * v); this.tone(t, 120, 0.15, 0.4 * v, 'sawtooth', undefined, 40); }
    else if (kind === 'rifle' || kind === 'sniper') { this.noise(t, 0.25, 1400, 0.6, 1 * v); this.tone(t, 260, 0.06, 0.3 * v, 'square', undefined, 80); }
    else if (kind === 'rocket') { this.noise(t, 0.6, 600, 0.4, 0.7 * v, 'lowpass'); }
    else if (kind === 'blaster') { this.tone(t, 900, 0.35, 0.4 * v, 'sawtooth', undefined, 80); }
    else if (kind === 'tank') { this.noise(t, 0.7, 300, 0.4, 1.4 * v, 'lowpass'); }
    else this.noise(t, 0.1, 2000, 1, 0.5 * v);
  }
  explosion(vol = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.noise(t, 1.6, 180, 0.3, 1.8 * vol, 'lowpass'); this.noise(t, 0.4, 900, 0.4, 0.8 * vol);
    this.tone(t, 90, 0.8, 0.6 * vol, 'sine', undefined, 25);
  }
  punch() { if (!this.ctx) return; const t = this.ctx.currentTime; this.noise(t, 0.12, 500, 1, 0.9); this.tone(t, 140, 0.1, 0.4, 'sine', undefined, 60); }
  swish() { if (!this.ctx) return; this.noise(this.ctx.currentTime, 0.15, 3000, 2, 0.25, 'highpass'); }
  crash(vol = 1) { if (!this.ctx) return; const t = this.ctx.currentTime; this.noise(t, 0.5, 700, 0.5, 1.2 * vol); this.noise(t, 0.3, 3000, 1, 0.4 * vol); }
  pickup() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(t, 880, 0.1, 0.25, 'square'); this.tone(t + 0.08, 1320, 0.18, 0.25, 'square'); }
  cash() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(t, 1568, 0.08, 0.2, 'triangle'); this.tone(t + 0.06, 2093, 0.2, 0.2, 'triangle'); }
  cheat() { if (!this.ctx) return; const t = this.ctx.currentTime; [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.07, f, 0.2, 0.25, 'square')); }
  beep() { if (!this.ctx) return; this.tone(this.ctx.currentTime, 1200, 0.06, 0.15, 'square'); }
  horn() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(t, 330, 0.4, 0.25, 'sawtooth'); this.tone(t, 415, 0.4, 0.2, 'sawtooth'); }
  jetpack() { if (!this.ctx) return; this.noise(this.ctx.currentTime, 0.12, 800, 0.4, 0.25, 'lowpass'); }
  scream() { if (!this.ctx) return; const t = this.ctx.currentTime; const f = 500 + Math.random() * 500; this.tone(t, f, 0.5, 0.08, 'sawtooth', undefined, f * 0.6); }
  stunt() { if (!this.ctx) return; const t = this.ctx.currentTime; [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.05, f, 0.15, 0.2, 'square')); }

  engine(on: boolean, speed01: number, kind = 'car') {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    const base = kind === 'heli' ? 18 : kind === 'bike' ? 70 : kind === 'tank' ? 28 : kind === 'ufo' ? 110 : 42;
    this.engineOsc.frequency.setTargetAtTime(base + speed01 * base * 2.4, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + speed01 * 1200, t, 0.1);
    this.engineGain.gain.setTargetAtTime(on ? 0.09 + speed01 * 0.08 : 0, t, 0.1);
  }
  siren(level: number) {
    if (!this.ctx || !this.sirenOsc) return;
    const t = this.ctx.currentTime;
    this.sirenOsc.frequency.setTargetAtTime(700 + Math.sin(t * 5) * 250, t, 0.05);
    this.sirenGain.gain.setTargetAtTime(Math.min(0.06, level * 0.06), t, 0.2);
  }

  // ---- Radio sequencer ----
  setStation(i: number) { this.station = i; }
  update() {
    if (!this.ctx || !this.musicOn || this.station >= 3) return;
    const c = this.ctx;
    const bpm = [104, 122, 116][this.station];
    const s16 = 60 / bpm / 4;
    while (this.nextNote < c.currentTime + 0.15) {
      this.playStep(this.nextNote, this.step, s16);
      this.nextNote += s16; this.step++;
    }
    if (this.nextNote < c.currentTime - 1) this.nextNote = c.currentTime + 0.05;
  }
  private playStep(t: number, step: number, s16: number) {
    const st = this.station; const m = this.music;
    const bar = Math.floor(step / 16) % 4; const i = step % 16;
    const prog = [[45, 52, 57], [41, 48, 53], [43, 50, 55], [40, 47, 52]][bar]; // Am F G Em
    const prog2 = [[38, 45, 50], [41, 48, 53], [36, 43, 48], [43, 50, 55]][bar];
    const chord = st === 1 ? prog2 : prog;
    const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
    // drums
    if (i % 4 === 0) this.tone(t, 110, 0.25, 0.7, 'sine', m, 40);
    if (i === 4 || i === 12) this.noise(t, st === 1 ? 0.12 : 0.22, 1800, 0.7, 0.5, 'bandpass', m);
    if (i % 2 === 0 || st === 1) this.noise(t, 0.04, 8000, 1, st === 1 ? 0.15 : 0.12, 'highpass', m);
    // bass
    if (st === 0) { this.tone(t, hz(chord[0] - 12), s16 * 0.9, 0.22, 'sawtooth', m); }
    else if (st === 1) { if (i % 2 === 0) this.tone(t, hz(chord[0] - 12 + (i % 8 === 6 ? 12 : 0)), s16 * 1.6, 0.25, 'square', m); }
    else if (i % 4 !== 1) this.tone(t, hz(chord[0] - 12 + (i % 8 >= 4 ? 7 : 0)), s16 * 1.2, 0.22, 'triangle', m);
    // arp / lead
    if (st === 0) { const n = chord[i % 3] + 12 + (i % 8 > 4 ? 12 : 0); this.tone(t, hz(n), s16 * 1.5, 0.06, 'square', m); }
    if (st === 1 && i % 3 === 0) this.tone(t, hz(chord[(i / 3) % 3 | 0] + 24), s16 * 0.8, 0.05, 'sawtooth', m);
    if (st === 2) {
      const mel = [0, 2, 3, 2, 0, -2, 0, 3, 5, 3, 2, 0, 2, 3, 2, -2];
      if (i % 2 === 0) this.tone(t, hz(chord[0] + 24 + mel[(bar * 4 + i / 2) % 16]), s16 * 1.8, 0.06, 'triangle', m);
    }
    // pad
    if (i === 0) for (const n of chord) this.tone(t, hz(n + 12), s16 * 15, 0.035, st === 2 ? 'sine' : 'sawtooth', m);
  }
}
export const audio = new AudioSys();
