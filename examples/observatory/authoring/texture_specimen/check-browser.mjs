// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Actual browser qualification; retained manifests alone cannot satisfy this gate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer } from '../../scripts/serve.mjs';

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const output = process.env.OBSERVATORY_TEXTURE_OUTPUT ? path.resolve(process.env.OBSERVATORY_TEXTURE_OUTPUT)
  : await mkdtemp(path.join(os.tmpdir(), 'observatory-texture-browser-'));
if (process.env.OBSERVATORY_TEXTURE_OUTPUT) {
  const parent = await realpath(path.dirname(output)), resolved = path.join(parent, path.basename(output));
  const repository = await realpath(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' }).trim());
  assert.ok(resolved !== repository && !resolved.startsWith(`${repository}${path.sep}`), 'Browser evidence must be written outside the source repository');
  await mkdir(output); // Refuse every occupied destination, including an empty one.
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const dirty = () => Boolean(execFileSync('git', ['status', '--porcelain', '--', '.'], { cwd: root, encoding: 'utf8' }).trim());
const record = { format: 'observatory-texture-browser/v1', status: 'RUNNING', startedAt: new Date().toISOString(),
  sourceHead: head(), workingTreeChanged: dirty(), node: process.version,
  scope: 'Actual GLTFLoader / KTX2Loader decoding, GPU texture sampling and matched software-WebGL rendering of one isolated workshop specimen',
  productionApproved: false, installed: false, physicalDevice: false, hardwareGpu: false,
  deadlineMs: 15 * 60 * 1000, inputs: {}, cases: [], textureComparisons: [], modelComparisons: [], materialResponses: [],
  captures: [], pageErrors: [], consoleErrors: [], externalRequests: [], mutatingRequests: [] };
let server, browser, context, page, manifest, origin, frozen = false;
const save = () => writeFile(path.join(output, 'texture-browser.json'), `${JSON.stringify(record, null, 2)}\n`);
function finalize() {
  record.finishedAt = new Date().toISOString(); record.passed = record.cases.filter(c => c.status === 'PASS').length;
  record.failed = record.cases.filter(c => c.status === 'FAIL').length;
  record.status = record.browserStarted && !record.fatalError && !record.failed && frozen ? 'PASS' : 'FAIL';
}
const deadline = setTimeout(async () => {
  record.fatalError = 'The texture qualification exceeded its 15-minute limit'; finalize();
  try { await save(); } finally { console.error(record.fatalError); process.exit(1); }
}, record.deadlineMs);
async function pinFile(relative) { record.inputs[relative] = sha256(await readFile(path.join(root, relative))); }
async function pinTree(relative) {
  for (const entry of (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === '__pycache__') continue;
    const next = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await pinTree(next); else if (entry.isFile()) await pinFile(next);
  }
}
async function image(name, dataURL) {
  assert.ok(dataURL.startsWith('data:image/png;base64,'));
  const bytes = Buffer.from(dataURL.split(',')[1], 'base64'), relative = `${name}.png`;
  await writeFile(path.join(output, relative), bytes);
  record.captures.push({ path: relative, bytes: bytes.length, sha256: sha256(bytes) });
  return relative;
}
async function check(name, run) {
  const started = performance.now();
  try { const details = await run(); record.cases.push({ name, status: 'PASS', durationMs: Math.round(performance.now() - started), ...(details ? { details } : {}) }); console.log(`PASS ${name}`); }
  catch (error) { record.cases.push({ name, status: 'FAIL', durationMs: Math.round(performance.now() - started), error: String(error.stack || error).slice(0, 9000) }); console.error(`FAIL ${name}: ${error.message}`);
    if (page && !page.isClosed()) { try { const bytes = await page.screenshot({ fullPage: true }); const relative = `failure-${record.cases.length}.png`; await writeFile(path.join(output, relative), bytes); record.captures.push({ path: relative, bytes: bytes.length, sha256: sha256(bytes) }); } catch { /* Retain original failure. */ } }
  } finally { await save(); }
}
const state = () => page.evaluate(() => window.__textureSpecimen.getState());
function requireTextureError(metric, label) {
  const a = manifest.acceptance;
  assert.ok(metric.rgbRmse <= a.textureRgbRmseMax, `${label}: RGB RMSE ${metric.rgbRmse} > ${a.textureRgbRmseMax}`);
  assert.ok(metric.rgbMaxAbsolute <= a.textureRgbMaxAbsolute, `${label}: RGB maximum ${metric.rgbMaxAbsolute} > ${a.textureRgbMaxAbsolute}`);
  assert.ok(metric.alphaMae <= a.textureAlphaMaeMax, `${label}: alpha MAE ${metric.alphaMae} > ${a.textureAlphaMaeMax}`);
  assert.ok(metric.alphaMaxAbsolute <= a.textureAlphaMaxAbsolute, `${label}: alpha maximum ${metric.alphaMaxAbsolute} > ${a.textureAlphaMaxAbsolute}`);
}
async function invalidDocument(kind) {
  return page.evaluate(async kind => {
    const api = window.__textureSpecimen, m = api.getManifest(), base = new URL('/assets/texture-specimen-v1/', location.href), row = m.lods[0];
    const bytes = new Uint8Array(await (await fetch(new URL(row.variants.png.uri, base))).arrayBuffer());
    const sourceBytes = new Uint8Array(await (await fetch(new URL(row.source.uri, base))).arrayBuffer());
    const view = new DataView(bytes.buffer), jsonLength = view.getUint32(12, true);
    const document = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + jsonLength)));
    if (kind === 'external-image-reference') document.images[0].uri = 'https://example.invalid/texture.png';
    else if (kind === 'unsupported-image-format') document.images[0].mimeType = 'image/jpeg';
    else if (kind === 'out-of-range-texture-index') document.materials.find(mat => mat.normalTexture).normalTexture.index = 999;
    else throw new Error('Unknown document failure');
    const json = new TextEncoder().encode(JSON.stringify(document)), paddedLength = Math.ceil(json.length / 4) * 4;
    const binaryChunk = bytes.slice(20 + jsonLength), changed = new Uint8Array(20 + paddedLength + binaryChunk.length), changedView = new DataView(changed.buffer);
    changed.set(bytes.slice(0, 12)); changedView.setUint32(8, changed.length, true); changedView.setUint32(12, paddedLength, true); changedView.setUint32(16, 0x4e4f534a, true);
    changed.fill(32, 20, 20 + paddedLength); changed.set(json, 20); changed.set(binaryChunk, 20 + paddedLength);
    row.variants.png.bytes = changed.length; row.variants.png.sha256 = await api.sha256(changed);
    api.clear();
    try { await api.validateGLB(changed, m, 0, 'png', { sourceBytes }); return { rejected: false, mounted: api.getState().mounted }; }
    catch (error) { return { rejected: true, error: error.message, mounted: api.getState().mounted }; }
  }, kind);
}

