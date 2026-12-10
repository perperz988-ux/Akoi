import './style.css';
import { buildDOM, $, show, hide, toast } from './ui';
import { Game, DEFAULT_SETTINGS, Settings, WorldMeta, Mode } from './game';
import { hashString } from './noise';
import { deleteWorldPhotos } from './phone';
import { net, copyText, shareText, Msg } from './net';
import { currentSkinURL, skinPreview, skinLibrary, saveSkinLibrary, selectedSkinId, normalizeSkin, playerName } from './skin';

buildDOM($('app'));
const canvas = document.createElement('canvas');
canvas.id = 'c';
document.body.prepend(canvas);

const settings: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('orbia.settings') || '{}') };
// sensible phone default
if (!localStorage.getItem('orbia.settings') && /Android|iPhone|iPad/i.test(navigator.userAgent)) { settings.rd = 64; settings.q = 1; }
const game = new Game(canvas, settings);
(window as any).orbia = game; // handy for debugging from the console
$('rotate').classList.add('need');

// background: slowly rotating demo planet behind the title? keep it light: plain gradient (WebGL starts with the world)

function worlds(): WorldMeta[] { return JSON.parse(localStorage.getItem('orbia.index') || '[]'); }

function renderWorlds() {
  const list = worlds().sort((a, b) => b.played - a.played);
  $('wlist').innerHTML = list.length ? list.map(w => `
    <div class="world"><div class="nm"><b>${esc(w.name)}</b><small>${w.mode === 'creative' ? 'Creativo' : 'Supervivencia'} · semilla ${w.seed} · ${new Date(w.played).toLocaleDateString()}</small></div>
    <button data-play="${w.id}">Jugar</button><button class="del" data-exp="${w.id}" style="background:rgba(255,255,255,.12)">⤴</button><button class="del" data-del="${w.id}">🗑</button></div>`).join('') : '<div class="hint">Todavía no tienes mundos.</div>';
  $('wlist').querySelectorAll<HTMLElement>('[data-play]').forEach(b => b.addEventListener('click', () => {
    const w = worlds().find(x => x.id === b.dataset.play)!;
    const saved = JSON.parse(localStorage.getItem('orbia.w.' + w.id) || 'null');
    launch(w, saved);
  }));
  $('wlist').querySelectorAll<HTMLElement>('[data-exp]').forEach(b => b.addEventListener('click', () => {
    const w = worlds().find(x => x.id === b.dataset.exp)!;
    const code = 'ORBIA1:' + btoa(unescape(encodeURIComponent(JSON.stringify({ meta: w, data: JSON.parse(localStorage.getItem('orbia.w.' + w.id) || 'null') }))));
    ($('wExpText') as HTMLTextAreaElement).value = code;
    show('wExpBox'); hide('wImpBox');
  }));
  $('wlist').querySelectorAll<HTMLElement>('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (!armed(b, '¿Seguro?')) return;
    localStorage.setItem('orbia.index', JSON.stringify(worlds().filter(x => x.id !== b.dataset.del)));
    localStorage.removeItem('orbia.w.' + b.dataset.del);
    for (const k of ['orbia.pins.', 'orbia.wall.']) localStorage.removeItem(k + b.dataset.del);
    deleteWorldPhotos(b.dataset.del!);
    renderWorlds();
  }));
}

/** Two-tap confirmation (dialogs are not available everywhere): first tap arms the button. */
function armed(el: HTMLElement, label: string): boolean {
  if (el.dataset.armed) return true;
  el.dataset.armed = '1'; const old = el.textContent; el.textContent = label;
  setTimeout(() => { delete el.dataset.armed; el.textContent = old; }, 2500);
  return false;
}

function esc(s: string) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)); }

async function launch(w: WorldMeta, saved: any) {
  game.sfx.unlock();
  hide('worlds'); hide('newworld'); hide('title');
  show('loading');
  const bar = $('loadBar'), msg = $('loadMsg');
  try {
    await game.start(w, saved, (f, m) => { bar.style.width = (f * 100).toFixed(0) + '%'; msg.textContent = m; });
  } catch (e) {
    console.error(e); toast('Error al cargar el mundo'); hide('loading'); show('title'); return;
  }
  hide('loading'); show('hud');
  game.save();
  tryFullscreen();
}

const MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
/** Browsers only allow full screen right inside a tap, so this runs from input handlers. */
function tryFullscreen() {
  const d = document.documentElement as any, doc = document as any;
  if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
  if ((window as any).Capacitor?.isNativePlatform?.()) return; // the app is already immersive full screen
  const req = d.requestFullscreen ?? d.webkitRequestFullscreen;
  if (!req) return;
  try {
    const r = req.call(d, { navigationUI: 'hide' });
    const lock = () => (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
    if (r && r.then) r.then(lock).catch(() => {}); else lock();
  } catch { /* not allowed */ }
}
// on phones and tablets every tap brings full screen back (e.g. after the system bar was swiped open)
if (MOBILE) document.addEventListener('pointerup', tryFullscreen, { capture: true });

$('wImport').addEventListener('click', () => { show('wImpBox'); hide('wExpBox'); });
$('wExpCopy').addEventListener('click', async () => {
  const t = $('wExpText') as HTMLTextAreaElement;
  try { await navigator.clipboard.writeText(t.value); toast('Código copiado'); } catch { t.select(); toast('Selecciona y copia el texto'); }
});
$('wImpGo').addEventListener('click', () => {
  try {
    const raw = ($('wImpText') as HTMLTextAreaElement).value.trim();
    const obj = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/^ORBIA1:/, '')))));
    const meta: WorldMeta = { ...obj.meta, id: Date.now().toString(36), name: obj.meta.name + ' (importado)', played: Date.now() };
    localStorage.setItem('orbia.w.' + meta.id, JSON.stringify(obj.data));
    localStorage.setItem('orbia.index', JSON.stringify([...worlds(), meta]));
    hide('wImpBox'); renderWorlds(); toast('Mundo importado');
  } catch { toast('Código de mundo no válido'); }
});

// ---------------- title
$('tPlay').addEventListener('click', () => { tryFullscreen(); game.sfx.unlock(); renderWorlds(); show('worlds'); });
$('tSettings').addEventListener('click', () => openSettings());
const PN1 = ['Ter', 'Aur', 'Ked', 'Zan', 'Mir', 'Vel', 'Or', 'Nov', 'Sol', 'Lum', 'Kai', 'Ery', 'Tal', 'Xen', 'Ny', 'Gal'];
const PN2 = ['ania', 'elia', 'ora', 'ion', 'is', 'eth', 'ara', 'ume', 'oria', 'anthe', 'ix', 'oa', 'enor', 'ys'];
const planetIdea = () => PN1[Math.random() * PN1.length | 0] + PN2[Math.random() * PN2.length | 0] + (Math.random() < 0.25 ? ' ' + ['Prime', 'II', 'Nova', 'Azul', 'Verde'][Math.random() * 5 | 0] : '');
$('nwDice').addEventListener('click', () => { ($('nwName') as HTMLInputElement).value = planetIdea(); });
$('wNew').addEventListener('click', () => { hide('worlds'); ($('nwName') as HTMLInputElement).value = planetIdea(); show('newworld'); });
let nwMode: Mode = 'survival';
$('nwMode').querySelectorAll<HTMLElement>('button').forEach(b => b.addEventListener('click', () => {
  nwMode = b.dataset.m as Mode;
  $('nwMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
}));
let nwPeaceful = false;
$('nwDiff').querySelectorAll<HTMLElement>('button').forEach(b => b.addEventListener('click', () => {
  nwPeaceful = b.dataset.d === 'peaceful';
  $('nwDiff').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
}));
$('nwGo').addEventListener('click', () => {
  const name = ($('nwName') as HTMLInputElement).value.trim() || planetIdea();
  const sTxt = ($('nwSeed') as HTMLInputElement).value.trim();
  const seed = sTxt ? (/^\d+$/.test(sTxt) ? +sTxt % 2147483647 : hashString(sTxt) % 2147483647) : Math.floor(Math.random() * 999999);
  const w: WorldMeta = { id: Date.now().toString(36), name, seed, mode: nwMode, created: Date.now(), played: Date.now(), peaceful: nwPeaceful };
  launch(w, null);
});

// ---------------- character: name + skins
async function openCharacter() {
  const name = $('chName') as HTMLInputElement;
  name.value = playerName();
  name.oninput = () => { const v = name.value.trim().slice(0, 16); localStorage.setItem('orbia.name', v || 'Jugador'); game.setName(v || 'Jugador'); };
  const refresh = async () => {
    const lib = skinLibrary(), sel = selectedSkinId();
    ($('chFront') as HTMLImageElement).src = await skinPreview(currentSkinURL(), 4);
    ($('chBack') as HTMLImageElement).src = await skinPreview(currentSkinURL(), 4, true);
    const thumbs = await Promise.all(lib.map(s => skinPreview(s.url, 2)));
    $('chSkins').innerHTML = lib.map((s, i) => `<div class="skin ${s.id === sel ? 'on' : ''}" data-id="${s.id}"><img src="${thumbs[i]}"/><span>${esc(s.name)}</span>${s.id !== 'default' ? `<button class="x" data-del="${s.id}">✕</button>` : ''}</div>`).join('');
    $('chSkins').querySelectorAll<HTMLElement>('.skin').forEach(el => el.addEventListener('click', e => {
      const del = (e.target as HTMLElement).dataset.del;
      if (del) {
        e.stopPropagation();
        if (!armed(e.target as HTMLElement, '?')) return;
        saveSkinLibrary(skinLibrary().filter(s => s.id !== del));
        if (selectedSkinId() === del) localStorage.setItem('orbia.skinId', 'default');
      } else localStorage.setItem('orbia.skinId', el.dataset.id!);
      game.setSkin(currentSkinURL()); game.sfx.ui(); refresh();
    }));
  };
  $('chUpload').onclick = () => ($('chFile') as HTMLInputElement).click();
  ($('chFile') as HTMLInputElement).onchange = async e => {
    const files = Array.from((e.target as HTMLInputElement).files ?? []);
    for (const f of files) {
      const raw = await new Promise<string>(r => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(f); });
      const url = await normalizeSkin(raw);
      if (!url) { toast(`"${f.name}" no es una skin de 64×64`); continue; }
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const lib = skinLibrary();
      lib.push({ id, name: f.name.replace(/\.png$/i, '').slice(0, 14), url });
      try { saveSkinLibrary(lib); } catch { toast('No hay espacio para más skins'); continue; }
      localStorage.setItem('orbia.skinId', id);
      game.setSkin(url);
      toast('Skin añadida');
    }
    (e.target as HTMLInputElement).value = '';
    refresh();
  };
  await refresh();
  show('character');
}
$('tChar').addEventListener('click', () => openCharacter());
$('pChar').addEventListener('click', () => openCharacter());

