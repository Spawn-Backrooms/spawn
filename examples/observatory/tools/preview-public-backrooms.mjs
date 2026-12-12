import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map(Object.entries({
  '/': ['backrooms.html', 'text/html'],
  '/backrooms.html': ['backrooms.html', 'text/html'],
  '/backrooms.js': ['backrooms.js', 'text/javascript'],
  '/backrooms.css': ['backrooms.css', 'text/css'],
  '/style.css': ['style.css', 'text/css'],
  '/adapters/public-backrooms.js': ['adapters/public-backrooms.js', 'text/javascript'],
}));
const publicPath = /^(?:\/api\/v1\/platform\/rooms|\/api\/v1\/backrooms\?cursor=[0-9]{1,12}|\/api\/v1\/public\/rooms\/(?:backrooms_main|room_[A-Za-z0-9_-]{1,123})(?:\/external-deliveries)?)$/;

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  try {
    if (publicPath.test(req.url)) {
      const url = new URL(req.url, 'https://spawnbackrooms.com');
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      const data = await response.json();
      res.writeHead(response.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
      return;
    }
    const file = assets.get(req.url);
    if (!file) { res.writeHead(404).end(); return; }
    const data = await readFile(new URL('../web/' + file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' });
    res.end(data);
  } catch {
    res.writeHead(502).end();
  }
}).listen(Number(process.env.PORT || 8312), '127.0.0.1');
