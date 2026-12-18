// Small Spotify Web API client with error handling, 429 handling and token refresh.
// Only endpoints from the Personal-tier OpenAPI spec are used:
//   GET /me, GET /search, GET|PUT /me/player, GET /me/player/devices,
//   PUT /me/player/play, PUT /me/player/pause, POST /me/player/next,
//   POST /me/player/previous, PUT /me/player/seek, PUT /me/player/volume
import { getAccessToken } from './auth.js';

const BASE = 'https://api.spotify.com/v1';
const quotaBlocked = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(status, message, { reason, path } = {}) {
    super(message);
    this.status = status;
    this.reason = reason;
    this.path = path;
  }
}

// Groups endpoints so a QUOTA_EXCEEDED on one feature only stops that feature.
const groupOf = (path) => path.split('?')[0].split('/').slice(0, 3).join('/');

const authLost = () => window.dispatchEvent(new Event('auth:lost'));

export async function api(path, { method = 'GET', query, body, attempt = 0, refreshed = false } = {}) {
  const group = groupOf(path);
  if (quotaBlocked.has(group)) {
    throw new ApiError(429, quotaMessage(), { reason: 'QUOTA_EXCEEDED', path });
  }

  const token = await getAccessToken();
  if (!token) {
    authLost();
    throw new ApiError(401, 'Tu sesión expiró. Vuelve a iniciar sesión.', { path });
  }

  const url = new URL(BASE + path);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No hay conexión con Spotify. Revisa tu internet.', { path });
  }

  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.ok) return data;

  const apiMsg = data?.error?.message;
  const reason = data?.error?.reason ?? data?.reason;

  if (res.status === 401 && !refreshed) {
    const fresh = await getAccessToken({ force: true }).catch(() => null);
    if (fresh) return api(path, { method, query, body, attempt, refreshed: true });
    authLost();
    throw new ApiError(401, 'Tu sesión expiró. Vuelve a iniciar sesión.', { path });
  }

  if (res.status === 429) {
    if (reason === 'QUOTA_EXCEEDED') {
      // Don't retry automatically: stop calling this group of endpoints.
      quotaBlocked.add(group);
      throw new ApiError(429, quotaMessage(), { reason, path });
    }
    const retryAfter = parseInt(res.headers.get('Retry-After'), 10);
    const waitMs = (Number.isFinite(retryAfter) ? retryAfter : 2 ** attempt) * 1000;
    if (attempt < 3 && waitMs <= 30_000) {
      await sleep(waitMs);
      return api(path, { method, query, body, attempt: attempt + 1, refreshed });
    }
    const secs = Math.ceil(waitMs / 1000);
    throw new ApiError(429, `Spotify está limitando las solicitudes. Espera unos ${secs} s e intenta de nuevo.`, { reason, path });
  }

  throw new ApiError(res.status, friendlyMessage(res.status, path, apiMsg, reason), { reason, path });
}

function quotaMessage() {
  return 'Se agotó la cuota de solicitudes de tu cuenta de desarrollador para esta función. '
    + 'La app dejó de llamarla; vuelve a intentarlo más tarde (recarga la página).';
}

function friendlyMessage(status, path, apiMsg, reason) {
  const isPlayer = path.startsWith('/me/player');
  const detail = apiMsg ? ` (${apiMsg})` : '';
  switch (status) {
    case 400:
      return `Spotify no entendió la solicitud${detail}.`;
    case 403:
      if (isPlayer && reason === 'PREMIUM_REQUIRED') {
        return 'Para controlar la reproducción necesitas Spotify Premium.';
      }
      if (isPlayer) {
        return `Spotify rechazó el control de reproducción${detail}. Causas probables: tu cuenta no es Premium `
          + '(necesario para reproducir), falta un permiso, no estás en la lista de usuarios de la app, '
          + 'o la acción no está permitida ahora (por ejemplo, pausar algo que ya está en pausa).';
      }
      return `Spotify rechazó la solicitud${detail}. Causas probables: tu cuenta no está en la lista `
        + 'de usuarios de la app (User Management), el dueño de la app no tiene Premium, o falta un permiso.';
    case 404:
      return isPlayer
        ? 'No hay ningún dispositivo de Spotify activo. Espera a que cargue el reproductor de este navegador, '
          + 'o abre Spotify en tu teléfono o computadora y elígelo en el selector de dispositivo.'
        : `No se encontró lo que buscabas${detail}.`;
    case 500:
    case 502:
    case 503:
      return 'Spotify tiene problemas en este momento. Intenta de nuevo en un momento.';
    default:
      return `Error de Spotify ${status}${detail}.`;
  }
}
