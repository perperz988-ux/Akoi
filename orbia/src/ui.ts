// DOM: HUD, title/world screens, pause, settings, inventory/crafting, creative palette, mod menu, death.
import { itemIcon } from './textures';
import { item } from './items';
import type { Slot } from './inventory';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function buildDOM(root: HTMLElement) {
  root.innerHTML = `
<div id="hud" class="hidden">
  <div id="cross"></div>
  <svg id="digring" viewBox="0 0 46 46"><circle cx="23" cy="23" r="19" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="4"/><circle id="digarc" cx="23" cy="23" r="19" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="119.4" stroke-dashoffset="119.4" transform="rotate(-90 23 23)" stroke-linecap="round"/></svg>
  <div id="target"></div>
  <div id="info"></div>
  <div id="space" class="hidden"></div>
  <div id="topbtns">
    <button class="tbtn" id="bCam" title="Cámara">👁</button>
    <button class="tbtn" id="bFly" title="Volar">🕊️</button>
    <button class="tbtn mod" id="bMod">MOD</button>
    <button class="tbtn" id="bInv">🎒</button>
    <button class="tbtn" id="bPause">⏸</button>
  </div>
  <div id="bars"><div class="bar" id="hearts"></div><div class="bar" id="bubbles"></div><div class="bar" id="foods"></div></div>
  <div id="hotbar"></div>
  <div id="joyhint"></div>
  <div id="joy"><div id="knob"></div></div>
  <div id="rbtns">
    <div class="rb" id="bJump">⤒</div>
    <div class="rb" id="bDown">⤓</div>
    <div class="rb" id="bDig">⛏</div>
    <div class="rb" id="bUse">✋</div>
    <div class="rb hidden" id="bRot">↻<small>Auto</small></div>
  </div>
  <div id="nav" class="hidden"><span id="navArrow">⬆</span><div><b id="navName"></b><small id="navDist"></small></div><button id="navX">✕</button></div>
  <div id="camui" class="hidden">
    <div class="cam-frame"><i></i><i></i><i></i><i></i></div>
    <div id="camFlash"></div>
    <div class="cam-bar">
      <button id="camExit" class="cam-s">✕</button>
      <button id="camThumb" class="cam-s cam-thumb">🖼</button>
      <button id="camShot" class="cam-shot" aria-label="Hacer foto"></button>
      <button id="camFlip" class="cam-s" title="Selfie">🔄</button>
      <div class="cam-zoom"><input type="range" id="camZoom" min="1" max="4" step="0.1" value="1"/><small id="camZv">1.0×</small></div>
    </div>
  </div>
  <div id="toast"></div>
  <div id="vignette"></div>
  <div id="waterfx"></div>
</div>

<div id="title" class="screen">
  <div>
    <h1 class="logo">ORBIA</h1>
    <div class="sub">UN PLANETA ENTERO EN TU MANO</div>
    <div class="panel">
      <button class="btn primary" id="tPlay">▶ Jugar</button>
      <button class="btn" id="tJoin">👥 Unirse a partida local</button>
      <button class="btn" id="tChar">👤 Personaje y skins</button>
      <button class="btn" id="tSettings">⚙ Ajustes</button>
      <div class="hint" style="text-align:center">Mundo esférico real · Supervivencia y Creativo</div>
    </div>
  </div>
</div>

<div id="worlds" class="screen hidden"><div class="panel">
  <h2>Mundos <button class="close" data-close="worlds">✕</button></h2>
  <div id="wlist"></div>
  <button class="btn primary" id="wNew">＋ Crear mundo nuevo</button>
  <button class="btn" id="wImport">⬇ Importar mundo</button>
  <div id="wImpBox" class="hidden"><textarea id="wImpText" placeholder="Pega aquí el código del mundo" style="width:100%;height:90px;border-radius:10px;background:rgba(0,0,0,.35);color:#fff;border:1px solid rgba(255,255,255,.2);padding:10px;font-size:13px;user-select:text;-webkit-user-select:text"></textarea><button class="btn primary" id="wImpGo">Importar</button></div>
  <div id="wExpBox" class="hidden"><div class="hint">Código del mundo (cópialo y guárdalo; pégalo en Importar en otro dispositivo):</div><textarea id="wExpText" readonly style="width:100%;height:90px;border-radius:10px;background:rgba(0,0,0,.35);color:#fff;border:1px solid rgba(255,255,255,.2);padding:10px;font-size:12px;user-select:text;-webkit-user-select:text"></textarea><button class="btn" id="wExpCopy">📋 Copiar</button></div>
</div></div>

<div id="newworld" class="screen hidden"><div class="panel">
  <h2>Nuevo mundo <button class="close" data-close="newworld">✕</button></h2>
  <label class="f">Nombre de tu planeta</label><div style="display:flex;gap:8px"><input type="text" id="nwName" value="" maxlength="28" style="flex:1" /><button class="close" id="nwDice" title="Nombre al azar" style="width:46px;height:auto">🎲</button></div>
  <label class="f">Semilla (opcional)</label><input type="text" id="nwSeed" placeholder="aleatoria" maxlength="24" />
  <label class="f">Modo de juego</label>
  <div class="seg" id="nwMode">
    <button data-m="survival" class="on">Supervivencia<small>Vida, hambre, recolecta y fabrica</small></button>
    <button data-m="creative">Creativo<small>Todo ilimitado + MOD menu</small></button>
  </div>
  <label class="f">Animales y monstruos</label>
  <div class="seg" id="nwDiff">
    <button data-d="normal" class="on">Normal<small>Monstruos de noche y animales peligrosos</small></button>
    <button data-d="peaceful">Pasivo<small>Nada te ataca</small></button>
  </div>
  <button class="btn primary" id="nwGo" style="margin-top:16px">Crear planeta</button>
</div></div>

<div id="settings" class="screen hidden"><div class="panel">
  <h2>Ajustes <button class="close" data-close="settings">✕</button></h2>
  <div class="set"><span>Distancia de visión<small id="sRDv"></small></span><input type="range" id="sRD" min="48" max="160" step="16" /></div>
  <div class="set"><span>Calidad gráfica<small id="sQv"></small></span><input type="range" id="sQ" min="0" max="2" step="1" /></div>
  <div class="set"><span>Sensibilidad<small id="sSv"></small></span><input type="range" id="sS" min="0.3" max="2.5" step="0.1" /></div>
  <div class="set"><span>Campo de visión<small id="sFv"></small></span><input type="range" id="sF" min="60" max="100" step="5" /></div>
  <div class="set"><span>Volumen<small id="sVv"></small></span><input type="range" id="sV" min="0" max="1" step="0.1" /></div>
  <div class="set"><span>Hierba y flores<small>Desactívala en teléfonos lentos</small></span><button class="tog" id="sG"></button></div>
  <div class="set"><span>Sombras en tiempo real<small>Desactívalas si el teléfono se calienta</small></span><button class="tog" id="sSh"></button></div>
  <div class="set"><span>Mostrar FPS</span><button class="tog" id="sFps"></button></div>
</div></div>

<div id="character" class="screen hidden"><div class="panel">
  <h2>Personaje <button class="close" data-close="character">✕</button></h2>
  <div class="cols">
    <div style="flex:0 0 auto;text-align:center">
      <div style="display:flex;gap:10px;justify-content:center"><img id="chFront" class="skinimg" /><img id="chBack" class="skinimg" /></div>
      <div class="hint">Frente · Espalda</div>
    </div>
    <div>
      <label class="f">Tu nombre</label>
      <input type="text" id="chName" maxlength="16" placeholder="Jugador" />
      <label class="f">Tus skins <small style="opacity:.6">(toca una para usarla)</small></label>
      <div class="skins" id="chSkins"></div>
      <button class="btn primary" id="chUpload">⬆ Subir mi skin (PNG 64×64)</button>
      <input type="file" id="chFile" accept="image/png" multiple class="hidden" />
      <div class="hint">Usa cualquier skin con el formato estándar de 64×64 (o 64×32) píxeles. Se guardan en este dispositivo.</div>
    </div>
  </div>
</div></div>

<div id="pause" class="screen hidden"><div class="panel" style="width:min(88vw,420px)">
  <h2>Pausa <button class="close" data-close="pause">✕</button></h2>
  <button class="btn primary" id="pResume">Continuar</button>
  <label class="f">Modo de juego</label>
  <div class="seg" id="pMode"><button data-m="survival">Supervivencia</button><button data-m="creative">Creativo</button></div>
  <label class="f">Animales y monstruos</label>
  <div class="seg" id="pDiff"><button data-d="normal">Normal</button><button data-d="peaceful">Pasivo</button></div>
  <button class="btn" id="pSave">💾 Guardar mundo</button>
  <button class="btn" id="pLan">👥 Partida local (Wi-Fi)</button>
  <button class="btn" id="pChar">👤 Personaje y skins</button>
  <button class="btn" id="pSettings">⚙ Ajustes</button>
  <button class="btn" id="pHelp">❔ Controles</button>
  <button class="btn danger" id="pQuit">Guardar y salir</button>
</div></div>

<div id="help" class="screen hidden"><div class="panel">
  <h2>Controles <button class="close" data-close="help">✕</button></h2>
  <p class="hint" style="font-size:14px;opacity:.9;line-height:1.6">
  <b>Teléfono:</b> joystick a la izquierda (empújalo al borde para correr) · desliza a la derecha para mirar ·
  <b>toca</b> para colocar/usar/atacar · <b>mantén</b> para excavar · ⤒ saltar/nadar/subir · ⤓ bajar ·
  doble toque en ⤒ para volar (creativo).<br/>
  <b>PC:</b> WASD, ratón, clic izq. excavar, clic der. colocar, Espacio, C bajar, F volar, V cámara, E inventario, P teléfono, M mod menu, 1-9 barra.<br/><b>📱 Teléfono:</b> llévalo en la barra y pulsa ✋ (o pestaña Teléfono del inventario): Mapas, Cámara, Fotos, Reloj, Chats, Teléfono y Países.<br/><b>👥 Partida local:</b> Pausa → Partida local → Invitar; tu amigo (misma Wi-Fi) entra en “Unirse a partida local” desde el menú principal.<br/><b>👁</b> cambia entre primera persona, tercera persona y vista frontal para ver tu skin.<br/>
  <b>El planeta es redondo:</b> la gravedad apunta al centro. Camina en línea recta y darás la vuelta al mundo.
  Excava esferas de terreno y construye esculpiendo materiales.</p>
</div></div>

<div id="inv" class="screen hidden"><div class="panel">
  <h2><span id="invTitle">Inventario</span> <button class="close" data-close="inv">✕</button></h2>
  <div class="tabs" id="invTabs"></div>
  <div id="invBody"></div>
</div></div>

<div id="mod" class="screen hidden"><div class="panel">
  <h2><span>⚡ MOD MENU</span> <button class="close" data-close="mod">✕</button></h2>
  <div id="modBody"></div>
</div></div>

<div id="phone" class="screen hidden"><div class="phone">
  <div class="ph-status"><span id="phTime">12:00</span><span class="ph-cam"></span><span>📶 🔋</span></div>
  <div class="ph-body" id="phBody"></div>
  <button class="ph-homebar" id="phHome" aria-label="Inicio"></button>
</div><button class="close ph-x" id="phClose">✕</button></div>

<div id="death" class="screen hidden" style="background:rgba(80,0,0,.55)"><div class="panel" style="width:min(88vw,380px);text-align:center">
  <h2 style="justify-content:center">Has muerto</h2>
  <div class="hint" id="deathWhy"></div>
  <button class="btn primary" id="dRespawn">Reaparecer</button>
  <button class="btn" id="dQuit">Salir al menú</button>
</div></div>

<div id="lan" class="screen hidden"><div class="panel">
  <h2>👥 Partida local <button class="close" data-close="lan">✕</button></h2>
  <div class="hint" style="font-size:13px;line-height:1.6">Juega con amigos que estén en la <b>misma Wi-Fi</b>, sin servidores. Para cada amigo:<br/>
  <b>1.</b> Pulsa <b>Invitar</b> y envíale el código (cópialo o compártelo).<br/><b>2.</b> Tu amigo abre Orbia → <b>Unirse a partida local</b>, pega el código y te devuelve su código de respuesta.<br/><b>3.</b> Pega aquí la respuesta y pulsa Conectar.</div>
  <div id="lanPlayers" class="lanp"></div>
  <button class="btn primary" id="lanInvite">＋ Invitar a un amigo</button>
  <div id="lanBox" class="hidden">
    <label class="f">1 · Código de invitación</label><textarea id="lanCode" class="code" readonly></textarea>
    <div class="row2"><button class="btn" id="lanCopy">📋 Copiar</button><button class="btn" id="lanShare">📤 Compartir</button></div>
    <label class="f">3 · Respuesta de tu amigo</label><textarea id="lanAns" class="code" placeholder="Pega aquí el código de respuesta"></textarea>
    <button class="btn primary" id="lanOk">Conectar</button>
  </div>
  <div class="hint" id="lanStatus"></div>
</div></div>

<div id="join" class="screen hidden"><div class="panel">
  <h2>👥 Unirse a partida local <button class="close" data-close="join">✕</button></h2>
  <div class="hint" style="font-size:13px;line-height:1.6">Tu amigo debe estar en la misma Wi-Fi y abrir <b>Pausa → Partida local → Invitar</b>.</div>
  <label class="f">1 · Pega el código de invitación</label><textarea id="joinCode" class="code" placeholder="ORZ1…"></textarea>
  <button class="btn primary" id="joinGo">Crear respuesta</button>
  <div id="joinBox" class="hidden">
    <label class="f">2 · Envía esta respuesta a tu amigo</label><textarea id="joinAns" class="code" readonly></textarea>
    <div class="row2"><button class="btn" id="joinCopy">📋 Copiar</button><button class="btn" id="joinShare">📤 Compartir</button></div>
  </div>
  <div class="hint" id="joinStatus"></div>
</div></div>

<div id="callin" class="hidden"><div class="ci-card"><div class="ci-av">📞</div><div><b id="ciName"></b><small id="ciKind"></small></div>
  <button id="ciDecline" class="ci-b no">✕</button><button id="ciAccept" class="ci-b yes">✆</button></div></div>

<div id="callui" class="hidden">
  <video id="callVid" class="hidden" autoplay playsinline muted></video>
  <div class="cu-top"><div class="cu-av" id="cuAv"></div><b id="cuName"></b><small id="cuState"></small><div id="callCap" class="cu-cap"></div></div>
  <div class="cu-btns"><button id="cuMute" title="Silenciar">🎤</button><button id="cuMin" title="Minimizar">▭</button><button id="cuEnd" class="end" title="Colgar">✆</button></div>
</div>

<div id="loading" class="screen hidden"><div style="font-size:22px;font-weight:800;letter-spacing:3px">ORBIA</div><div id="loadMsg" class="hint">Formando el planeta…</div><div class="bar2"><i id="loadBar"></i></div></div>
<div id="rotate">📱↻<br/>Gira el teléfono en horizontal para jugar</div>
`;
  document.querySelectorAll<HTMLElement>('[data-close]').forEach(b => b.addEventListener('click', () => $(b.dataset.close!).classList.add('hidden')));
}

export function slotHTML(s: Slot | null, cls = ''): string {
  if (!s) return `<div class="slot ${cls}"></div>`;
  const d = item(s.id);
  const dur = d?.tool && s.d !== undefined ? `<div class="dur"><i style="width:${(s.d / d.tool.dur) * 100}%;background:hsl(${(s.d / d.tool.dur) * 120},80%,50%)"></i></div>` : '';
  return `<div class="slot ${cls}" title="${d?.name ?? ''}"><img src="${itemIcon(s.id)}" />${s.n > 1 ? `<span class="n">${s.n}</span>` : ''}${dur}</div>`;
}

let lastToast = '';
export function toast(msg: string) {
  if (msg === lastToast) return;
  lastToast = msg; setTimeout(() => { if (lastToast === msg) lastToast = ''; }, 1200);
  const t = $('toast');
  const d = document.createElement('div'); d.textContent = msg; t.appendChild(d);
  while (t.children.length > 4) t.firstChild?.remove();
  setTimeout(() => d.remove(), 2700);
}

export function show(id: string) { $(id).classList.remove('hidden'); }
export function hide(id: string) { $(id).classList.add('hidden'); }