// ---------------- settings
function openSettings() {
  const s = game.settings;
  const bind = (id: string, key: keyof Settings, fmt: (v: number) => string) => {
    const el = $(id) as HTMLInputElement; el.value = String(s[key]); $(id + 'v').textContent = fmt(+el.value);
    el.oninput = () => { (s as any)[key] = +el.value; $(id + 'v').textContent = fmt(+el.value); game.applySettings(); persist(); };
  };
  bind('sRD', 'rd', v => v + ' m');
  bind('sQ', 'q', v => ['Baja (rápida)', 'Media', 'Alta'][v]);
  bind('sS', 'sens', v => v.toFixed(1));
  bind('sF', 'fov', v => v + '°');
  bind('sV', 'vol', v => Math.round(v * 100) + '%');
  const tg = (id: string, key: 'grass' | 'fps') => { const b = $(id); b.classList.toggle('on', s[key]); b.onclick = () => { s[key] = !s[key]; b.classList.toggle('on', s[key]); game.applySettings(); persist(); }; };
  tg('sG', 'grass'); tg('sFps', 'fps');
  const sh = $('sSh'); sh.classList.toggle('on', s.sh); sh.onclick = () => { s.sh = !s.sh; sh.classList.toggle('on', s.sh); game.applySettings(); persist(); };
  show('settings');
}
function persist() { localStorage.setItem('orbia.settings', JSON.stringify(game.settings)); }

// ---------------- in-game menus
const pause = () => {
  if (!game.running) return;
  game.paused = true; game.input.release(); document.exitPointerLock?.();
  $('pMode').querySelectorAll<HTMLElement>('button').forEach(b => b.classList.toggle('on', b.dataset.m === game.meta.mode));
  $('pDiff').querySelectorAll<HTMLElement>('button').forEach(b => b.classList.toggle('on', (b.dataset.d === 'peaceful') === !!game.meta.peaceful));
  show('pause');
};
$('bPause').addEventListener('click', pause);
$('bInv').addEventListener('click', () => game.openInventory());
$('bMod').addEventListener('click', () => game.openMod());
$('pResume').addEventListener('click', () => { hide('pause'); game.closeOverlay(); });
$('pSettings').addEventListener('click', () => openSettings());
$('pSave').addEventListener('click', () => { if (game.meta.remote) toast('En una partida local el mundo lo guarda el anfitrión'); else if (game.save()) toast('💾 Mundo guardado'); });

