// Local multiplayer over WebRTC data channels, with no server: the host creates an invitation code,
// the guest answers with a reply code, and from then on everything (world, players, chat, calls)
// travels peer-to-peer. Star topology: guests talk to the host, which relays to the other guests.

export interface Msg { t: string; from?: string; to?: string; [k: string]: any }

interface Link { id: string; pc: RTCPeerConnection; dc: RTCDataChannel | null; open: boolean; name: string; parts: Map<string, string[]>; }

const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const PART = 15000;

async function pack(o: unknown): Promise<string> {
  const json = JSON.stringify(o);
  try {
    if (typeof CompressionStream !== 'undefined') {
      const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const buf = new Uint8Array(await new Response(cs).arrayBuffer());
      let s = ''; for (const b of buf) s += String.fromCharCode(b);
      return 'ORZ1' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
  } catch { /* fall through */ }
  return 'ORJ1' + btoa(unescape(encodeURIComponent(json)));
}
async function unpack(code: string): Promise<any> {
  code = code.trim().replace(/\s+/g, '');
  const kind = code.slice(0, 4), body = code.slice(4);
  if (kind === 'ORJ1') return JSON.parse(decodeURIComponent(escape(atob(body))));
  if (kind !== 'ORZ1') throw new Error('Código no válido');
  const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const ds = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(ds).text());
}