try {
  for (const relative of ['authoring/texture_specimen', 'web/texture-specimen', 'web/assets/texture-specimen-v1', 'web/vendor']) await pinTree(relative);
  for (const relative of ['scripts/serve.mjs', 'package.json', 'package-lock.json', 'web/assets/catalog-v1/catalog.json']) await pinFile(relative);
  manifest = JSON.parse(await readFile(path.join(root, 'web/assets/texture-specimen-v1/specimen.json'), 'utf8'));
  for (const row of manifest.lods) await pinFile(path.posix.normalize(`web/assets/texture-specimen-v1/${row.source.uri}`));
  record.acceptance = manifest.acceptance; record.manifestSha256 = record.inputs['web/assets/texture-specimen-v1/specimen.json'];
  const configuredModule = process.env.OBSERVATORY_PLAYWRIGHT_MODULE;
  assert.ok(configuredModule && path.isAbsolute(configuredModule), 'OBSERVATORY_PLAYWRIGHT_MODULE must name an absolute reviewed module');
  const pkg = JSON.parse(await readFile(path.join(path.dirname(configuredModule), 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.62.1', 'Use the existing reviewed Playwright 1.62.1'); record.playwright = pkg.version;
  const { chromium } = await import(pathToFileURL(configuredModule).href);
  server = await createPreviewServer(); await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.OBSERVATORY_CHROMIUM_EXECUTABLE;
  record.browserArguments = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (executablePath) {
    assert.ok(path.isAbsolute(executablePath)); record.browserExecutableSha256 = sha256(await readFile(executablePath));
    if (process.env.OBSERVATORY_BROWSER_ACQUISITION) {
      assert.ok(path.isAbsolute(process.env.OBSERVATORY_BROWSER_ACQUISITION));
      record.browserAcquisition = JSON.parse(await readFile(process.env.OBSERVATORY_BROWSER_ACQUISITION, 'utf8'));
      assert.equal(record.browserAcquisition.executableSha256, record.browserExecutableSha256, 'Browser acquisition identity must match the actual executable');
    }
  }
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: record.browserArguments, timeout: 30_000 });
  record.browserStarted = true; record.browser = await browser.version();
  if (record.browserAcquisition) assert.equal(record.browser, record.browserAcquisition.version);
  context = await browser.newContext({ viewport: { width: 1120, height: 1160 }, deviceScaleFactor: 1 });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) { record.mutatingRequests.push({ method: request.method(), path: url.pathname }); return route.abort('blockedbyclient'); }
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    record.externalRequests.push({ method: request.method(), url: `${url.origin}${url.pathname}` }); return route.abort('blockedbyclient');
  });
  page = await context.newPage(); page.setDefaultTimeout(30_000);
  page.on('pageerror', error => record.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') record.consoleErrors.push(message.text().slice(0, 1500)); });
  await page.goto(`${origin}/texture-specimen/index.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.__textureSpecimen.ready);
  record.environment = (await state()).environment;

  await check('actual pinned renderer and software graphics environment', async () => {
    assert.equal(record.environment.three, '180'); assert.equal(record.environment.softwareWebGL, true);
    assert.equal(record.environment.hardwareGpuQualified, false); assert.equal(record.environment.physicalDeviceQualified, false);
    assert.match(record.environment.webglVersion, /WebGL 2/); assert.equal((await state()).status, 'ready');
    return record.environment;
  });
  for (const entry of manifest.textures) await check(`actual GPU decoding and sampled mip chain: ${entry.id}`, async () => {
    const comparison = await page.evaluate(id => window.__textureSpecimen.compareTexture(id), entry.id); record.textureComparisons.push(comparison);
    assert.equal(comparison.png.width, entry.width); assert.equal(comparison.ktx2.width, entry.width);
    assert.equal(comparison.ktx2.compressed, true); assert.equal(comparison.ktx2.explicitMipLevels, entry.mipLevels);
    assert.equal(comparison.png.generateMipmaps, true); assert.equal(comparison.png.levels, entry.mipLevels);
    requireTextureError(comparison.differences, entry.id);
    // Different mip filters are measured at every selected level. Original-pixel
    // codec tolerances apply at LOD0; minified model comparisons gate the display.
    for (const row of comparison.levels) assert.ok(Number.isFinite(row.differences.rgbRmse), `${entry.id} mip ${row.level} produced finite sampled pixels`);
    const mean = comparison.coarsestMip;
    for (let channel = 0; channel < 4; channel++) {
      const tolerance = manifest.acceptance.mipMeanMaxAbsolute;
      for (const variant of ['png', 'ktx2']) assert.ok(Math.abs(mean[variant][channel] - mean.expectedLinearLightMeanEncoded[channel]) <= tolerance,
        `${entry.id} ${variant} 1x1 mip channel ${channel} must preserve the source linear-light mean`);
    }
    if (entry.set === 'green' && ['baseColor', 'emissive'].includes(entry.role)) {
      for (const row of comparison.levels) for (const channels of [row.pngChannels, row.ktx2Channels]) {
        [76, 255, 169, 255].forEach((expected, channel) => {
          assert.ok(Math.abs(channels[channel].min - expected) <= manifest.acceptance.constantMipMaxAbsolute && Math.abs(channels[channel].max - expected) <= manifest.acceptance.constantMipMaxAbsolute,
            `${entry.id} mip ${row.level} must preserve the constant calibration color`);
        });
      }
    }
    return { format: comparison.ktx2.formatName, uploadBytes: comparison.ktx2.uploadBytes, differences: comparison.differences };
  });
  await check('sRGB green calibration and linear ORM / normal channels', async () => {
    const calibration = record.textureComparisons.find(x => x.id === 'green.baseColor').greenCalibration;
    const expected = [76, 255, 169]; expected.forEach((value, i) => assert.ok(Math.abs(calibration.encoded[i] - value) <= 1));
    const linearExpected = expected.map(value => { const v = value / 255; return Math.round((v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * 255); });
    linearExpected.forEach((value, i) => { assert.ok(Math.abs(calibration.linear[i] - value) <= 1); assert.ok(Math.abs(calibration.ktx2Linear[i] - value) <= 2); });
    for (const comparison of record.textureComparisons.filter(x => ['normal', 'orm'].includes(x.role))) {
      assert.equal(comparison.png.colorSpace, ''); assert.equal(comparison.ktx2.colorSpace, '');
      if (comparison.role === 'normal') assert.ok(comparison.ktx2Channels[2].mean > 200, 'Normal blue channel points toward +Z');
    }
    const orm = record.textureComparisons.find(x => x.id === 'copper.orm');
    assert.ok(orm.ktx2Channels[2].mean > 220, 'Copper metallic B is high'); assert.ok(orm.ktx2Channels[1].mean < 130, 'Copper roughness G is below 0.51');
    assert.ok(orm.ktx2Channels[0].mean > 220, 'Copper occlusion R is independently populated');
    return calibration;
  });
  for (const row of manifest.lods) for (const distance of manifest.acceptance.distances) await check(`matched model render: LOD ${row.level}, distance ${distance}`, async () => {
    const comparison = await page.evaluate(({ lod, distance }) => window.__textureSpecimen.compare(lod, distance), { lod: row.level, distance });
    const captures = comparison.captures; delete comparison.captures;
    comparison.captures = { png: await image(`lod${row.level}-distance${distance}-png`, captures.png), ktx2: await image(`lod${row.level}-distance${distance}-ktx2`, captures.ktx2) };
    record.modelComparisons.push(comparison);
    assert.equal(comparison.png.geometryPreserved, true); assert.equal(comparison.ktx2.geometryPreserved, true);
    assert.equal(comparison.png.triangles, comparison.ktx2.triangles); assert.ok(comparison.png.triangles > 0);
    assert.equal(comparison.png.drawCalls, comparison.ktx2.drawCalls); assert.deepEqual(comparison.png.bounds, comparison.ktx2.bounds);
    assert.ok(comparison.foregroundFraction >= manifest.acceptance.renderForegroundFractionMin, 'The model must occupy measured image pixels');
    assert.ok(comparison.differences.rgbRmse <= manifest.acceptance.renderRgbRmseMax, `Rendered RGB RMSE ${comparison.differences.rgbRmse}`);
    assert.ok(comparison.differences.rgbMaxAbsolute <= manifest.acceptance.renderRgbMaxAbsolute, `Rendered maximum ${comparison.differences.rgbMaxAbsolute}`);
    return { differences: comparison.differences, triangles: comparison.png.triangles, foregroundFraction: comparison.foregroundFraction, captures: comparison.captures };
  });
  await check('three LOD geometry levels reduce rendered triangles without changing bounds', async () => {
    const rows = record.modelComparisons.filter(x => x.distance.multiplier === 1).sort((a, b) => a.lod - b.lod);
    assert.equal(rows.length, 3); assert.ok(rows[0].png.triangles > rows[1].png.triangles && rows[1].png.triangles > rows[2].png.triangles);
    assert.deepEqual(rows[0].png.bounds, rows[1].png.bounds); assert.deepEqual(rows[1].png.bounds, rows[2].png.bounds);
    return rows.map(row => ({ lod: row.lod, triangles: row.png.triangles, pngBytes: row.png.glbBytes, ktx2Bytes: row.ktx2.glbBytes, drawCalls: row.png.drawCalls, ktx2LoadMs: row.ktx2.loadAndFirstRenderMs }));
  });
  for (const variant of ['png', 'ktx2']) await check(`actual normal, ORM, emissive and alpha material response: ${variant}`, async () => {
    const response = await page.evaluate(variant => window.__textureSpecimen.materialResponse(variant), variant); record.materialResponses.push(response);
    assert.equal(response.effects.length, 6); assert.equal(response.copperNonemissive, true); assert.equal(response.workshopOpaque, true);
    return response;
  });
  const first = manifest.textures[0];
  for (const mode of ['missing', 'truncated']) await check(`${mode} texture blocks publication and clears the mounted model`, async () => {
    const pattern = `**/assets/texture-specimen-v1/${first.ktx2.uri}`;
    const original = await readFile(path.join(root, 'web/assets/texture-specimen-v1', first.ktx2.uri));
    await context.route(pattern, route => mode === 'missing' ? route.fulfill({ status: 404, body: 'deliberate qualification failure' })
      : route.fulfill({ status: 200, contentType: 'image/ktx2', body: original.subarray(0, 140) }));
    try {
      const result = await page.evaluate(async () => { try { await window.__textureSpecimen.load(0, 'ktx2'); return { rejected: false }; } catch (error) { return { rejected: true, error: error.message, state: window.__textureSpecimen.getState() }; } });
      assert.equal(result.rejected, true); assert.equal(result.state.status, 'error'); assert.equal(result.state.mounted, null); return { error: result.error, modelExposed: false };
    } finally { await context.unroute(pattern); }
  });
  for (const kind of ['external-image-reference', 'unsupported-image-format', 'out-of-range-texture-index']) await check(`browser profile rejects ${kind}`, async () => {
    const result = await invalidDocument(kind); assert.equal(result.rejected, true); assert.equal(result.mounted, null); return result;
  });
  for (const kind of ['truncated-payload', 'unsupported-container']) await check(`actual KTX2 decoder rejects ${kind}`, async () => {
    const result = await page.evaluate(kind => window.__textureSpecimen.decodeFailure(kind), kind); assert.equal(result.rejected, true); return result;
  });
  await check('valid compressed specimen reloads after all failure cases', async () => {
    const result = await page.evaluate(() => window.__textureSpecimen.load(0, 'ktx2'));
    assert.equal((await state()).status, 'ready'); assert.equal(result.textures.length, 14);
    const bytes = await page.screenshot({ fullPage: true }); await writeFile(path.join(output, 'specimen-page.png'), bytes);
    record.captures.push({ path: 'specimen-page.png', bytes: bytes.length, sha256: sha256(bytes) }); return { mounted: true, lod: result.lod, variant: result.variant };
  });
  await check('qualification source bytes and runtime remain unchanged', async () => {
    assert.equal(head(), record.sourceHead);
    for (const [relative, hash] of Object.entries(record.inputs)) assert.equal(sha256(await readFile(path.join(root, relative))), hash, relative);
    assert.equal(record.pageErrors.length, 0); assert.equal(record.externalRequests.length, 0); assert.equal(record.mutatingRequests.length, 0);
    assert.equal(record.consoleErrors.filter(message => /shader error|VALIDATE_STATUS|GL_INVALID|GL_OUT_OF_MEMORY/i.test(message)).length, 0, 'No shader or GPU upload errors');
    frozen = true; return { inputCount: Object.keys(record.inputs).length, sourceHead: record.sourceHead, workingTreeChanged: record.workingTreeChanged };
  });
} catch (error) { record.fatalError = String(error.stack || error).slice(0, 10000); console.error(record.fatalError); }
finally {
  clearTimeout(deadline);
  try { await context?.close(); } catch { /* Keep original error. */ }
  try { await browser?.close(); } catch { /* Keep original error. */ }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  finalize(); await save(); console.log(`${record.status}: ${record.passed} passing groups, ${record.failed} failures. Evidence: ${output}`);
  if (record.status !== 'PASS') process.exitCode = 1;
}