// ---------------- local multiplayer: host
function renderLan() {
  const ps = net.peers();
  $('lanPlayers').innerHTML = net.role === 'guest'
    ? `<div class="hint">Estás en la partida de <b>${esc(net.names.get('h') ?? 'tu amigo')}</b>. Solo el anfitrión puede invitar.</div>`
    : `<div class="lanrow"><b>👑 ${esc(game.myName())}</b><small>tú (anfitrión)</small></div>` + ps.map(id => `<div class="lanrow"><b>${esc(net.names.get(id) ?? id)}</b><small>conectado</small><button data-kick="${id}">Expulsar</button></div>`).join('');
  $('lanPlayers').querySelectorAll<HTMLElement>('[data-kick]').forEach(b => b.onclick = () => { net.kick(b.dataset.kick!); setTimeout(renderLan, 500); });
  $('lanInvite').style.display = net.role === 'guest' ? 'none' : '';
}
$('pLan').addEventListener('click', () => { hide('pause'); hide('lanBox'); $('lanStatus').textContent = ''; renderLan(); show('lan'); });
$('lanInvite').addEventListener('click', async () => {
  if (net.role === 'off') game.openToLan();
  $('lanStatus').textContent = 'Creando invitación…';
  try {
    const code = await net.invite();
    ($('lanCode') as HTMLTextAreaElement).value = code; ($('lanAns') as HTMLTextAreaElement).value = '';
    show('lanBox'); $('lanStatus').textContent = 'Envía el código a tu amigo y espera su respuesta.';
  } catch (e) { $('lanStatus').textContent = '⚠ No se pudo crear la invitación: ' + (e as Error).message; }
});
$('lanCopy').addEventListener('click', async () => toast(await copyText(($('lanCode') as HTMLTextAreaElement).value, $('lanCode') as HTMLTextAreaElement) ? '📋 Código copiado' : 'Selecciona el texto y cópialo'));
$('lanShare').addEventListener('click', async () => { if (!await shareText(($('lanCode') as HTMLTextAreaElement).value)) toast(await copyText(($('lanCode') as HTMLTextAreaElement).value) ? '📋 Copiado: pégalo en tu app de mensajes' : 'Copia el texto a mano'); });
$('lanOk').addEventListener('click', async () => {
  try {
    await net.accept(($('lanAns') as HTMLTextAreaElement).value);
    $('lanStatus').textContent = 'Conectando…'; hide('lanBox');
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (net.peers().length && net.peers().some(id => game.remotes.has(id))) { clearInterval(iv); $('lanStatus').textContent = '✅ ¡Conectado!'; renderLan(); }
      else if (Date.now() - t0 > 20000) { clearInterval(iv); $('lanStatus').textContent = '⚠ No se pudo conectar. ¿Estáis en la misma Wi-Fi? Prueba otra invitación.'; }
    }, 400);
  } catch (e) { $('lanStatus').textContent = '⚠ ' + (e as Error).message; }
});
for (const id of ['lanCode', 'lanAns', 'joinCode', 'joinAns']) $(id).addEventListener('keydown', e => e.stopPropagation());

