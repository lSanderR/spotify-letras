import * as auth from './auth.js';
import { api, ApiError } from './api.js';
import { getLyrics } from './lyrics.js';
import { LyricsView } from './lyricsview.js';

// Spotify only accepts loopback IPs (not "localhost") as http redirect URIs.
if (location.hostname === 'localhost') {
  location.replace(location.href.replace('//localhost', '//127.0.0.1'));
}

const $ = (id) => document.getElementById(id);
const DEVICE_NAME = 'Letras (este navegador)';
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('spotify-letras') : null;

const S = {
  track: null,
  isPlaying: false,
  pos: 0,
  posAt: performance.now(),
  deviceId: null,
  deviceName: '',
  volume: 70,
  sdkPlayer: null,
  sdkDeviceId: null,
  sdkActive: false,
  targetDevice: '', // '' = this browser (if available) or the active device
  syncOffset: 0,
  lyrScale: Number(localStorage.getItem('sl.lyrScale')) || 1,
  results: [],
  query: '',
  searchOffset: 0,
  searchTotal: 0,
  lyricsMsg: null,
  seeking: false,
};

const searchCache = new Map();
const lyricsView = new LyricsView($('lyricsBox'));
const stageView = new LyricsView($('stageLyrics'));
lyricsView.setMessage('Elige una canción para ver su letra.');
stageView.setMessage('Elige una canción para ver su letra.');

// ---------- helpers ----------
const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const currentPos = () => {
  const p = S.isPlaying ? S.pos + (performance.now() - S.posAt) : S.pos;
  return S.track ? Math.min(p, S.track.durationMs) : p;
};
let toastTimer;
function toast(msg, ms = 6000) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function showError(e) {
  console.warn(e);
  toast(e instanceof ApiError || e instanceof Error ? e.message : String(e));
}
function pickImage(images, minWidth) {
  if (!images?.length) return '';
  const sorted = [...images].sort((a, b) => (a.width || 0) - (b.width || 0));
  return (sorted.find((i) => (i.width || 0) >= minWidth) || sorted[sorted.length - 1]).url;
}

function trackFromApi(t) {
  return {
    id: t.id,
    uri: t.uri,
    name: t.name,
    artists: (t.artists || []).map((a) => a.name),
    album: t.album?.name || '',
    artSmall: pickImage(t.album?.images, 64),
    artLarge: pickImage(t.album?.images, 300),
    durationMs: t.duration_ms,
    explicit: !!t.explicit,
    url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
  };
}
function trackFromSdk(t) {
  return {
    id: t.id,
    uri: t.uri,
    name: t.name,
    artists: (t.artists || []).map((a) => a.name),
    album: t.album?.name || '',
    artSmall: pickImage(t.album?.images, 64),
    artLarge: pickImage(t.album?.images, 300),
    durationMs: t.duration_ms,
    explicit: false,
    url: `https://open.spotify.com/track/${t.id}`,
  };
}

// ---------- views ----------
function showLogin(errorText = '') {
  $('loginView').hidden = false;
  $('appView').hidden = true;
  $('playerBar').hidden = true;
  $('sessionControls').hidden = true;
  $('redirectUriText').textContent = auth.redirectUri();
  $('clientIdInput').value = auth.getClientId();
  $('loginError').textContent = errorText;
}
function showApp() {
  $('loginView').hidden = true;
  $('appView').hidden = false;
  $('playerBar').hidden = false;
  $('sessionControls').hidden = false;
}

$('copyRedirect').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(auth.redirectUri());
    toast('Redirect URI copiado.');
  } catch {
    toast('No se pudo copiar; selecciónalo a mano.');
  }
});
$('loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  auth.setClientId($('clientIdInput').value);
  try {
    await auth.login();
  } catch (e) {
    $('loginError').textContent = e.message;
  }
});
$('logoutBtn').addEventListener('click', () => {
  auth.logout();
  S.sdkPlayer?.disconnect();
  location.reload();
});
window.addEventListener('auth:lost', () => {
  S.sdkPlayer?.disconnect();
  stopPolling();
  showLogin('Tu sesión de Spotify expiró. Vuelve a iniciar sesión.');
});

// ---------- search ----------
$('searchForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const q = $('searchInput').value.trim();
  if (!q) return;
  S.query = q;
  S.searchOffset = 0;
  S.results = [];
  runSearch();
});
$('moreBtn').addEventListener('click', () => {
  S.searchOffset += 10;
  runSearch();
});

