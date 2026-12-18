// Lyrics come from LRCLIB (https://lrclib.net), a free, open lyrics database.
// The Spotify Web API does not provide lyrics.
const BASE = 'https://lrclib.net/api';
const cache = new Map(); // in memory only, for this session

export async function getLyrics(track) {
  if (cache.has(track.id)) return cache.get(track.id);
  const p = fetchLyrics(track).catch(() => ({ error: 'No se pudo conectar con el servicio de letras.' }));
  cache.set(track.id, p);
  const r = await p;
  if (r.error) cache.delete(track.id);
  return r;
}

async function fetchLyrics(track) {
  const artist = track.artists[0] || '';
  let hit = await getJson(`${BASE}/get?${new URLSearchParams({
    track_name: track.name,
    artist_name: artist,
    album_name: track.album || '',
    duration: Math.round(track.durationMs / 1000),
  })}`);

  if (!hasContent(hit)) {
    const results = (await getJson(`${BASE}/search?${new URLSearchParams({
      track_name: cleanTitle(track.name),
      artist_name: artist,
    })}`)) || [];
    const secs = track.durationMs / 1000;
    const best = results
      .filter(hasContent)
      .map((r) => ({ r, diff: Math.abs((r.duration || 0) - secs) }))
      .filter((x) => x.diff <= 8)
      .sort((a, b) => (Number(!!b.r.syncedLyrics) - Number(!!a.r.syncedLyrics)) || a.diff - b.diff)[0];
    if (best) hit = best.r;
  }

  if (!hasContent(hit)) return { found: false, instrumental: false, lines: [], plain: '' };
  return {
    found: true,
    instrumental: !!hit.instrumental,
    lines: parseLrc(hit.syncedLyrics || ''),
    plain: hit.plainLyrics || '',
  };
}

const hasContent = (r) => !!r && !!(r.syncedLyrics || r.plainLyrics || r.instrumental);

async function getJson(url) {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}

export function cleanTitle(title) {
  return title
    .replace(/\s+-\s+.*\b(remaster(ed)?|live|mono|stereo|radio edit|version|edit|en vivo)\b.*$/i, '')
    .replace(/\s*[([](feat\.?|ft\.?|with|con)\s[^)\]]*[)\]]/gi, '')
    .trim();
}

/** Parses LRC text into [{t: ms, text}] sorted by time. */
export function parseLrc(lrc) {
  const out = [];
  const re = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(re)];
    if (!stamps.length) continue;
    const text = raw.replace(re, '').trim();
    for (const m of stamps) {
      const secs = Number(m[1]) * 60 + parseFloat(m[2].replace(':', '.'));
      out.push({ t: Math.round(secs * 1000), text });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