// ---------------- local multiplayer: guest
$('tJoin').addEventListener('click', () => { game.sfx.unlock(); hide('joinBox'); $('joinStatus').textContent = ''; ($('joinCode') as HTMLTextAreaElement).value = ''; show('join'); });
$('joinGo').addEventListener('click', async () => {
  $('joinStatus').textContent = 'Leyendo invitación…';
  try {
    const ans = await net.join(($('joinCode') as HTMLTextAreaElement).value);
    ($('joinAns') as HTMLTextAreaElement).value = ans; show('joinBox');
    $('joinStatus').textContent = '⏳ Envía la respuesta a tu amigo. Cuando la pegue, entrarás automáticamente en su planeta.';
  } catch (e) { $('joinStatus').textContent = '⚠ ' + (e as Error).message; }
});
$('joinCopy').addEventListener('click', async () => toast(await copyText(($('joinAns') as HTMLTextAreaElement).value, $('joinAns') as HTMLTextAreaElement) ? '📋 Respuesta copiada' : 'Selecciona el texto y cópialo'));
$('joinShare').addEventListener('click', async () => { if (!await shareText(($('joinAns') as HTMLTextAreaElement).value)) toast(await copyText(($('joinAns') as HTMLTextAreaElement).value) ? '📋 Copiado: pégalo en tu app de mensajes' : 'Copia el texto a mano'); });
game.onWorldOffer = (m: Msg) => {
  hide('join');
  const w: WorldMeta = { id: 'net-' + Date.now().toString(36), name: String(m.meta?.name ?? 'Planeta'), seed: +m.meta?.seed || 1, mode: m.meta?.mode === 'creative' ? 'creative' : 'survival', created: Date.now(), played: Date.now(), remote: true };
  const pos = Array.isArray(m.spawn) ? [m.spawn[0] + 3, m.spawn[1], m.spawn[2] + 3] : m.home;
  const saved = { ops: m.ops, spawn: m.home, pos, time: m.time, countries: m.countries, inv: w.mode === 'creative' ? [150, 151, 153, 152, 1, 2, 3, 135, 140].map(id => ({ id, n: id === 140 ? 1 : 99 })) : [null, null, null, null, null, null, null, null, { id: 140, n: 1 }], torches: m.torches, blocks: m.blocks, mobs: [] };
  launch(w, saved);
};
game.onKicked = (why: string) => {
  for (const id of ['pause', 'inv', 'mod', 'lan', 'phone', 'death']) hide(id);
  hide('hud'); game.stop(); show('title'); toast('👥 ' + why);
};
$('pHelp').addEventListener('click', () => show('help'));
$('pMode').querySelectorAll<HTMLElement>('button').forEach(b => b.addEventListener('click', () => {
  game.meta.mode = b.dataset.m as Mode;
  $('pMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  game.applyMode(); game.renderHotbar();
  toast(game.meta.mode === 'creative' ? 'Modo Creativo: el MOD menu está disponible' : 'Modo Supervivencia');
}));
$('pDiff').querySelectorAll<HTMLElement>('button').forEach(b => b.addEventListener('click', () => {
  game.meta.peaceful = b.dataset.d === 'peaceful';
  game.mobs.peaceful = game.meta.peaceful;
  $('pDiff').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  game.save();
  toast(game.meta.peaceful ? '🕊 Modo pasivo: nada te ataca' : 'Modo normal: cuidado de noche');
}));
$('pQuit').addEventListener('click', () => { hide('pause'); hide('hud'); game.stop(); show('title'); });
$('dRespawn').addEventListener('click', () => game.respawn());
$('dQuit').addEventListener('click', () => { hide('death'); hide('hud'); game.stop(); show('title'); });

// panels that resume the game when closed
for (const id of ['inv', 'mod', 'pause', 'lan']) {
  const el = $(id);
  new MutationObserver(() => {
    if (el.classList.contains('hidden') && game.running && ['inv', 'mod', 'pause', 'death', 'lan', 'phone'].every(x => $(x).classList.contains('hidden'))) game.closeOverlay();
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
}

window.addEventListener('keydown', e => {
  if (!game.running) return;
  if (e.code === 'KeyP' && !(e.target instanceof HTMLInputElement)) { if (game.phone.isOpen) game.phone.close(); else if (!game.paused || game.phone.camOn) game.phone.open(); return; }
  if (e.code === 'Escape' && game.phone.camOn) { game.phone.cameraOff(true); return; }
  if (e.code === 'Escape' && game.phone.isOpen) { game.phone.close(); return; }
  if (e.code === 'Escape') { if (!$('inv').classList.contains('hidden')) hide('inv'); else if (!$('mod').classList.contains('hidden')) hide('mod'); else if ($('pause').classList.contains('hidden')) pause(); else hide('pause'); }
  if (e.code === 'KeyE') { if ($('inv').classList.contains('hidden')) { document.exitPointerLock?.(); game.openInventory(); } else hide('inv'); }
  if (e.code === 'KeyM' && game.meta.mode === 'creative') { if ($('mod').classList.contains('hidden')) { document.exitPointerLock?.(); game.openMod(); } else hide('mod'); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && game.running) { game.save(); pause(); } });
window.addEventListener('pagehide', () => { if (game.running) game.save(); });
