// Messaging + calls for the in-game phone. Contacts are the players connected in local mode (and a
// group chat for the whole game) plus "Orbi", a built-in assistant that answers questions about
// the world. Voice/video calls use WebRTC between players (signalled over the game connection);
// the "video" of a videocall is the caller's own view of the game.
import type { Game } from './game';
import { net, Msg } from './net';
import { gameDate, hhmm, dateLong } from './phone';
import { BIOME_NAMES } from './terrain';
import { SEA_R } from './config';
import { $, toast, show, hide } from './ui';

export interface ChatMsg { me: boolean; who: string; text: string; at: string; real: number; }
export const BOT = 'bot', GROUP = 'group';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

interface Call {
  id: string; peer: string; name: string; video: boolean; outgoing: boolean;
  state: 'ringing' | 'connecting' | 'active' | 'ended';
  pc: RTCPeerConnection | null; local: MediaStream | null; t0: number; muted: boolean; bot: boolean;
}
interface Recent { name: string; peer: string; out: boolean; missed: boolean; video: boolean; real: number; secs: number; }

export class Social {
  threads = new Map<string, ChatMsg[]>();
  unread = new Map<string, number>();
  call: Call | null = null;
  private ringTimer = 0;
  private callTick = 0;
  private audioEl: HTMLAudioElement;
  open: string | null = null;           // thread currently on screen
  onUnread: () => void = () => { };

  constructor(private g: Game) {
    this.audioEl = document.createElement('audio'); this.audioEl.autoplay = true; document.body.appendChild(this.audioEl);
    try { const r = JSON.parse(localStorage.getItem('orbia.recents') || '[]'); this.recents = Array.isArray(r) ? r : []; } catch { /* ignore */ }
    $('ciAccept').addEventListener('click', () => this.acceptIncoming());
    $('ciDecline').addEventListener('click', () => this.hangup(true));
  }
  recents: Recent[] = [];

  // ------------------------------------------------------------------ contacts / threads
  contactName(key: string): string {
    if (key === BOT) return 'Orbi (asistente)';
    if (key === GROUP) return `Grupo · ${this.g.planetName()}`;
    return net.names.get(key) ?? 'Jugador';
  }
  contacts(): string[] { return [...(net.active ? [GROUP] : []), ...net.peers(), BOT]; }
  private thread(k: string) { let t = this.threads.get(k); if (!t) { t = this.loadThread(k); this.threads.set(k, t); } return t; }
  private storeKey(k: string) { return k === BOT ? 'orbia.chat.bot' : null; } // only the assistant chat persists; player chats live with the game
  private loadThread(k: string): ChatMsg[] { const s = this.storeKey(k); if (!s) return []; try { return JSON.parse(localStorage.getItem(s) || '[]'); } catch { return []; } }
  private persist(k: string) { const s = this.storeKey(k); if (s) try { localStorage.setItem(s, JSON.stringify(this.thread(k).slice(-80))); } catch { /* full */ } }
  totalUnread() { let n = 0; for (const v of this.unread.values()) n += v; return n; }

  private stamp() { return hhmm(gameDate(this.g.time, this.g.player.pos)); }

  private push(k: string, m: ChatMsg) {
    this.thread(k).push(m); this.persist(k);
    if (!m.me && this.open !== k) { this.unread.set(k, (this.unread.get(k) ?? 0) + 1); this.onUnread(); }
    if (this.open === k) this.renderMessages();
  }

  send(k: string, text: string) {
    text = text.trim().slice(0, 400); if (!text) return;
    this.push(k, { me: true, who: this.g.myName(), text, at: this.stamp(), real: Date.now() });
    if (k === BOT) { setTimeout(() => this.botReply(text), 700 + Math.random() * 700); return; }
    if (!net.active) return;
    if (k === GROUP) net.send({ t: 'chat', text }); else net.sendTo(k, { t: 'chat', text, dm: 1 });
  }

