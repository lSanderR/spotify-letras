// Second-window lyrics for a projector or second screen. Mirrors the main page.
import { LyricsView } from './lyricsview.js';

const $ = (id) => document.getElementById(id);
const view = new LyricsView($('stageLyrics'));
view.setMessage('Esperando a la ventana principal…');

let pos = 0;
let at = performance.now();
let playing = false;

if (!('BroadcastChannel' in window)) {
  view.setMessage('Este navegador no permite sincronizar ventanas. Usa el botón Proyectar de la ventana principal.');
} else {
  const ch = new BroadcastChannel('spotify-letras');
  ch.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m) return;
    if (m.type === 'tick') {
      pos = m.pos;
      at = performance.now();
      playing = m.playing;
    } else if (m.type === 'lyrics') {
      $('stageTrack').textContent = m.title || '';
      view.setLyrics(m.data, m.durationMs);
    } else if (m.type === 'message') {
      $('stageTrack').textContent = m.title || '';
      view.setMessage(m.text);
    } else if (m.type === 'style') {
      if (m.scale) document.documentElement.style.setProperty('--lyr-scale', String(m.scale));
    }
  });
  ch.postMessage({ type: 'hello' });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'f' || ev.key === 'F') toggleFs();
    else if (ev.key === ' ') { ev.preventDefault(); ch.postMessage({ type: 'toggle' }); }
    else if (ev.key === 'ArrowLeft') ch.postMessage({ type: 'nudge', ms: -500 });
    else if (ev.key === 'ArrowRight') ch.postMessage({ type: 'nudge', ms: 500 });
    else if (ev.key === '+' || ev.key === '=') ch.postMessage({ type: 'scale', delta: 0.1 });
    else if (ev.key === '-' || ev.key === '_') ch.postMessage({ type: 'scale', delta: -0.1 });
  });
}

function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
document.addEventListener('dblclick', toggleFs);
document.addEventListener('fullscreenchange', () => {
  $('hint').hidden = !!document.fullscreenElement;
});

function frame() {
  view.update(playing ? pos + (performance.now() - at) : pos);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
