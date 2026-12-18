# CLAUDE.md

Guía para Claude (y para personas) que trabajen en este repositorio.

## Qué es

**Letras** es una app web personal, todo en JavaScript, para:

1. **Buscar** canciones en Spotify.
2. **Ponerlas a sonar** en el navegador o en otro dispositivo de la cuenta (teléfono, bocina, PC).
3. **Mostrar la letra sincronizada** y **proyectarla** en pantalla completa o en una segunda ventana.

No hay build ni dependencias: HTML + CSS + módulos ES nativos en el navegador, y un servidor
estático mínimo en Node.js.

## Cómo ejecutar

```bash
npm start            # = node server.js  → http://127.0.0.1:8888
node server.js 9000  # otro puerto (hay que registrar ese Redirect URI en Spotify)
```

Requiere Node.js 18+. Se debe abrir siempre con `127.0.0.1`, nunca `localhost`
(Spotify no acepta `localhost` como Redirect URI; `app.js` redirige solo si alguien lo usa).

Configuración en Spotify (una vez): en <https://developer.spotify.com/dashboard> → la app →
Settings → Redirect URIs agregar `http://127.0.0.1:8888/callback`. El Client ID se pega en la
pantalla de inicio de la app y se guarda en `localStorage`. **No se usa Client Secret.**

## Estructura

```
server.js          Servidor estático Node (sin dependencias). Sirve index.html en / y /callback.
                   Solo escucha en 127.0.0.1. Bloquea path traversal y no sirve server.js.
index.html         Pantalla de login, buscador, panel de letra, barra de reproducción y "stage".
projector.html     Ventana aparte para proyector: solo la letra, sincronizada por BroadcastChannel.
css/style.css      Estilos (tema oscuro). Tamaño de letra = base × --lyr-scale; colores karaoke en --sung/--unsung.
js/auth.js         OAuth Authorization Code + PKCE: login, callback, guardado y refresh de tokens.
js/api.js          Cliente de la Web API: token, errores legibles, 401→refresh, 429, cuota.
js/lyrics.js       Busca letras en LRCLIB y parsea formato LRC.
js/lyricsview.js   Componente que pinta la letra y centra la línea actual (usado en 3 lugares).
js/app.js          Lógica principal: estado, búsqueda, reproducción, dispositivos, letra, stage.
js/projector.js    Lógica de projector.html.
```

## Cómo funciona todo

### 1. Inicio de sesión (`auth.js`)
- `login()` genera un `code_verifier` aleatorio y su `code_challenge` (SHA-256, base64url),
  los guarda en `sessionStorage` junto con un `state`, y redirige a
  `accounts.spotify.com/authorize`.
- Spotify vuelve a `/callback?code=…&state=…`. `server.js` entrega `index.html`, y
  `handleRedirect()` verifica el `state`, cambia el `code` por tokens en
  `accounts.spotify.com/api/token` (con el verifier, sin secret) y limpia la URL.
- Tokens en `localStorage` (`sl.tokens`: access_token, refresh_token, expires_at).
  `getAccessToken()` los renueva 60 s antes de expirar; si el refresh falla, borra la sesión
  y emite `auth:lost` → la app vuelve a la pantalla de login.
- Scopes mínimos: `streaming`, `user-read-email`, `user-read-private` (los exige el Web
  Playback SDK), `user-read-playback-state`, `user-modify-playback-state`.

### 2. Llamadas a Spotify (`api.js`)
`api(path, {method, query, body})` agrega el token y maneja errores:
- **401** → fuerza un refresh y reintenta una vez; si no, `auth:lost`.
- **429** → si el cuerpo trae `reason: QUOTA_EXCEEDED`, bloquea ese grupo de endpoints
  (p. ej. `/search`, `/me/player`) y **no reintenta**. Si no, espera `Retry-After`
  (o backoff 1/2/4 s) y reintenta hasta 3 veces.
- **400/403/404/5xx** → mensaje en español con la causa probable (403: usuario fuera de
  User Management, dueño sin Premium, scope faltante o reproductor sin Premium; 404 en
  player: no hay dispositivo activo).

### 3. Búsqueda (`app.js` → `runSearch`)
`GET /search?type=track&limit=10&market=from_token` (en el tier Personal el máximo es 10).
"Cargar más" avanza `offset` de 10 en 10 (tope 1000). Resultados cacheados en memoria por
`consulta|offset`.

