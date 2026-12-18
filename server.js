#!/usr/bin/env node
// Servidor local para la app de letras (Node.js, sin dependencias).
//
// Uso:  node server.js          (puerto 8888)
//       node server.js 9000     (otro puerto; cambia también el Redirect URI)
//
// Sirve la app solo en 127.0.0.1 (Spotify no acepta "localhost").
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const PORT = Number(process.argv[2]) || 8888;
const ROOT = fileURLToPath(new URL('.', import.meta.url));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  // Spotify returns to /callback; the app handles it in index.html.
  if (path === '/' || path === '/callback' || path === '/callback/') path = '/index.html';

  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep) || file.endsWith('server.js')) {
    res.writeHead(404).end('No encontrado');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`El puerto ${PORT} está ocupado. Prueba: node server.js 8889 (y registra ese Redirect URI).`);
  } else console.error(err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log(`App lista en ${url}`);
  console.log(`Redirect URI para el Dashboard de Spotify: http://127.0.0.1:${PORT}/callback`);
  console.log('Ctrl+C para detener.');
  const open = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(open, () => {});
});