  /** Incoming network chat message. */
  receive(m: Msg) {
    const who = net.names.get(m.from!) ?? 'Jugador';
    const k = m.dm ? m.from! : GROUP;
    this.push(k, { me: false, who, text: String(m.text).slice(0, 400), at: this.stamp(), real: Date.now() });
    if (this.open !== k) { toast(`💬 ${who}: ${String(m.text).slice(0, 60)}`); this.g.sfx.pickup(); }
  }

  /** A short system line in the group chat (joins, leaves). */
  system(text: string) { if (net.active) this.thread(GROUP).push({ me: false, who: '', text, at: this.stamp(), real: Date.now() }); if (this.open === GROUP) this.renderMessages(); }

  // ------------------------------------------------------------------ the assistant
  private status(): string {
    const g = this.g, p = g.player.pos, r = p.length();
    const s = g.world.terrain.surface(p.x / r, p.y / r, p.z / r);
    const d = gameDate(g.time, p);
    const c = g.countries.at(p);
    const alt = r - SEA_R;
    if (g.player.onMoon) return `Estás en la Luna, a ${(alt / 1000).toFixed(1)} km de ${g.planetName()}. Son las ${hhmm(d)} del ${dateLong(d).toLowerCase()}.`;
    return `${alt > 260 ? `Estás en el espacio, a ${(alt / 1000).toFixed(1)} km sobre ${g.planetName()}` : `Estás en ${BIOME_NAMES[s.biome].toLowerCase()}${c ? `, en el país ${c.name}` : ''}`}. Son las ${hhmm(d)} del ${dateLong(d).toLowerCase()}.`;
  }
  private botReply(q: string) {
    const g = this.g, t = q.toLowerCase();
    const p = g.player.pos, d = gameDate(g.time, p);
    let a: string;
    if (/hora|tiempo|fecha|d[ií]a/.test(t)) a = `Son las ${hhmm(d)}. Hoy es ${dateLong(d)} (día ${d.day} en ${g.planetName()}).`;

    else if (/casa|inicio|spawn/.test(t)) a = `Tu casa está a ${Math.round(p.clone().normalize().angleTo(g.spawn.clone().normalize()) * SEA_R)} m. Abre Mapas → Buscar → Casa y pulsa “Cómo llegar”.`;
    else if (/d[oó]nde|estoy|ubica|bioma|en qu[eé] pa[ií]s/.test(t)) a = this.status();
    else if (/pa[ií]s|fundar|frontera|naci[oó]n/.test(t)) a = 'Abre la app Países y pulsa “Fundar un país”: dibuja la frontera en el mapa tocando puntos, ponle nombre, color y escudo.';
    else if (/planeta|nombre/.test(t)) a = `Tu planeta se llama ${g.planetName()}. Puedes cambiarle el nombre en la app Países.`;
    else if (/amig|jugar|local|wifi|multi/.test(t)) a = 'Para jugar con amigos: Pausa → 👥 Partida local. Tu amigo, en la misma Wi-Fi, entra en “Unirse a partida local” desde el menú principal.';
    else if (/hambre|comer|comida/.test(t)) a = 'Come manzanas de los robles, bayas de los arbustos o caza animales y cocina la carne con carbón.';
    else if (/madera|[aá]rbol|talar/.test(t)) a = 'Mantén pulsado sobre un tronco para talarlo. Con un hacha es mucho más rápido.';
    else if (/hola|buenas|hey|qu[eé] tal/.test(t)) a = `¡Hola, ${g.myName()}! Pregúntame la hora, dónde estás, cómo volver a casa o cómo fundar un país.`;
    else if (/gracias/.test(t)) a = '¡De nada! 😊';
    else a = `No estoy seguro… ${this.status()} Prueba a preguntarme “¿qué hora es?”, “¿dónde estoy?” o “¿cómo fundo un país?”.`;
    this.push(BOT, { me: false, who: 'Orbi', text: a, at: this.stamp(), real: Date.now() });
    if (this.open !== BOT) toast('💬 Orbi: ' + a.slice(0, 60));
  }