async function runSearch() {
  const key = `${S.query}|${S.searchOffset}`;
  $('searchHint').textContent = 'Buscando…';
  $('searchHint').hidden = false;
  try {
    let page = searchCache.get(key);
    if (!page) {
      const d = await api('/search', {
        query: { q: S.query, type: 'track', limit: 10, offset: S.searchOffset, market: 'from_token' },
      });
      page = {
        items: (d?.tracks?.items || []).filter(Boolean).map(trackFromApi),
        total: d?.tracks?.total || 0,
      };
      searchCache.set(key, page);
    }
    S.results = S.searchOffset === 0 ? page.items : [...S.results, ...page.items];
    S.searchTotal = page.total;
    renderResults();
    $('searchHint').hidden = S.results.length > 0;
    $('searchHint').textContent = 'No se encontraron canciones.';
  } catch (e) {
    $('searchHint').textContent = e.message;
  }
}

function renderResults() {
  const ul = $('results');
  ul.replaceChildren(...S.results.map((t, i) => {
    const li = document.createElement('li');
    li.className = 'result';
    if (S.track?.id === t.id) li.classList.add('current');
    const btn = document.createElement('button');
    btn.className = 'result-btn';
    btn.title = `Reproducir ${t.name}`;
    const img = document.createElement('img');
    img.src = t.artSmall;
    img.alt = '';
    img.loading = 'lazy';
    const text = document.createElement('span');
    text.className = 'result-text';
    const name = document.createElement('span');
    name.className = 'result-name';
    name.textContent = t.name;
    if (t.explicit) {
      const e = document.createElement('span');
      e.className = 'explicit';
      e.textContent = 'E';
      e.title = 'Explícita';
      name.append(' ', e);
    }
    const sub = document.createElement('span');
    sub.className = 'result-sub';
    sub.textContent = `${t.artists.join(', ')} · ${t.album}`;
    text.append(name, sub);
    const dur = document.createElement('span');
    dur.className = 'result-dur';
    dur.textContent = fmt(t.durationMs);
    btn.append(img, text, dur);
    btn.addEventListener('click', () => playFromResults(i));
    const link = document.createElement('a');
    link.className = 'result-link';
    link.href = t.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.title = 'Abrir en Spotify';
    link.innerHTML = '<svg class="spotify-logo"><use href="#spotify-icon"/></svg>';
    li.append(btn, link);
    return li;
  }));
  const more = S.searchOffset + 10 < Math.min(S.searchTotal, 1000);
  $('moreBtn').hidden = !more;
}

// ---------- playback ----------
function targetDeviceId() {
  if (S.targetDevice) return S.targetDevice;
  return S.sdkDeviceId || undefined;
}

async function playFromResults(i) {
  const device = targetDeviceId();
  try {
    if (S.sdkPlayer && device === S.sdkDeviceId) {
      // Browsers block autoplay until a user gesture; this is that gesture.
      await S.sdkPlayer.activateElement?.();
    }
    await api('/me/player/play', {
      method: 'PUT',
      query: { device_id: device },
      body: { uris: S.results.map((t) => t.uri), offset: { position: i } },
    });
    // Optimistic update until the player reports back.
    applyState({ track: S.results[i], isPlaying: true, pos: 0, deviceId: device ?? S.deviceId, deviceName: S.deviceName });
    schedulePoll(1200);
  } catch (e) {
    showError(e);
  }
}

async function togglePlay() {
  if (!S.track) return;
  try {
    if (S.sdkActive && S.sdkPlayer) {
      await S.sdkPlayer.togglePlay();
    } else if (S.isPlaying) {
      await api('/me/player/pause', { method: 'PUT' });
      applyState({ ...snapshot(), isPlaying: false, pos: currentPos() });
    } else {
      await api('/me/player/play', { method: 'PUT' });
      applyState({ ...snapshot(), isPlaying: true, pos: currentPos() });
    }
    schedulePoll(1200);
  } catch (e) {
    showError(e);
  }
}

async function skip(dir) {
  try {
    if (S.sdkActive && S.sdkPlayer) {
      await (dir > 0 ? S.sdkPlayer.nextTrack() : S.sdkPlayer.previousTrack());
    } else {
      await api(dir > 0 ? '/me/player/next' : '/me/player/previous', { method: 'POST' });
      schedulePoll(900);
    }
  } catch (e) {
    showError(e);
  }
}

async function seekTo(ms) {
  try {
    if (S.sdkActive && S.sdkPlayer) {
      await S.sdkPlayer.seek(ms);
    } else {
      await api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(ms) } });
    }
    applyState({ ...snapshot(), pos: ms });
  } catch (e) {
    showError(e);
  }
}

