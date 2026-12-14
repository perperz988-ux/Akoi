// Audio generado en el momento con Web Audio: música de concierto, motor y efectos.
let ctx = null, master = null;
export function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noiseBuffer() {
  const b = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let noise = null;

function kick(t, vol = 1) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(g).connect(master); o.start(t); o.stop(t + 0.3);
}
function hat(t, vol = 0.15, len = 0.05) {
  const s = ctx.createBufferSource(); s.buffer = noise;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + len);
}
function snare(t, vol = 0.4) {
  const s = ctx.createBufferSource(); s.buffer = noise;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + 0.2);
}
function tone(t, freq, len, type = 'sawtooth', vol = 0.12, cutoff = 2000) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = freq;
  f.type = 'lowpass'; f.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + len + 0.05);
}
const note = (n) => 110 * Math.pow(2, n / 12);

let timer = null;
export function startMusic(artist) {
  if (!audioCtx()) return;
  stopMusic();
  noise = noise || noiseBuffer();
  const step = 60 / artist.bpm / 4;
  const prog = [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]];
  const lead = [12, 15, 19, 17, 15, 12, 10, 12, 15, 19, 22, 19, 17, 15, 12, 10];
  let i = 0, next = ctx.currentTime + 0.1;
  const g = artist.genre;
  timer = setInterval(() => {
    while (next < ctx.currentTime + 0.2) {
      const s = i % 16, bar = Math.floor(i / 16) % 4, chord = prog[bar].map((n) => n + artist.key);
      if (g === 'Reguetón') { if (s % 4 === 0) kick(next); if (s === 3 || s === 6 || s === 11 || s === 14) snare(next, 0.35); }
      else if (g === 'Trap') { if (s === 0 || s === 7 || s === 10) kick(next); if (s === 8) snare(next); hat(next, 0.08, s % 2 ? 0.03 : 0.05); }
      else if (g === 'Sinfónica') { if (s === 0) kick(next, 0.5); }
      else { if (s % 4 === 0) kick(next); if (s % 8 === 4) snare(next, 0.3); if (s % 2 === 1) hat(next); }
      if (s % 4 === 0) tone(next, note(chord[0] - 12), step * 3.5, 'sawtooth', 0.14, 500);
      if (s === 0) for (const n of chord) tone(next, note(n + 12), step * 15, g === 'Sinfónica' ? 'triangle' : 'sawtooth', 0.05, 1600);
      if (s % 2 === 0 && g !== 'Sinfónica') tone(next, note(lead[(s + bar * 4) % 16] + artist.key + 12), step * 1.8, 'square', 0.045, 3000);
      if (g === 'Sinfónica' && s % 4 === 0) tone(next, note(lead[(s / 4 + bar * 4) % 16] + artist.key + 12), step * 4, 'triangle', 0.09, 2500);
      next += step; i++;
    }
  }, 40);
}
export function stopMusic() { if (timer) clearInterval(timer); timer = null; }

let engine = null;
export function engineSound(on, speed = 0, kind = 'super') {
  if (!on) { if (engine) { engine.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1); } return; }
  if (!audioCtx()) return;
  if (!engine) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(master); o.start(); o2.start();
    engine = { o, o2, g, f };
  }
  const base = kind === 'moto' ? 60 : kind === 'f1' ? 90 : 45;
  const gear = (speed % 22) / 22;
  const fr = base + gear * (kind === 'f1' ? 260 : 160) + speed * 0.6;
  engine.o.frequency.setTargetAtTime(fr, ctx.currentTime, 0.05);
  engine.o2.frequency.setTargetAtTime(fr * 0.5, ctx.currentTime, 0.05);
  engine.g.gain.setTargetAtTime(0.05 + Math.min(0.08, speed * 0.002), ctx.currentTime, 0.1);
}

export function cash() {
  if (!audioCtx()) return;
  const t = ctx.currentTime;
  tone(t, 1318, 0.15, 'square', 0.06, 5000); tone(t + 0.08, 1760, 0.3, 'square', 0.06, 5000);
}
export function whoosh() {
  if (!audioCtx()) return;
  noise = noise || noiseBuffer();
  const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(300, ctx.currentTime); f.frequency.linearRampToValueAtTime(1500, ctx.currentTime + 2);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0, ctx.currentTime); g.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 0.8); g.gain.linearRampToValueAtTime(0, ctx.currentTime + 3);
  s.connect(f).connect(g).connect(master); s.start(); s.stop(ctx.currentTime + 3);
}