### 4. Reproducción
- **En el navegador:** se carga `https://sdk.scdn.co/spotify-player.js` (Web Playback SDK) y se
  crea el dispositivo "Letras (este navegador)". Requiere Premium. Mientras este dispositivo
  está activo, play/pausa/siguiente/seek/volumen usan el SDK local (no gastan cuota) y la
  posición sale de `player_state_changed` y `getCurrentState()`.
- **En otro dispositivo:** se usa la Web API (`/me/player/play|pause|next|previous|seek|volume`)
  y se consulta `GET /me/player` cada 5 s (15 s si no suena nada, 10 s en pausa, nunca con la
  pestaña oculta).
- Al tocar un resultado: `PUT /me/player/play` con todos los resultados como `uris` y
  `offset.position` = el elegido, así ⏭/⏮ recorren la lista.
- Selector "Reproducir en": `GET /me/player/devices`; al cambiar, `PUT /me/player`
  (transferir reproducción).

### 5. Letras (`lyrics.js`, `lyricsview.js`)
- La Web API de Spotify **no ofrece letras**. Se usan de **LRCLIB** (`lrclib.net`, gratis, sin key):
  1. `GET /api/get` con título, artista, álbum y duración exactos.
  2. Si no hay, `GET /api/search` con el título limpio (sin "Remastered", "feat.", etc.) y
     se elige el resultado con letra sincronizada y duración más cercana (±8 s).
- `parseLrc()` convierte `[mm:ss.xx]texto` en `[{t: ms, text}]`.
- `LyricsView` pinta las líneas; en cada frame (`requestAnimationFrame`) recibe la posición
  estimada (`pos + tiempo desde la última actualización + ajuste de sincronía`), busca la línea
  actual con búsqueda binaria y la centra con `transform`. Letras sin tiempos: desplazamiento
  proporcional a la duración.
- **Karaoke:** la línea activa se rellena de dorado de izquierda a derecha. LRC solo trae el
  inicio de cada línea, así que `lineDuration()` estima cuánto dura: el tiempo hasta la línea
  siguiente, con tope de `900 ms + 110 ms × caracteres` para que el relleno no se arrastre en los
  instrumentales. El progreso va en la variable CSS `--p` del `<p class="line">` y el gradiente se
  aplica al `<span class="txt">` interno (inline, para que en líneas partidas siga el orden de lectura).
  La línea siguiente lleva la clase `next` (más clara).
- **Tamaño:** una sola escala `--lyr-scale` (0,6–2,0; botones A−/A+ o teclas +/−) en
  `<html>`, guardada en `localStorage` (`sl.lyrScale`) y enviada al proyector.
- Botones −/+ (o ←/→ en el stage) ajustan la sincronía de a 0,5 s; se reinicia en cada canción.

### 6. Proyección
- **Proyectar (⛶ o tecla F):** muestra `#stage` dentro de la misma página y pide pantalla completa.
- **Ventana para proyector:** abre `projector.html`. La página principal emite por
  `BroadcastChannel('spotify-letras')`: `lyrics`/`message` al cambiar de canción, `tick`
  (posición) cada 250 ms y `style` (`scale`). El proyector responde `hello`, `toggle`,
  `nudge` y `scale` (`delta`) para controlar desde sus teclas.

## Reglas que este proyecto debe respetar

- App de nivel **Personal** de Spotify: usar **solo** endpoints de
  <https://developer.spotify.com/reference/web-api/open-api-schema-personal.yaml>.
  Hoy se usan: `GET /me`, `GET /search`, `GET|PUT /me/player`, `GET /me/player/devices`,
  `PUT /me/player/play`, `PUT /me/player/pause`, `POST /me/player/next`,
  `POST /me/player/previous`, `PUT /me/player/seek`, `PUT /me/player/volume`.
- Solo el dueño y hasta 5 usuarios de User Management pueden usarla; uso personal, no comercial.
- PKCE sin Client Secret. Si algún día se necesita el secret, va en un `.env` (nunca en el
  cliente ni en el chat).
- Pedir solo los scopes necesarios.
- No guardar contenido de Spotify más allá de lo necesario (cachés solo en memoria) y nunca
  usarlo para entrenar o alimentar modelos de IA.
- Atribución: ícono de Spotify en cabecera y stage, y enlace "Abrir en Spotify" en cada canción.
  Para cumplir al 100 % con las guías de diseño, reemplazar el símbolo `spotify-icon` por el
  logo oficial.
- Todo texto que viene de APIs se inserta con `textContent`, nunca `innerHTML`.

## Probar cambios

No hay tests automáticos. Para verificar: `npm start`, iniciar sesión, buscar, reproducir
y comprobar que la línea activa avanza con la canción; abrir Proyectar y la ventana de proyector.