let volTimer;
function setVolume(v) {
  S.volume = v;
  clearTimeout(volTimer);
  volTimer = setTimeout(async () => {
    try {
      if (S.sdkActive && S.sdkPlayer) await S.sdkPlayer.setVolume(v / 100);
      else await api('/me/player/volume', { method: 'PUT', query: { volume_percent: v } });
    } catch (e) {
      showError(e);
    }
  }, 300);
}

const snapshot = () => ({
  track: S.track, isPlaying: S.isPlaying, pos: S.pos, deviceId: S.deviceId, deviceName: S.deviceName,
});

function applyState({ track, isPlaying, pos, deviceId, deviceName, volume }) {
  const changed = (track?.id || null) !== (S.track?.id || null);
  S.track = track;
  S.isPlaying = !!isPlaying;
  S.pos = pos || 0;
  S.posAt = performance.now();
  S.deviceId = deviceId || null;
  S.deviceName = deviceName || '';
  if (typeof volume === 'number' && !document.activeElement?.isSameNode($('volumeBar'))) {
    S.volume = volume;
    $('volumeBar').value = volume;
  }
  renderNowPlaying();
  if (changed) {
    loadLyrics(track);
    renderResults();
  }
}

function renderNowPlaying() {
  const t = S.track;
  $('playBtn').textContent = S.isPlaying ? '⏸' : '▶';
  $('npTitle').textContent = t ? t.name : 'Nada sonando';
  $('npArtist').textContent = t ? t.artists.join(', ') : '';
  if (t) $('npTitle').href = t.url; else $('npTitle').removeAttribute('href');
  $('npArt').hidden = !t?.artLarge;
  if (t?.artLarge) $('npArt').src = t.artLarge;
  $('npOpen').hidden = !t;
  if (t) $('npOpen').href = t.url;
  $('durLabel').textContent = fmt(t?.durationMs || 0);
  $('deviceLabel').textContent = S.deviceName ? `🔊 ${S.deviceName}` : '';
  $('lyricsTitle').textContent = t ? `${t.name} — ${t.artists.join(', ')}` : 'Letra';
  $('stageTrack').textContent = t ? `${t.name} — ${t.artists.join(', ')}` : '';
}

$('playBtn').addEventListener('click', togglePlay);
$('prevBtn').addEventListener('click', () => skip(-1));
$('nextBtn').addEventListener('click', () => skip(1));
$('seekBar').addEventListener('input', () => {
  S.seeking = true;
  if (S.track) $('posLabel').textContent = fmt((Number($('seekBar').value) / 1000) * S.track.durationMs);
});
$('seekBar').addEventListener('change', () => {
  S.seeking = false;
  if (S.track) seekTo((Number($('seekBar').value) / 1000) * S.track.durationMs);
});
$('volumeBar').addEventListener('input', () => setVolume(Number($('volumeBar').value)));

// ---------- devices ----------
async function refreshDevices() {
  const sel = $('deviceSelect');
  try {
    const d = await api('/me/player/devices');
    const devices = d?.devices || [];
    const opts = [];
    const auto = new Option(S.sdkDeviceId ? DEVICE_NAME : 'Dispositivo activo', '');
    opts.push(auto);
    for (const dev of devices) {
      if (dev.id === S.sdkDeviceId || !dev.id) continue;
      opts.push(new Option(`${dev.name}${dev.is_active ? ' (activo)' : ''}`, dev.id));
    }
    sel.replaceChildren(...opts);
    sel.value = S.targetDevice;
    if (sel.value !== S.targetDevice) {
      S.targetDevice = '';
      sel.value = '';
    }
  } catch (e) {
    showError(e);
  }
}
$('refreshDevices').addEventListener('click', refreshDevices);
$('deviceSelect').addEventListener('focus', refreshDevices, { once: true });
$('deviceSelect').addEventListener('change', async () => {
  S.targetDevice = $('deviceSelect').value;
  const id = targetDeviceId();
  if (!id || !S.track) return;
  try {
    if (id === S.sdkDeviceId) await S.sdkPlayer?.activateElement?.();
    await api('/me/player', { method: 'PUT', body: { device_ids: [id], play: S.isPlaying } });
    schedulePoll(1500);
  } catch (e) {
    showError(e);
  }
});