  // ------------------------------------------------------------------ chats app UI
  renderList(body: HTMLElement, openThread: (k: string) => void) {
    this.open = null;
    const items = this.contacts().map(k => {
      const t = this.thread(k), last = t[t.length - 1], n = this.unread.get(k) ?? 0;
      return `<button class="cl-item" data-k="${k}"><span class="av ${k === BOT ? 'bot' : k === GROUP ? 'grp' : ''}">${k === BOT ? '🤖' : k === GROUP ? '👥' : esc(this.contactName(k)[0] || '?').toUpperCase()}</span>
        <span class="cl-mid"><b>${esc(this.contactName(k))}</b><small>${last ? esc((last.me ? 'Tú: ' : last.who && k === GROUP ? last.who + ': ' : '') + last.text) : k === BOT ? 'Pregúntame la hora, dónde estás…' : 'Toca para escribir'}</small></span>
        <span class="cl-r">${last ? last.at : ''}${n ? `<i>${n}</i>` : ''}</span></button>`;
    }).join('');
    body.innerHTML = `<div class="wa-top"><b>Chats</b><small>${net.active ? `🟢 Partida local · ${net.peers().length + 1} jugadores` : '⚪ Sin conexión · juega en local para chatear con amigos'}</small></div>
      <div class="cl">${items}${net.active ? '' : '<div class="hint" style="padding:12px 16px;color:#667">Para hablar con amigos: Pausa → 👥 Partida local (misma Wi-Fi).</div>'}</div>`;
    body.querySelectorAll<HTMLElement>('.cl-item').forEach(b => b.addEventListener('click', () => openThread(b.dataset.k!)));
  }

  renderThread(body: HTMLElement, k: string, back: () => void) {
    this.open = k; this.unread.delete(k); this.onUnread();
    body.innerHTML = `<div class="wa-top th"><button class="wa-back">‹</button><span class="av ${k === BOT ? 'bot' : k === GROUP ? 'grp' : ''}">${k === BOT ? '🤖' : k === GROUP ? '👥' : esc(this.contactName(k)[0] || '?').toUpperCase()}</span>
      <span class="cl-mid"><b>${esc(this.contactName(k))}</b><small>${k === BOT ? 'en línea' : k === GROUP ? esc([this.g.myName(), ...net.peers().map(p => net.names.get(p) ?? '')].join(', ')) : net.names.has(k) ? 'en línea' : 'desconectado'}</small></span>
      ${k !== GROUP ? `<button class="wa-ic" data-call="0" title="Llamar">📞</button><button class="wa-ic" data-call="1" title="Videollamada">📹</button>` : ''}</div>
      <div class="wa-msgs" id="waMsgs"></div>
      <form class="wa-in" id="waForm"><input id="waText" autocomplete="off" maxlength="400" placeholder="Mensaje"/><button>➤</button></form>`;
    body.querySelector<HTMLElement>('.wa-back')!.onclick = () => { this.open = null; back(); };
    body.querySelectorAll<HTMLElement>('[data-call]').forEach(b => b.onclick = () => this.startCall(k, b.dataset.call === '1'));
    const form = $('waForm'), inp = $<HTMLInputElement>('waText');
    form.addEventListener('submit', e => { e.preventDefault(); this.send(k, inp.value); inp.value = ''; inp.focus(); });
    inp.addEventListener('keydown', e => e.stopPropagation());
    this.renderMessages();
  }