/** Waits for ICE gathering so the whole SDP (with candidates) fits in one code. */
function gathered(pc: RTCPeerConnection, ms = 3500): Promise<void> {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

export class Net {
  role: 'off' | 'host' | 'guest' = 'off';
  myId = 'h';
  links = new Map<string, Link>();
  names = new Map<string, string>();     // peer id → player name (all players, not just direct links)
  onMsg: (m: Msg) => void = () => { };
  onPeers: () => void = () => { };
  onClosed: (why: string) => void = () => { };
  private nextGuest = 1;
  private pendingGuest: Link | null = null;

  get active() { return this.role !== 'off'; }
  /** Every other player id currently in the game. */
  peers(): string[] { return [...this.names.keys()].filter(id => id !== this.myId); }

  private makeLink(id: string): Link {
    const pc = new RTCPeerConnection(ICE);
    const l: Link = { id, pc, dc: null, open: false, name: '', parts: new Map() };
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(l, pc.connectionState === 'failed' ? 'Se perdió la conexión' : 'Desconectado');
    });
    return l;
  }

  private wire(l: Link, dc: RTCDataChannel) {
    l.dc = dc;
    dc.onopen = () => { l.open = true; this.onMsg({ t: 'link-open', from: l.id }); };
    dc.onclose = () => this.drop(l, 'Desconectado');
    dc.onmessage = e => {
      let m: Msg; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'part') { // reassemble large messages
        let a = l.parts.get(m.k); if (!a) l.parts.set(m.k, (a = []));
        a[m.i] = m.d;
        if (a.filter(x => x !== undefined).length === m.n) { l.parts.delete(m.k); try { m = JSON.parse(a.join('')); } catch { return; } } else return;
      }
      if (this.role === 'host') {
        m.from = l.id; // guests cannot spoof their id
        if (m.to && m.to !== this.myId) { this.sendTo(m.to, m); return; }       // private → relay only
        if (!m.to) for (const o of this.links.values()) if (o !== l) this.raw(o, m); // broadcast → relay
      }
      this.onMsg(m);
    };
  }

  private drop(l: Link, why: string) {
    if (!this.links.has(l.id)) return;
    this.links.delete(l.id);
    try { l.pc.close(); } catch { /* ignore */ }
    if (this.role === 'host') {
      const name = this.names.get(l.id) ?? 'Un jugador';
      this.names.delete(l.id);
      this.send({ t: 'left', id: l.id });
      this.onMsg({ t: 'left', id: l.id, name });
      this.onPeers();
    } else if (this.role === 'guest') {
      this.close();
      this.onClosed(why === 'Desconectado' ? 'El anfitrión cerró la partida' : why);
    }
  }

  private raw(l: Link, m: Msg) {
    if (!l.dc || l.dc.readyState !== 'open') return;
    const s = JSON.stringify(m);
    if (s.length <= PART) { l.dc.send(s); return; }
    const k = Math.random().toString(36).slice(2), n = Math.ceil(s.length / PART);
    for (let i = 0; i < n; i++) l.dc.send(JSON.stringify({ t: 'part', k, i, n, d: s.slice(i * PART, (i + 1) * PART) }));
  }

  /** Broadcast (guests send to the host, which relays). */
  send(m: Msg) { m.from = this.myId; for (const l of this.links.values()) this.raw(l, m); }
  /** Private message to one player (relayed by the host when needed). */
  sendTo(id: string, m: Msg) {
    m.to = id; if (!m.from) m.from = this.myId;
    const direct = this.links.get(id);
    if (direct) this.raw(direct, m);
    else if (this.role === 'guest') { const h = this.links.get('h'); if (h) this.raw(h, m); }
  }

  // ------------------------------------------------------------------ host side
  startHost(myName: string) {
    if (this.role === 'host') return;
    this.role = 'host'; this.myId = 'h';
    this.names.clear(); this.names.set('h', myName);
  }
  /** Creates an invitation code for one new guest. */
  async invite(): Promise<string> {
    if (this.pendingGuest) { try { this.pendingGuest.pc.close(); } catch { /* ignore */ } }
    const id = 'g' + this.nextGuest++;
    const l = this.makeLink(id);
    this.wire(l, l.pc.createDataChannel('orbia', { ordered: true }));
    await l.pc.setLocalDescription(await l.pc.createOffer());
    await gathered(l.pc);
    this.pendingGuest = l;
    return pack({ v: 1, id, sdp: l.pc.localDescription!.sdp });
  }
  /** Accepts the guest's reply code. */
  async accept(code: string) {
    const l = this.pendingGuest; if (!l) throw new Error('Primero crea una invitación');
    const o = await unpack(code);
    if (!o || o.id !== l.id || !o.sdp) throw new Error('Esa respuesta no es de esta invitación');
    await l.pc.setRemoteDescription({ type: 'answer', sdp: o.sdp });
    this.links.set(l.id, l); this.pendingGuest = null;
  }
  kick(id: string) { const l = this.links.get(id); if (l) { this.raw(l, { t: 'bye', why: 'El anfitrión te expulsó' }); setTimeout(() => this.drop(l, 'Expulsado'), 300); } }

  // ------------------------------------------------------------------ guest side
  /** Reads an invitation and returns the reply code for the host. */
  async join(code: string): Promise<string> {
    const o = await unpack(code);
    if (!o || !o.sdp || !o.id) throw new Error('Código de invitación no válido');
    this.close();
    this.role = 'guest'; this.myId = o.id;
    const l = this.makeLink('h');
    l.pc.ondatachannel = e => this.wire(l, e.channel);
    await l.pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
    await l.pc.setLocalDescription(await l.pc.createAnswer());
    await gathered(l.pc);
    this.links.set('h', l);
    return pack({ v: 1, id: o.id, sdp: l.pc.localDescription!.sdp });
  }

  close() {
    if (this.role === 'host') for (const l of this.links.values()) this.raw(l, { t: 'bye', why: 'El anfitrión cerró la partida' });
    for (const l of this.links.values()) { try { l.pc.close(); } catch { /* ignore */ } }
    if (this.pendingGuest) { try { this.pendingGuest.pc.close(); } catch { /* ignore */ } this.pendingGuest = null; }
    this.links.clear(); this.names.clear();
    this.role = 'off'; this.myId = 'h';
    this.onPeers();
  }
}

export const net = new Net();

/** Copies text to the clipboard (works in the APK's secure WebView and in browsers). */
export async function copyText(text: string, area?: HTMLTextAreaElement): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  if (area) { area.focus(); area.select(); try { return document.execCommand('copy'); } catch { /* ignore */ } }
  return false;
}
/** Opens the system share sheet when available (e.g. to send a code by a messaging app). */
export async function shareText(text: string): Promise<boolean> {
  try { if (navigator.share) { await navigator.share({ text }); return true; } } catch { /* cancelled */ }
  return false;
}