// ---------- in-browser player (Web Playback SDK, Premium only) ----------
function initSdk() {
  window.onSpotifyWebPlaybackSDKReady = () => {
    const player = new window.Spotify.Player({
      name: DEVICE_NAME,
      getOAuthToken: (cb) => {
        auth.getAccessToken().then((t) => t && cb(t)).catch(() => {});
      },
      volume: S.volume / 100,
    });
    player.addListener('ready', ({ device_id: id }) => {
      S.sdkDeviceId = id;
      refreshDevices();
    });
    player.addListener('not_ready', () => {
      S.sdkDeviceId = null;
      S.sdkActive = false;
      startPolling();
    });
    player.addListener('player_state_changed', (st) => {
      if (!st) {
        S.sdkActive = false;
        startPolling();
        return;
      }
      S.sdkActive = true;
      stopPolling();
      const cur = st.track_window?.current_track;
      applyState({
        track: cur ? trackFromSdk(cur) : null,
        isPlaying: !st.paused,
        pos: st.position,
        deviceId: S.sdkDeviceId,
        deviceName: DEVICE_NAME,
      });
    });
    player.addListener('initialization_error', ({ message }) => {
      console.warn(message);
      toast('Este navegador no puede reproducir Spotify directamente. Elige otro dispositivo arriba.');
    });
    player.addListener('authentication_error', ({ message }) => {
      console.warn(message);
      toast('El reproductor del navegador no pudo autenticarse. Vuelve a iniciar sesión si el problema sigue.');
    });
    player.addListener('account_error', () => {
      toast('Para que suene en este navegador necesitas Spotify Premium. Puedes elegir otro dispositivo arriba.', 9000);
    });
    player.addListener('playback_error', ({ message }) => toast(`No se pudo reproducir: ${message}`));
    player.connect();
    S.sdkPlayer = player;

    // Keep position accurate using the local player (no API calls).
    setInterval(async () => {
      if (!S.sdkActive) return;
      const st = await player.getCurrentState();
      if (st && !S.seeking) {
        S.pos = st.position;
        S.posAt = performance.now();
        S.isPlaying = !st.paused;
      }
    }, 2000);
  };
  const s = document.createElement('script');
  s.src = 'https://sdk.scdn.co/spotify-player.js';
  s.onerror = () => toast('No se pudo cargar el reproductor del navegador. Puedes usar otro dispositivo.');
  document.head.append(s);
}

// ---------- polling (only when playing on another device) ----------
let pollTimer = null;
let polling = false;
function startPolling() {
  if (polling) return;
  polling = true;
  schedulePoll(0);
}
function stopPolling() {
  polling = false;
  clearTimeout(pollTimer);
}
function schedulePoll(ms) {
  if (!polling || S.sdkActive) return;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(pollRemote, ms);
}
async function pollRemote() {
  if (!polling || S.sdkActive) return;
  if (document.hidden) {
    schedulePoll(5000);
    return;
  }
  let next = 5000;
  try {
    const d = await api('/me/player', { query: { market: 'from_token' } });
    if (!d) {
      if (S.track && !S.isPlaying) {
        // keep last track visible
      } else {
        applyState({ track: null, isPlaying: false, pos: 0 });
      }
      next = 15000; // nothing playing: check less often
    } else if (!(S.sdkActive && d.device?.id === S.sdkDeviceId)) {
      applyState({
        track: d.item && d.item.type === 'track' ? trackFromApi(d.item) : null,
        isPlaying: d.is_playing,
        pos: d.progress_ms ?? 0,
        deviceId: d.device?.id,
        deviceName: d.device?.name,
        volume: d.device?.volume_percent,
      });
      if (!d.is_playing) next = 10000;
    }
  } catch (e) {
    if (e.status === 429 && e.reason === 'QUOTA_EXCEEDED') {
      toast(e.message, 10000);
      stopPolling();
      return;
    }
    if (e.status === 401) return;
    console.warn(e);
    next = 15000;
  }
  schedulePoll(next);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) schedulePoll(0);
});

// ---------- lyrics ----------
let lyricsReq = 0;
async function loadLyrics(track) {
  const req = ++lyricsReq;
  S.syncOffset = 0;
  renderOffset();
  if (!track) {
    setLyricsMessage('Elige una canción para ver su letra.');
    return;
  }
  setLyricsMessage('Buscando letra…');
  const data = await getLyrics(track);
  if (req !== lyricsReq) return; // another song started meanwhile
  if (data.error) setLyricsMessage(data.error);
  else if (!data.found) setLyricsMessage('No encontramos la letra de esta canción.');
  else if (data.instrumental && !data.lines.length && !data.plain) setLyricsMessage('♪ Instrumental ♪');
  else {
    lyricsView.setLyrics(data, track.durationMs);
    stageView.setLyrics(data, track.durationMs);
    S.lyricsMsg = { type: 'lyrics', data, durationMs: track.durationMs, title: trackTitle(track) };
    channel?.postMessage(S.lyricsMsg);
  }
}
const trackTitle = (t) => (t ? `${t.name} — ${t.artists.join(', ')}` : '');
function setLyricsMessage(text) {
  lyricsView.setMessage(text);
  stageView.setMessage(text);
  S.lyricsMsg = { type: 'message', text, title: trackTitle(S.track) };
  channel?.postMessage(S.lyricsMsg);
}
function renderOffset() {
  const v = S.syncOffset / 1000;
  $('offsetLabel').textContent = `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} s`;
}
function nudge(ms) {
  S.syncOffset += ms;
  renderOffset();
}
$('offsetMinus').addEventListener('click', () => nudge(-500));
$('offsetPlus').addEventListener('click', () => nudge(500));

