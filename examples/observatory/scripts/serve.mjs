/** Local, dependency-free preview. Only the web/ directory is served. */
import http from 'node:http';
import fs from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_ROOT = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.vtt': 'text/vtt; charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

export async function createPreviewServer({ root = WEB_ROOT, cacheableDocuments = false } = {}) {
  if (typeof cacheableDocuments !== 'boolean') throw new TypeError('cacheableDocuments must be a boolean');
  const base = await realpath(root);
  return http.createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    const fail = (status, message) => {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : `${message}\n`);
    };
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return fail(405, 'Method not allowed');
    }

    let pathname;
    try {
      // Decode the raw path before normalization, so ../ cannot disappear.
      pathname = decodeURIComponent((request.url || '/').split(/[?#]/, 1)[0]);
    } catch {
      return fail(400, 'Malformed path');
    }
    if (!pathname.startsWith('/') || pathname.includes('\\') || pathname.includes('\0')) {
      return fail(400, 'Malformed path');
    }
    if (pathname.split('/').some(segment => segment.startsWith('.'))) {
      return fail(403, 'Path not served');
    }

    try {
      const requested = path.resolve(base, `.${pathname === '/' ? '/index.html' : pathname}`);
      const resolved = await realpath(requested);
      if (!resolved.startsWith(`${base}${path.sep}`)) return fail(403, 'Path not served');
      const info = await stat(resolved);
      if (!info.isFile()) return fail(404, 'Not found');
      // Native BFCache qualification uses a separate fixture server. The CLI
      // and default preview still send no-store; assets and errors always do.
      if (cacheableDocuments && path.extname(resolved).toLowerCase() === '.html') {
        response.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
      }
      response.writeHead(200, {
        'Content-Type': TYPES[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
        'Content-Length': info.size,
      });
      if (request.method === 'HEAD') return response.end();
      const stream = fs.createReadStream(resolved);
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return fail(404, 'Not found');
      if (error.code === 'EACCES') return fail(403, 'Path not served');
      return fail(500, 'Unable to serve file');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT === undefined ? 4173 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 through 65535.');
  }
  const server = await createPreviewServer();
  server.on('error', error => {
    console.error(`Preview could not start: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`SPAWN Observatory: http://127.0.0.1:${port}/`);
    console.log('Serving the committed web/ assets. Press Ctrl+C to stop.');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { server.close(); server.closeAllConnections(); });
  }
}