  private renderMessages() {
    const box = document.getElementById('waMsgs'); if (!box || !this.open) return;
    const k = this.open, t = this.thread(k);
    box.innerHTML = (t.length ? '' : `<div class="wa-sys">${k === BOT ? 'Orbi es el asistente del juego. Escríbele algo 👋' : 'Los mensajes viajan directamente entre los teléfonos de la partida local.'}</div>`) +
      t.map(m => m.who === '' && !m.me ? `<div class="wa-sys">${esc(m.text)}</div>` :
        `<div class="wa-b ${m.me ? 'me' : ''}">${!m.me && k === GROUP ? `<b>${esc(m.who)}</b>` : ''}${esc(m.text)}<small>${m.at}${m.me ? ' <span class="tk">✓✓</span>' : ''}</small></div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  // ------------------------------------------------------------------ calls app UI
  renderCalls(body: HTMLElement) {
    const rec = this.recents.slice(0, 30).map(r => `<button class="cl-item" data-n="${esc(r.peer)}" data-v="${r.video ? 1 : 0}"><span class="av ${r.peer === BOT ? 'bot' : ''}">${r.peer === BOT ? '🤖' : esc(r.name[0] || '?').toUpperCase()}</span>
      <span class="cl-mid"><b style="${r.missed ? 'color:#e53935' : ''}">${esc(r.name)}</b><small>${r.out ? '↗' : r.missed ? '↙ perdida' : '↙'} ${r.video ? 'Videollamada' : 'Llamada'}${r.secs ? ' · ' + Math.floor(r.secs / 60) + ':' + String(r.secs % 60).padStart(2, '0') : ''}</small></span>
      <span class="cl-r">${new Date(r.real).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></button>`).join('');
    const con = this.contacts().filter(k => k !== GROUP).map(k => `<div class="cl-item"><span class="av ${k === BOT ? 'bot' : ''}">${k === BOT ? '🤖' : esc(this.contactName(k)[0]).toUpperCase()}</span><span class="cl-mid"><b>${esc(this.contactName(k))}</b><small>${k === BOT ? 'Asistente' : 'En tu partida local'}</small></span>
      <button class="wa-ic" data-c="${k}" data-v="0">📞</button><button class="wa-ic" data-c="${k}" data-v="1">📹</button></div>`).join('');
    body.innerHTML = `<div class="wa-top"><b>Teléfono</b><small>${net.active ? 'Llama a los jugadores de tu partida local' : 'Juega en local para llamar a tus amigos'}</small></div>
      <div class="cl"><div class="ml-sec" style="padding:0 16px">Contactos</div>${con}<div class="ml-sec" style="padding:0 16px">Recientes</div>${rec || '<div class="hint" style="padding:6px 16px;color:#778">Sin llamadas todavía</div>'}</div>`;
    body.querySelectorAll<HTMLElement>('[data-c]').forEach(b => b.onclick = () => this.startCall(b.dataset.c!, b.dataset.v === '1'));
    body.querySelectorAll<HTMLElement>('[data-n]').forEach(b => b.onclick = () => { const k = b.dataset.n!; if (k === BOT || net.names.has(k)) this.startCall(k, b.dataset.v === '1'); else toast('Ese jugador no está conectado'); });
  }

  private addRecent(c: Call, missed: boolean) {
    this.recents.unshift({ name: c.name, peer: c.peer, out: c.outgoing, missed, video: c.video, real: Date.now(), secs: c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0 });
    this.recents = this.recents.slice(0, 40);
    try { localStorage.setItem('orbia.recents', JSON.stringify(this.recents)); } catch { /* ignore */ }
  }

  // ------------------------------------------------------------------ calls
  startCall(peer: string, video: boolean) {
    if (this.call) { toast('Ya estás en una llamada'); return; }
    const bot = peer === BOT;
    if (!bot && !net.names.has(peer)) { toast('Ese jugador no está conectado'); return; }
    this.call = { id: Math.random().toString(36).slice(2), peer, name: this.contactName(peer), video, outgoing: true, state: 'ringing', pc: null, local: null, t0: 0, muted: false, bot };
    this.g.phone.close();
    this.showCallUI();
    this.ring(true);
    if (bot) { setTimeout(() => { if (this.call?.bot) this.botAnswer(); }, 2200); return; }
    net.sendTo(peer, { t: 'call', sub: 'ring', cid: this.call.id, video });
    // nobody answers in 30 s → give up
    setTimeout(() => { if (this.call && this.call.state === 'ringing' && this.call.outgoing) { toast('No contesta'); this.hangup(true); } }, 30000);
  }

  private botAnswer() {
    const c = this.call!; c.state = 'active'; c.t0 = Date.now(); this.ring(false); this.showCallUI();
    const text = `Hola ${this.g.myName()}, soy Orbi. ${this.status()} ¡Que disfrutes de ${this.g.planetName()}!`;
    $('callCap').textContent = '“' + text + '”';
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'es-ES'; u.rate = 1.02;
      u.onend = () => setTimeout(() => { if (this.call?.bot) this.hangup(true); }, 900);
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { setTimeout(() => { if (this.call?.bot) this.hangup(true); }, 6000); }
  }

  /** Signalling messages from the other player. */
  onSignal(m: Msg) {
    const c = this.call;
    if (m.sub === 'ring') {
      if (c) { net.sendTo(m.from!, { t: 'call', sub: 'busy', cid: m.cid }); return; }
      this.call = { id: m.cid, peer: m.from!, name: this.contactName(m.from!), video: !!m.video, outgoing: false, state: 'ringing', pc: null, local: null, t0: 0, muted: false, bot: false };
      $('ciName').textContent = this.call.name;
      $('ciKind').textContent = m.video ? '📹 Videollamada entrante' : '📞 Llamada entrante';
      show('callin'); this.ring(true, true);
      setTimeout(() => { if (this.call && this.call.id === m.cid && this.call.state === 'ringing') { this.addRecent(this.call, true); this.end(false); } }, 30000);
      return;
    }
    if (!c || m.cid !== c.id) return;
    if (m.sub === 'busy') { toast('Está en otra llamada'); this.end(false); }
    else if (m.sub === 'decline') { toast('Llamada rechazada'); this.addRecent(c, false); this.end(false); }
    else if (m.sub === 'end') { toast('Llamada finalizada'); this.addRecent(c, c.state === 'ringing' && !c.outgoing); this.end(false); }
    else if (m.sub === 'accept' && c.outgoing) this.connect(true);
    else if (m.sub === 'offer' && !c.outgoing) this.answerOffer(m.sdp);
    else if (m.sub === 'answer' && c.pc) c.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => { });
    else if (m.sub === 'ice' && c.pc && m.cand) c.pc.addIceCandidate(m.cand).catch(() => { });
  }

  private acceptIncoming() {
    const c = this.call; if (!c || c.outgoing) return;
    hide('callin'); this.ring(false);
    if (this.g.phone.isOpen) this.g.phone.close();
    c.state = 'connecting'; this.showCallUI();
    net.sendTo(c.peer, { t: 'call', sub: 'accept', cid: c.id });
  }

  private async media(c: Call): Promise<MediaStream> {
    const out = new MediaStream();
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      mic.getAudioTracks().forEach(t => out.addTrack(t));
    } catch { toast('🎤 Sin micrófono: el otro jugador no te oirá (revisa los permisos)'); }
    if (c.video) {
      try { const v = (this.g.renderer.domElement as any).captureStream?.(15) as MediaStream | undefined; v?.getVideoTracks().forEach(t => out.addTrack(t)); } catch { /* no video */ }
    }
    c.local = out;
    return out;
  }

  private makePC(c: Call): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.onicecandidate = e => { if (e.candidate) net.sendTo(c.peer, { t: 'call', sub: 'ice', cid: c.id, cand: e.candidate.toJSON() }); };
    pc.ontrack = e => {
      const s = e.streams[0] ?? new MediaStream([e.track]);
      if (e.track.kind === 'audio') { this.audioEl.srcObject = s; this.audioEl.play().catch(() => { }); }
      else if (e.streams[0] || !$<HTMLVideoElement>('callVid').srcObject) {
        const v = $<HTMLVideoElement>('callVid'); v.srcObject = s; v.play().catch(() => { });
        // show the picture only once frames actually arrive (the other player may not send video)
        v.onloadeddata = () => { if (this.call) v.classList.remove('hidden'); };
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected' && this.call === c) { c.state = 'active'; c.t0 = Date.now(); this.showCallUI(); }
      if (pc.connectionState === 'failed' && this.call === c) { toast('No se pudo conectar la llamada'); this.hangup(true); }
    };
    c.pc = pc;
    return pc;
  }

  private async connect(caller: boolean) {
    const c = this.call; if (!c || !caller) return;
    this.ring(false); c.state = 'connecting'; this.showCallUI();
    const pc = this.makePC(c);
    const s = await this.media(c);
    s.getTracks().forEach(t => pc.addTrack(t, s));
    if (!s.getAudioTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
    if (!s.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' });
    await pc.setLocalDescription(await pc.createOffer());
    net.sendTo(c.peer, { t: 'call', sub: 'offer', cid: c.id, sdp: pc.localDescription!.sdp });
  }

  private async answerOffer(sdp: string) {
    const c = this.call; if (!c) return;
    const pc = this.makePC(c);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    const s = await this.media(c);
    const tr = pc.getTransceivers();
    for (const t of s.getTracks()) {
      const x = tr.find(q => q.receiver.track.kind === t.kind && !q.sender.track);
      if (x) { await x.sender.replaceTrack(t); x.direction = 'sendrecv'; x.sender.setStreams?.(s); } else pc.addTrack(t, s);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    net.sendTo(c.peer, { t: 'call', sub: 'answer', cid: c.id, sdp: pc.localDescription!.sdp });
  }

  /** Ends the call; `notify` tells the other side. */
  hangup(notify: boolean) {
    const c = this.call; if (!c) return;
    if (notify && !c.bot) net.sendTo(c.peer, { t: 'call', sub: c.state === 'ringing' && !c.outgoing ? 'decline' : 'end', cid: c.id });
    this.addRecent(c, c.state === 'ringing' && !c.outgoing);
    this.end(false);
  }

  private end(_notify: boolean) {
    const c = this.call; if (!c) return;
    c.state = 'ended';
    c.local?.getTracks().forEach(t => t.stop());
    try { c.pc?.close(); } catch { /* ignore */ }
    try { if (c.bot) speechSynthesis.cancel(); } catch { /* ignore */ }
    this.audioEl.srcObject = null;
    const v = $<HTMLVideoElement>('callVid'); v.srcObject = null; v.classList.add('hidden');
    this.call = null; this.ring(false);
    hide('callin'); hide('callui');
    clearInterval(this.callTick);
  }

  /** Peer left the game: drop their call. */
  peerLeft(id: string) { if (this.call && this.call.peer === id) { toast('Llamada cortada'); this.end(false); } }

  private showCallUI() {
    const c = this.call; if (!c) return;
    show('callui');
    $('cuAv').textContent = c.bot ? '🤖' : (c.name[0] || '?').toUpperCase();
    $('cuName').textContent = c.name;
    if (!c.bot) $('callCap').textContent = c.video ? 'Videollamada: verás lo que ve la otra persona en su juego' : '';
    const st = () => {
      if (!this.call) return;
      const s = c.state === 'ringing' ? (c.outgoing ? 'Llamando…' : 'Sonando…') : c.state === 'connecting' ? 'Conectando…' : (() => { const t = Math.floor((Date.now() - c.t0) / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; })();
      $('cuState').textContent = s;
    };
    st(); clearInterval(this.callTick); this.callTick = window.setInterval(st, 500);
    $('cuMute').onclick = () => { c.muted = !c.muted; c.local?.getAudioTracks().forEach(t => t.enabled = !c.muted); $('cuMute').classList.toggle('on', c.muted); };
    $('cuEnd').onclick = () => this.hangup(true);
    $('cuMin').onclick = () => $('callui').classList.toggle('mini');
  }

  private ring(on: boolean, incoming = false) {
    clearInterval(this.ringTimer);
    if (!on) return;
    const beep = () => { if (incoming) { this.g.sfx.ringtone(); try { navigator.vibrate?.([300, 200, 300]); } catch { /* ignore */ } } else this.g.sfx.dialtone(); };
    beep(); this.ringTimer = window.setInterval(beep, incoming ? 1800 : 3000);
  }
}