// Projector window talks to this page through BroadcastChannel.
channel?.addEventListener('message', (ev) => {
  const m = ev.data;
  if (m?.type === 'hello') {
    if (S.lyricsMsg) channel.postMessage(S.lyricsMsg);
    channel.postMessage({ type: 'style', scale: S.lyrScale });
  } else if (m?.type === 'toggle') togglePlay();
  else if (m?.type === 'nudge') nudge(m.ms);
  else if (m?.type === 'scale') setLyrScale(S.lyrScale + m.delta);
});

// ---------- projection stage ----------
// One size setting for the lyrics everywhere (panel, full screen and projector window).
function setLyrScale(scale) {
  S.lyrScale = Math.round(Math.min(2, Math.max(0.6, scale)) * 10) / 10;
  localStorage.setItem('sl.lyrScale', String(S.lyrScale));
  document.documentElement.style.setProperty('--lyr-scale', String(S.lyrScale));
  channel?.postMessage({ type: 'style', scale: S.lyrScale });
  lyricsView.relayout();
  stageView.relayout();
}
setLyrScale(S.lyrScale);
$('sizeMinus').addEventListener('click', () => setLyrScale(S.lyrScale - 0.1));
$('sizePlus').addEventListener('click', () => setLyrScale(S.lyrScale + 0.1));

async function openStage() {
  $('stage').hidden = false;
  stageView.relayout();
  try {
    await $('stage').requestFullscreen?.();
  } catch {
    // Fullscreen refused: the stage still covers the window.
  }
}
function closeStage() {
  $('stage').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('projectBtn').addEventListener('click', openStage);
$('stage').addEventListener('dblclick', closeStage);
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && !$('stage').hidden) $('stage').hidden = true;
});
$('windowBtn').addEventListener('click', () => {
  const w = window.open('/projector.html', 'letras-proyector', 'popup,width=1280,height=720');
  if (!w) toast('El navegador bloqueó la ventana emergente. Permite ventanas emergentes para este sitio.');
});

document.addEventListener('keydown', (ev) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  const onStage = !$('stage').hidden;
  if (ev.key === 'Escape' && onStage) closeStage();
  if (typing && !onStage) return;
  if (ev.key === 'f' || ev.key === 'F') {
    if (onStage) closeStage(); else openStage();
  } else if (ev.key === ' ' && (onStage || !typing)) {
    ev.preventDefault();
    togglePlay();
  } else if (onStage && ev.key === 'ArrowLeft') nudge(-500);
  else if (onStage && ev.key === 'ArrowRight') nudge(500);
  else if (ev.key === '+' || ev.key === '=') setLyrScale(S.lyrScale + 0.1);
  else if (ev.key === '-' || ev.key === '_') setLyrScale(S.lyrScale - 0.1);
});

// ---------- animation loop ----------
let lastUi = 0;
function frame(now) {
  const pos = currentPos();
  const lyricPos = pos + S.syncOffset;
  lyricsView.update(lyricPos);
  if (!$('stage').hidden) stageView.update(lyricPos);
  if (now - lastUi > 250) {
    lastUi = now;
    if (!S.seeking) {
      $('posLabel').textContent = fmt(pos);
      $('seekBar').value = S.track?.durationMs ? Math.round((pos / S.track.durationMs) * 1000) : 0;
    }
    channel?.postMessage({ type: 'tick', pos: lyricPos, playing: S.isPlaying });
  }
  requestAnimationFrame(frame);
}

// ---------- start ----------
async function start() {
  const r = await auth.handleRedirect();
  if (r?.error) {
    showLogin(r.error);
    return;
  }
  if (!auth.isLoggedIn() || !auth.getClientId()) {
    showLogin();
    return;
  }
  showApp();
  try {
    const me = await api('/me');
    $('userName').textContent = me?.display_name || '';
  } catch (e) {
    if (e.status === 401) return;
    showError(e);
  }
  initSdk();
  refreshDevices();
  startPolling();
  requestAnimationFrame(frame);
  $('searchInput').focus();
}

start();
