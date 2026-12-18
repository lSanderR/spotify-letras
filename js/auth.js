// Spotify login with Authorization Code + PKCE (no Client Secret needed).
const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

// Only the scopes this app needs:
// - streaming, user-read-email, user-read-private: required by the Web Playback SDK
//   (the in-browser player).
// - user-read-playback-state: read what's playing and on which device.
// - user-modify-playback-state: play, pause, skip, seek, volume, change device.
export const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
];

export const REDIRECT_PATH = '/callback';
export const redirectUri = () => `${location.origin}${REDIRECT_PATH}`;

const K = {
  client: 'sl.clientId',
  tokens: 'sl.tokens',
  verifier: 'sl.pkceVerifier',
  state: 'sl.pkceState',
};

export const getClientId = () => localStorage.getItem(K.client) || '';
export const setClientId = (id) => localStorage.setItem(K.client, id.trim());

function randomString(len) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function sha256Base64Url(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function login() {
  const clientId = getClientId();
  if (!clientId) throw new Error('Falta el Client ID.');
  const verifier = randomString(64);
  const state = randomString(16);
  sessionStorage.setItem(K.verifier, verifier);
  sessionStorage.setItem(K.state, state);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES.join(' '),
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await sha256Base64Url(verifier),
    state,
  });
  location.assign(`${AUTH_URL}?${params}`);
}

/** Handles the return from Spotify on /callback. Returns null if not a callback. */
export async function handleRedirect() {
  if (location.pathname !== REDIRECT_PATH) return null;
  const p = new URLSearchParams(location.search);
  const expectedState = sessionStorage.getItem(K.state);
  const verifier = sessionStorage.getItem(K.verifier);
  sessionStorage.removeItem(K.state);
  sessionStorage.removeItem(K.verifier);
  history.replaceState(null, '', '/');

  const error = p.get('error');
  if (error) {
    return {
      error: error === 'access_denied'
        ? 'Cancelaste el inicio de sesión.'
        : `Spotify devolvió un error al iniciar sesión: ${error}`,
    };
  }
  const code = p.get('code');
  if (!code) return null;
  if (!expectedState || !verifier || p.get('state') !== expectedState) {
    return { error: 'La respuesta de inicio de sesión no coincide. Intenta de nuevo.' };
  }

  let res;
  try {
    res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri(),
        client_id: getClientId(),
        code_verifier: verifier,
      }),
    });
  } catch {
    return { error: 'No hay conexión con Spotify. Revisa tu internet.' };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = data.error_description || data.error || res.status;
    return { error: `No se pudo completar el inicio de sesión (${why}).` };
  }
  saveTokens(data);
  return { ok: true };
}

function saveTokens(d) {
  const prev = readTokens();
  const t = {
    access_token: d.access_token,
    // Spotify may or may not rotate the refresh token; keep the old one if not.
    refresh_token: d.refresh_token || prev?.refresh_token,
    expires_at: Date.now() + (d.expires_in || 3600) * 1000,
  };
  localStorage.setItem(K.tokens, JSON.stringify(t));
}

export function readTokens() {
  try {
    return JSON.parse(localStorage.getItem(K.tokens));
  } catch {
    return null;
  }
}

export function logout() {
  localStorage.removeItem(K.tokens);
}

export const isLoggedIn = () => !!readTokens()?.access_token;

let refreshing = null;

/**
 * Returns a valid access token, refreshing it when needed.
 * Returns null when the session can't be recovered (re-authorization needed).
 * Throws on network errors (session is kept so it can recover later).
 */
export async function getAccessToken({ force = false } = {}) {
  const t = readTokens();
  if (!t) return null;
  if (!force && t.expires_at - 60_000 > Date.now()) return t.access_token;
  if (!t.refresh_token) {
    logout();
    return null;
  }
  refreshing ??= (async () => {
    try {
      let res;
      try {
        res = await fetch(TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: t.refresh_token,
            client_id: getClientId(),
          }),
        });
      } catch {
        throw new Error('No hay conexión con Spotify. Revisa tu internet.');
      }
      if (!res.ok) {
        // Refresh token revoked or expired: re-authorize.
        logout();
        return null;
      }
      const d = await res.json();
      saveTokens(d);
      return d.access_token;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
