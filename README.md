# Letras: reproductor de Spotify con letras para proyectar

App web para uso personal: busca canciones en Spotify, las pone a sonar y muestra la letra
sincronizada, en pantalla completa o en una ventana aparte para el proyector.

- **Música y búsqueda:** Spotify Web API (app de nivel *Personal*).
- **Reproducción:** en el propio navegador (Spotify Web Playback SDK) o en cualquier otro
  dispositivo tuyo con Spotify abierto (teléfono, computadora, bocina).
- **Letras:** [LRCLIB](https://lrclib.net), base de datos libre de letras. La API de Spotify no da
  letras, así que algunas canciones pueden no tener letra o tenerla sin sincronizar.

## Requisitos

- **Spotify Premium** en la cuenta dueña de la app (sin Premium todas las llamadas dan 403) y en
  la cuenta que reproduce.
- [Node.js](https://nodejs.org) 18 o más nuevo (todo es JavaScript, sin dependencias que instalar) y Chrome, Edge o Firefox.

## Configuración (una sola vez)

1. Abre <https://developer.spotify.com/dashboard> y elige tu app (o crea una marcando **Web API**
   y **Web Playback SDK**).
2. En **Settings → Redirect URIs** agrega exactamente:

   ```
   http://127.0.0.1:8888/callback
   ```

   y guarda. (Spotify no acepta `localhost`, por eso es `127.0.0.1`.)
3. Si alguien más la va a usar, agrégalo en **User Management** (máximo 5 personas además de ti).
   Cualquier otra cuenta recibe 403 aunque inicie sesión bien.
4. Copia el **Client ID** de la app. **No** necesitas el Client Secret: la app usa
   Authorization Code con PKCE.

## Usarla

```bash
cd spotify-letras
npm start
```

(o `node server.js`).

Se abre `http://127.0.0.1:8888/`. Pega tu Client ID, inicia sesión y busca una canción.
Si usas otro puerto (`node server.js 9000`), registra también ese Redirect URI.

- Toca una canción para que suene; los demás resultados quedan en cola (⏭ / ⏮).
- **Reproducir en:** elige este navegador u otro dispositivo con Spotify abierto (↻ actualiza la lista).
- **Estilo karaoke:** la línea que se canta se pinta de dorado de izquierda a derecha, y la
  siguiente se ve más clara para ir preparado.
- **A− / A+** (o teclas `+/−`): tamaño de la letra, igual en el panel, la pantalla completa y la
  ventana del proyector. Se recuerda para la próxima vez.
- **⛶ Proyectar:** letra en pantalla completa. Teclas: `Esc` salir, `Espacio` pausa,
  `←/→` adelanta o atrasa la letra 0,5 s, `+/−` tamaño de letra, `F` pantalla completa.
- **Ventana para proyector:** abre la letra en otra ventana. Arrástrala a la pantalla del proyector
  y haz doble clic para pantalla completa; sigue a la ventana principal, donde controlas la música.

## Permisos (scopes) que pide

`streaming`, `user-read-email`, `user-read-private` (los exige el reproductor del navegador),
`user-read-playback-state` y `user-modify-playback-state` (ver y controlar la reproducción).

## Errores comunes

| Mensaje | Causa probable |
|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | El Redirect URI del paso 2 no está o no coincide exactamente. |
| 403 al iniciar o buscar | Tu cuenta no está en User Management, o el dueño de la app no tiene Premium. |
| 403 al reproducir | La cuenta que reproduce no es Premium. |
| "No hay ningún dispositivo activo" | Espera a que cargue el reproductor del navegador o abre Spotify en otro dispositivo. |
| Cuota agotada (`QUOTA_EXCEEDED`) | Las apps Personal comparten cuota; la app deja de llamar esa función. Recarga más tarde. |

## Notas

- Uso personal, no comercial. Para uso comercial o más usuarios:
  <https://developer.spotify.com/business/apply>.
- Los tokens se guardan en el `localStorage` de tu navegador y se renuevan solos; "Salir" los borra.
  Las búsquedas y letras se guardan solo en memoria mientras la página está abierta.
- Atribución: la app muestra el ícono de Spotify y enlaza cada canción a Spotify. Para seguir al pie
  de la letra las [guías de diseño](https://developer.spotify.com/documentation/design), puedes
  reemplazar el ícono (símbolo `spotify-icon` en `index.html` y `projector.html`) por el logo
  oficial descargado de esa página.
