import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, symlink, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPreviewServer } from './serve.mjs';

function request(server, url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function listen(t, options) {
  const server = await createPreviewServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return server;
}

test('clean-clone HTTP preview serves the real entry point, modules and model parts', async t => {
  const server = await listen(t);
  const index = await request(server, '/?building=dome-01');
  assert.equal(index.status, 200);
  assert.match(index.headers['content-type'], /^text\/html/);
  assert.equal(index.headers['cache-control'], 'no-store');
  assert.match(index.body.toString(), /SPAWN/);
  const manifest = JSON.parse(await readFile(new URL('../web/assets/model-parts.json', import.meta.url), 'utf8'));
  for (const [url, type] of [
    ['/app.js', 'text/javascript'],
    ['/journey.html', 'text/html'],
    ['/journey/app.js', 'text/javascript'],
    ['/journey/fixture.js', 'text/javascript'],
    ['/journey/media.js', 'text/javascript'],
    ['/fixtures/bull-atlas.v1.json', 'application/json'],
    ['/fixtures/creative-work-v1/scenarios.json', 'application/json'],
    ['/fixtures/creative-work-v1/artifacts/teaser.webm', 'video/webm'],
    ['/fixtures/creative-work-v1/artifacts/teaser.vtt', 'text/vtt'],
    ['/contracts/index.js', 'text/javascript'],
    ['/contracts/world-contract.js', 'text/javascript'],
    ['/contracts/world-state.js', 'text/javascript'],
    ['/contracts/world-selectors.js', 'text/javascript'],
    ['/contracts/sha256.js', 'text/javascript'],
    ['/contracts/world-snapshot.schema.json', 'application/json'],
    ['/adapters/illustrative.js', 'text/javascript'],
    ['/assets/world.json', 'application/json'],
    ['/assets/model-parts.json', 'application/json'],
    [`/assets/${manifest.parts[0].file}`, 'application/octet-stream'],
    ['/assets/diagram-model.jpg', 'image/jpeg'],
  ]) {
    const result = await request(server, url, 'HEAD');
    assert.equal(result.status, 200, url);
    assert.ok(result.headers['content-type'].startsWith(type), url);
    assert.equal(result.body.length, 0, url);
    const info = await stat(new URL(`../web${url}`, import.meta.url));
    assert.equal(Number(result.headers['content-length']), info.size, url);
    assert.equal(result.headers['x-content-type-options'], 'nosniff');
    assert.equal(result.headers['cache-control'], 'no-store');
  }
});

test('native lifecycle fixture permits cached documents while assets and failures remain no-store', async t => {
  const ordinary = await listen(t);
  const lifecycle = await listen(t, { cacheableDocuments: true });
  for (const method of ['GET', 'HEAD']) {
    for (const url of ['/', '/journey.html', '/atlas.html']) {
      const [normal, cacheable] = await Promise.all([request(ordinary, url, method), request(lifecycle, url, method)]);
      assert.equal(normal.status, 200); assert.equal(cacheable.status, 200);
      assert.equal(normal.headers['cache-control'], 'no-store');
      assert.equal(cacheable.headers['cache-control'], 'private, max-age=0, must-revalidate');
      assert.deepEqual(cacheable.body, normal.body, 'The fixture changes only the document cache header');
      assert.equal(cacheable.headers['content-length'], normal.headers['content-length']);
    }
  }
  for (const [url, method, status] of [
    ['/journey/app.js', 'GET', 200],
    ['/fixtures/creative-work-v1/scenarios.json', 'HEAD', 200],
    ['/assets/diagram-model.jpg', 'HEAD', 200],
    ['/missing.html', 'GET', 404],
    ['/%2e%2e/index.html', 'GET', 403],
    ['/journey.html', 'POST', 405],
  ]) {
    const result = await request(lifecycle, url, method);
    assert.equal(result.status, status, url);
    assert.equal(result.headers['cache-control'], 'no-store', url);
  }
});

test('preview rejects traversal, malformed paths, directory listings and writes', async t => {
  const server = await listen(t);
  for (const url of ['/../package.json', '/%2e%2e/package.json', '/assets/../../package.json', '/.env']) {
    assert.equal((await request(server, url)).status, 403, url);
  }
  for (const url of ['/%zz', '/%00', '/%5c..%5cpackage.json']) {
    assert.equal((await request(server, url)).status, 400, url);
  }
  assert.equal((await request(server, '/assets/')).status, 404);
  assert.equal((await request(server, '/package.json')).status, 404);
  assert.equal((await request(server, '/missing')).status, 404);
  const write = await request(server, '/index.html', 'POST');
  assert.equal(write.status, 405);
  assert.equal(write.headers.allow, 'GET, HEAD');
});

test('a symlink cannot serve files outside the web root', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'observatory-preview-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'web');
  await mkdir(root);
  await writeFile(path.join(temp, 'private.txt'), 'not part of the web distribution');
  await symlink(path.join(temp, 'private.txt'), path.join(root, 'outside.txt'));
  const server = await listen(t, { root });
  const result = await request(server, '/outside.txt');
  assert.equal(result.status, 403);
  assert.doesNotMatch(result.body.toString(), /not part of/);
});

test('the runtime model loader reassembles the committed parts over HTTP', async t => {
  const { loadModelBuffer } = await import('../web/model-asset.js');
  const server = await listen(t);
  const manifest = JSON.parse(await readFile(new URL('../web/assets/model-parts.json', import.meta.url), 'utf8'));
  const buffer = await loadModelBuffer(`http://127.0.0.1:${server.address().port}/assets/model-parts.json`);
  assert.ok(buffer instanceof ArrayBuffer, 'Loader returns a GLTFLoader-compatible ArrayBuffer');
  assert.equal(buffer.byteLength, manifest.byteLength);
  assert.equal(createHash('sha256').update(new Uint8Array(buffer)).digest('hex'), manifest.sha256);
});

test('the runtime model loader rejects a same-length corrupted part', async t => {
  const { loadModelBuffer } = await import('../web/model-asset.js');
  const temp = await mkdtemp(path.join(tmpdir(), 'observatory-model-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  // A small valid GLB header/chunk fixture: integrity rejection happens before parsing.
  const json = '{"asset":{"version":"2.0"}}';
  const gltfJSON = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const bytes = Buffer.alloc(20 + gltfJSON.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(gltfJSON.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  gltfJSON.copy(bytes, 20);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await writeFile(path.join(temp, 'model-parts.json'), JSON.stringify({
    format: 'spawn-model-parts/v1', file: 'test.glb', byteLength: bytes.length, sha256,
    parts: [{ file: 'test.part-01.bin', byteLength: bytes.length, sha256 }],
  }));
  const corrupted = Buffer.from(bytes);
  corrupted[corrupted.length - 1] ^= 1;
  await writeFile(path.join(temp, 'test.part-01.bin'), corrupted);
  const server = await listen(t, { root: temp });
  await assert.rejects(
    loadModelBuffer(`http://127.0.0.1:${server.address().port}/model-parts.json`),
    /checksum|integrity|hash/i,
  );
});
