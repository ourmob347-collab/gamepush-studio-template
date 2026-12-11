#!/usr/bin/env node
/**
 * Локальный запуск игры для разработки и приёмки.
 * Порт: --port N (по умолчанию 8090 + порядковый номер игры).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const GAME_DIR = path.resolve(import.meta.dirname, '..');
const NAME = path.basename(GAME_DIR);
const argPort = Number(process.argv.find((a) => a.startsWith('--port='))?.split('=')[1] ?? 0);
const PORT = argPort || 8090;
const HOST = '127.0.0.1';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}`);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const abs = path.join(GAME_DIR, rel);
  if (!abs.startsWith(GAME_DIR) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404: ' + rel);
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(abs)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(abs).pipe(res);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`порт ${PORT} занят — укажи --port=XXXX`); process.exit(1); }
  throw e;
});
server.listen(PORT, HOST, () => {
  console.log(`«${NAME}» → http://${HOST}:${PORT}/  (локальный мок SDK; ?mock=1 принудительно)`);
  console.log('Останов: Ctrl+C');
});
