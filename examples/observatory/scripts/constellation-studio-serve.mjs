// Serve a packaged studio directory. Uses Node standard-library modules only.
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {realpath, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};

const root = await realpath(process.argv[2] || path.dirname(fileURLToPath(import.meta.url)));
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');
const server = createServer(async (request, response) => {
  const fail = status => { response.writeHead(status, {'Content-Length': 0}); response.end(); };
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405);
  let pathname;
  try { pathname = decodeURIComponent((request.url ?? '/').split(/[?#]/, 1)[0]); }
  catch { return fail(400); }
  if (!pathname.startsWith('/') || /[\\\0]/.test(pathname) || pathname.split('/').some(part => part.startsWith('.'))) return fail(400);
  try {
    const resolved = await realpath(path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname)));
    if (!resolved.startsWith(root + path.sep)) return fail(403);
    const info = await stat(resolved);
    if (!info.isFile()) return fail(404);
    response.writeHead(200, {
      'Content-Type': mime[path.extname(resolved)] || 'application/octet-stream',
      'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache',
    });
    if (request.method === 'HEAD') return response.end();
    const input = createReadStream(resolved);
    input.on('error', () => response.destroy());
    response.once('close', () => input.destroy());
    input.pipe(response);
  } catch (err) {
    if (!response.headersSent) fail(['ENOENT', 'ENOTDIR'].includes(err.code) ? 404 : 500);
  }
});
const host = process.env.HOST ?? '0.0.0.0';
server.listen(port, host, () => console.log('Studio preview listening on ' + host + ':' + port));
