// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Actual Chromium qualification. Failures and unavailable WebGL remain failures.
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer } from './serve.mjs';
import { checkReferencePackage, readWebFile } from './check-reference-package.mjs';
import { CAMERA_VIEWS, sha256Hex } from '../web/reference/integrity.js';
import { resolveBrowserPresentation } from '../web/reference/browser-presentation.js';

const root = fileURLToPath(new URL('../', import.meta.url)), web = path.join(root, 'web');
const output = process.env.OBSERVATORY_REFERENCE_OUTPUT ? path.resolve(process.env.OBSERVATORY_REFERENCE_OUTPUT) : await mkdtemp(path.join(os.tmpdir(), 'observatory-reference-browser-'));
await mkdir(output, { recursive: true });
const record = { format: 'spawn-reference-browser-qualification/v1', status: 'RUNNING', startedAt: new Date().toISOString(),
  source: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  workingTreeChanged: Boolean(execFileSync('git', ['status', '--porcelain', '--', '.'], { cwd: root, encoding: 'utf8' }).trim()),
  scope: 'Actual headless Chromium, software WebGL, fixed exported-geometry cameras, viewport emulation and synthetic integrity failures',
  physicalDevice: false, hardwareGPU: false, formalAccessibilityConformance: false, nativeSources: false, productionApproved: false, installed: false,
  cases: [], screenshots: [], gpuWaits: [], captureTimings: [], cleanupErrors: [], pageErrors: [], externalRequests: [], browserStarted: false };
const contexts = [], servers = [];
let browser, origin, cacheOrigin, expected, scene, manifest, proofRecord, browserRecord, activePage;
const decodeJSON = data => JSON.parse(new TextDecoder().decode(data));
const state = page => page.evaluate(() => window.spawnReference.getState());
const stats = page => page.evaluate(() => window.spawnReference.getStats());
function near(actual, wanted, label) { assert.equal(actual.length, wanted.length, label); assert.ok(actual.every((v, i) => Number.isFinite(v) && Math.abs(v - wanted[i]) <= 1e-6), `${label}: ${JSON.stringify(actual)} versus ${JSON.stringify(wanted)}`); }
function assertTransmissionFilter(rendering) {
  const filter = rendering.transmissionFilter;
  assert.equal(filter?.policy, 'authored-thin-glass-trilinear-existing-lod-v1');
  assert.equal(filter.eligibleMaterials, 2, 'Only the two eligible GRAIN/kit authored glass clones receive the filter');
  assert.ok(Number.isInteger(filter.compiledMaterials) && filter.compiledMaterials > 0 && filter.compiledMaterials <= filter.eligibleMaterials,
    'An eligible authored glass material must compile the scoped transmission filter');
  assert.ok(filter.compiledShaders >= filter.compiledMaterials, 'Unique compiled material count is bounded by actual compile calls');
}
function assertAuthoredGlassFrame(frame) {
  const rendering = frame.rendering;
  assertTransmissionFilter(rendering);
  assert.equal(rendering.transmissionResolutionScale, 1, 'Clear glazing uses a full-resolution transmission buffer');
  near(rendering.drawingBufferSize, [frame.canvas.width, frame.canvas.height], `${frame.view} physical drawing buffer`);
  const [x, y, width, height] = rendering.viewport;
  assert.ok([x, y, width, height].every(Number.isInteger) && x >= 0 && y >= 0 && width > 0 && height > 0,
    `${frame.view} has an actual physical-pixel viewport`);
  assert.ok(x + width <= frame.canvas.width + 1 && y + height <= frame.canvas.height + 1,
    'The observed viewport remains within the drawing buffer, including pixel rounding');
  assert.equal(rendering.authoredGlassMaterials.length, 2, 'GRAIN and kit retain their two unique authored glass material clones');
  const grain = rendering.authoredGlassMaterials.find(material => material.assetIds.includes('grain'));
  assert.ok(grain?.renderedInCurrentFrame, `${frame.view} GRAIN glass must actually draw in this frame`);
  assert.equal(grain.lastDraw.frame, frame.frameCount);
  assert.equal(grain.lastDraw.view, frame.view);
  near(grain.lastDraw.viewport, rendering.viewport, `${frame.view} glass draw viewport`);
  near(grain.lastDraw.drawingBufferSize, rendering.drawingBufferSize, `${frame.view} glass drawing buffer`);
  near(grain.lastDraw.uniforms.transmissionSamplerSize, [width, height], `${frame.view} actual transmission target dimensions`);
  for (const [property, expected] of Object.entries({ roughness: .035, transmission: 1, ior: 1.46, thickness: 0 })) {
    near([grain[property]], [expected], `${frame.view} loaded glass ${property}`);
    near([grain.lastDraw.uniforms[property]], [grain[property]], `${frame.view} uploaded glass ${property}`);
  }
}
function assertSharedArt(frame) {
  const source = scene.artComposition, art = frame.art;
  assert.equal(source?.format, 'spawn-reference-art/v1', 'The canonical scene must declare the shared art composition');
  assert.equal(art?.policy, 'grain-shared-art-r6/v1');
  const roofs = source.roofs.map(row => ({ instanceId: row.instanceId, treatment: row.treatment, meshCount: row.boxes.length }));
  assert.equal(roofs.length, 4, 'Exactly four authored roof instances receive additions');
  assert.deepEqual(art.roofs.map(({ instanceId, treatment, meshCount }) => ({ instanceId, treatment, meshCount })), roofs);
  assert.ok(art.roofs.every(row => Number.isFinite(row.maximumPositionError) && row.maximumPositionError <= 1e-5),
    'The actual roof meshes retain the shared source positions');
  assert.equal(art.fittings.count, source.fittings.length);
  assert.equal(art.fittings.count, 54, 'The original thirty work routes have fifty-four unique socket anchors');
  assert.equal(art.fittings.visibleCount, frame.layers.work ? source.fittings.length : 0);
  assert.ok(Number.isFinite(art.fittings.maximumPositionError) && art.fittings.maximumPositionError <= 1e-5,
    'Actual terminal meshes must be seated on the declared route/socket anchors');
  assert.equal(art.fittings.anchors.length, source.fittings.length);
  for (let index = 0; index < source.fittings.length; index++) {
    const expected = source.fittings[index], actual = art.fittings.anchors[index];
    assert.equal(actual.instanceId, expected.attachment.instanceId); assert.equal(actual.socket, expected.attachment.socket);
    near(actual.position, expected.point, `fitting ${index} world anchor`);
    near(actual.outward, expected.outward, `fitting ${index} mount direction`);
    assert.equal(actual.branches.length, expected.branches?.length ?? 0);
    for (const [j, branch] of actual.branches.entries()) {
      const expectedBranch = expected.branches[j];
      assert.equal(branch.routeId, expectedBranch.routeId);
      near(branch.position, expected.point, `${branch.routeId} junction anchor`);
      near(branch.outward, expectedBranch.outward, `${branch.routeId} junction branch direction`);
      assert.equal(branch.visible, frame.layers.work);
      assert.equal(branch.segments, 2);
    }
  }
  assert.deepEqual(art.materialScopeViolations, [], 'Mint substitutions cannot reach master or unrelated source materials');
  assert.ok(art.untouchedMaterialCount > 0, 'The rest of the source material assignments must be preserved');
  assert.ok(art.diffuserMaterials.length > 0, 'Authored mint fixture clones must be present in the actual renderer');
  for (const material of art.diffuserMaterials) {
    assert.ok(material.assetIds.length > 0 && material.assetIds.every(id => source.fixturePolicy.assetIds.includes(id)));
    assert.ok(source.fixturePolicy.materialNames.includes(material.sourceName));
    assert.equal(material.type, 'MeshBasicMaterial'); assert.equal(material.toneMapped, false);
    assert.equal(material.color.replace(/^#/, '').toLowerCase(), '4cffa9');
    if (material.renderedInCurrentFrame) {
      assert.equal(material.lastDraw.frame, frame.frameCount); assert.equal(material.lastDraw.view, frame.view);
      assert.equal(material.lastDraw.type, 'MeshBasicMaterial'); assert.equal(material.lastDraw.toneMapped, false);
      assert.equal(material.lastDraw.color.replace(/^#/, '').toLowerCase(), '4cffa9', 'The actual mint draw keeps the canonical color');
    }
  }
  assert.equal(art.practicalLights.length, scene.lights.length);
  for (const original of scene.lights) {
    const actual = art.practicalLights.find(light => light.id === original.id);
    assert.ok(actual, `Original practical light ${original.id} remains present`);
    assert.equal(actual.color.toLowerCase(), original.color.toLowerCase(), 'Practical spill keeps its original source color');
    near([actual.intensity], [original.intensity * source.fixturePolicy.pointIntensityScale], `${original.id} actual scaled intensity`);
  }
  return art;
}
async function check(name, run) {
  const start = Date.now(), firstContext = contexts.length, previousPage = activePage;
  try { const evidence = await run(); record.cases.push({ name, status: 'PASS', durationMs: Date.now() - start, evidence }); console.log(`PASS ${name}`); }
  catch (error) { record.cases.push({ name, status: 'FAIL', durationMs: Date.now() - start, error: String(error.stack || error) }); console.error(`FAIL ${name}: ${error.message}`); if (activePage && !activePage.isClosed()) try { await screenshot(activePage, `failure-${record.cases.length}`); } catch { /* Retain original failure. */ } }
  finally {
    // Preserve the diagnostic above before releasing contexts from a failed case.
    for (const ctx of contexts.slice(firstContext)) try { await ctx.close(); } catch (error) { record.cleanupErrors.push({ case: name, error: String(error.message || error) }); }
    activePage = previousPage && !previousPage.isClosed() ? previousPage : undefined;
  }
}
async function context(options = {}) {
  const value = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options }); contexts.push(value);
  value.on('page', page => page.on('pageerror', error => record.pageErrors.push(String(error.message))));
  value.on('request', request => {
    const url = new URL(request.url()); if (![origin, cacheOrigin].includes(url.origin) && !['data:', 'blob:'].includes(url.protocol)) record.externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
  }); return value;
}
async function open(ctx, query = '', base = origin) {
  const page = await ctx.newPage(); activePage = page; page.setDefaultTimeout(25000);
  await page.goto(`${base}/reference.html${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => ['ready', 'error'].includes(window.spawnReference?.getState().status), null, { timeout: 90000 });
  assert.equal((await state(page)).status, 'ready'); return page;
}
function remaining(deadline) {
  const value = deadline - Date.now();
  assert.ok(value > 0, 'The shared 90000ms render/GPU readiness deadline expired'); return value;
}
async function rendered(page, view, after = -1, deadline = Date.now() + 90000) {
  const started = Date.now(), entry = { view, after, deadlineMs: 90000, status: 'RUNNING' }; record.gpuWaits.push(entry);
  let timer, gpuStarted;
  try {
    await page.waitForFunction(({ view, after }) => {
      const state = window.spawnReference?.getState(), stats = window.spawnReference?.getStats();
      const host = document.getElementById('reference-world');
      return state?.status === 'ready' && state.renderer === '3d' && stats?.frame?.view === view && stats.renderCount > after && stats.canvasCount === 1 && host?.dataset.ready === 'true' && host.dataset.camera === view;
    }, { view, after }, { timeout: remaining(deadline) });
    entry.jsReadyMs = Date.now() - started; gpuStarted = Date.now();
    const timeoutMs = remaining(deadline);
    const completion = page.evaluate(async ({ view, timeoutMs }) => {
      const started = performance.now(), deadline = started + timeoutMs;
      const host = document.getElementById('reference-world'), canvas = host?.querySelector('canvas');
      if (!canvas || canvas.getBoundingClientRect().width <= 0 || canvas.getBoundingClientRect().height <= 0) throw new Error('GPU readiness requires the existing visible scene canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl || typeof gl.fenceSync !== 'function') throw new Error('GPU readiness requires the existing WebGL2 context');
      const snapshot = () => {
        if (gl.isContextLost()) throw new Error('WebGL context lost while waiting for GPU completion');
        const state = window.spawnReference.getState(), stats = window.spawnReference.getStats();
        if (!canvas.isConnected || host.querySelector('canvas') !== canvas || stats.canvasCount !== 1 || state.status !== 'ready' || state.renderer !== '3d' || state.view !== view || stats.frame?.view !== view || host.dataset.ready !== 'true' || host.dataset.camera !== view) throw new Error('The qualified visible frame changed while waiting for GPU completion');
        return { view, mode: state.mode, renderInputDigest: state.renderInputDigest, browserInputDigest: state.browserInputDigest, cameraDigest: state.cameraDigest,
          frameCount: stats.renderCount, canvas: { width: canvas.width, height: canvas.height }, camera: stats.frame.camera, layers: stats.frame.layers };
      };
      let sync, identity, signature, fences = 0;
      try {
        while (true) {
          if (performance.now() >= deadline) throw new Error('GPU completion exceeded the shared render-ready deadline');
          const current = snapshot(), currentSignature = JSON.stringify(current);
          if (currentSignature !== signature) {
            if (sync) gl.deleteSync(sync);
            identity = current; signature = currentSignature;
            sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); fences++;
            if (!sync) throw new Error('WebGL failed to create the frame completion fence');
            gl.flush();
          }
          const result = gl.clientWaitSync(sync, 0, 0);
          if (result === gl.WAIT_FAILED) throw new Error('WebGL frame completion fence returned WAIT_FAILED');
          if (result === gl.ALREADY_SIGNALED || result === gl.CONDITION_SATISFIED) {
            const latest = snapshot();
            if (JSON.stringify(latest) === signature) return { durationMs: performance.now() - started, fences, frame: identity };
            continue;
          }
          if (result !== gl.TIMEOUT_EXPIRED) throw new Error('WebGL frame completion fence returned an unknown status');
          await new Promise(resolve => setTimeout(resolve, 16));
        }
      } finally { if (sync) gl.deleteSync(sync); }
    }, { view, timeoutMs });
    // page.evaluate has no default operation timeout. The Node deadline also
    // bounds a blocked renderer, independently of the cooperative browser poll.
    const completed = await Promise.race([completion, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The shared 90000ms render/GPU readiness deadline expired')), remaining(deadline)); })]);
    entry.status = 'PASS'; entry.gpuWaitMs = completed.durationMs; entry.fences = completed.fences; entry.frame = completed.frame;
    console.log(`GPU_READY ${view} frame=${completed.frame.frameCount} waitMs=${Math.round(completed.durationMs)} fences=${completed.fences}`);
  } catch (error) {
    entry.status = 'FAIL'; entry.error = String(error.message || error); entry.gpuWaitMs = gpuStarted ? Date.now() - gpuStarted : null; throw error;
  } finally { clearTimeout(timer); entry.totalMs = Date.now() - started; }
}
async function imagesReady(page, view = null) {
  const expectedView = view || (await state(page)).view;
  await page.waitForFunction(view => window.spawnReference?.getState().status === 'ready' && window.spawnReference.getState().view === view && ['reference-image', 'candidate-image'].every(id => { const image = document.getElementById(id); return image.complete && image.naturalWidth > 0; }), expectedView);
}
async function chooseView(page, view) {
  const before = (await stats(page)).renderCount; await page.locator(`button[data-view="${view}"]`).click();
  await page.waitForFunction(view => window.spawnReference.getState().status === 'ready' && window.spawnReference.getState().view === view, view);
  if ((await state(page)).renderer === '3d') await rendered(page, view, before); else await imagesReady(page, view);
  assert.equal((await state(page)).cameraDigest, expected.cameraDigests[view]);
  assert.equal(await page.locator(`button[data-view="${view}"]`).getAttribute('aria-pressed'), 'true');
}
async function chooseMode(page, mode) {
  const current = await state(page), before = (await stats(page)).renderCount;
  const changed = current.mode !== mode;
  if (changed) await page.locator(`button[data-mode="${mode}"]`).click();
  const deadline = Date.now() + 90000;
  await page.waitForFunction(mode => { const state = window.spawnReference?.getState(); return state?.status === 'ready' && state.mode === mode; }, mode, { timeout: remaining(deadline) });
  const selected = await state(page);
  if (selected.renderer === '3d' && mode !== 'reference') await rendered(page, selected.view, changed ? before : -1, deadline);
  else await page.waitForFunction(() => ['reference-image', 'candidate-image'].every(id => { const image = document.getElementById(id); return image.complete && image.naturalWidth > 0; }), null, { timeout: Math.min(25000, remaining(deadline)) });
  assert.equal((await state(page)).mode, mode);
}
async function screenshot(page, name) {
  const file = `${name}.png`, target = path.join(output, file), started = Date.now();
  const timing = { name, timeoutMs: 25000, status: 'RUNNING' }; record.captureTimings.push(timing);
  console.log(`CAPTURE_START ${name} timeoutMs=25000`);
  try { await page.screenshot({ path: target, fullPage: true, timeout: 25000 }); timing.status = 'PASS'; }
  catch (error) { timing.status = 'FAIL'; timing.error = String(error.message || error); throw error; }
  finally { timing.durationMs = Date.now() - started; console.log(`CAPTURE_${timing.status} ${name} durationMs=${timing.durationMs}`); }
  const payload = await readFile(target); record.screenshots.push({ file, bytes: payload.length, sha256: await sha256Hex(payload), viewport: page.viewportSize(), state: await state(page), frame: (await stats(page)).frame });
}
async function assertIdentity(page) {
  const value = await state(page); assert.equal(value.renderInputDigest, expected.renderInputDigest); assert.equal(value.browserInputDigest, expected.browserInputDigest);
  assert.equal(value.productionApproved, false); assert.equal(value.installed, false);
  assert.equal(value.entrySourceVerified, true); assert.equal(value.hostDocumentVerified, false);
  const labels = { pending: 'Visual acceptance pending', 'changes-requested': 'Visual changes requested', accepted: 'Recorded visual review accepted' };
  assert.equal(await page.locator('#approval-status').innerText(), labels[expected.visualStatus]);
}
async function assertActiveImages(page, view) {
  await imagesReady(page, view);
  const proof = proofRecord.images.find(row => row.view === view), reference = manifest.files.find(row => row.role === (view === 'world' ? 'ref-world' : 'ref-room'));
  const actual = await page.evaluate(async () => {
    const result = {};
    for (const id of ['candidate-image', 'reference-image']) {
      const image = document.getElementById(id), data = await (await fetch(image.currentSrc || image.src)).arrayBuffer();
      result[id] = { bytes: data.byteLength, sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), x => x.toString(16).padStart(2, '0')).join(''), width: image.naturalWidth, height: image.naturalHeight };
    } return result;
  });
  for (const [id, row] of [['candidate-image', proof], ['reference-image', reference]]) { assert.equal(actual[id].bytes, row.bytes); assert.equal(actual[id].sha256, row.sha256, `${view} active ${id} bytes`); }
  return actual;
}
try {
  expected = await checkReferencePackage(web); record.package = expected;
  manifest = decodeJSON(await readWebFile(web, 'reference/asset-manifest.json')); scene = decodeJSON(await readWebFile(web, 'reference/scene-r3.json')); proofRecord = decodeJSON(await readWebFile(web, 'reference/review-images.json')); browserRecord = decodeJSON(await readWebFile(web, 'reference/browser-inputs.json'));
  for (const cacheableDocuments of [false, true]) {
    const server = await createPreviewServer({ root: web, cacheableDocuments }); servers.push(server);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const url = `http://127.0.0.1:${server.address().port}`; if (cacheableDocuments) cacheOrigin = url; else origin = url;
  }
  const headers = await Promise.all([origin, cacheOrigin].map(async base => (await fetch(`${base}/reference.html`, { method: 'HEAD' })).headers.get('cache-control')));
  assert.deepEqual(headers, ['no-store', 'private, max-age=0, must-revalidate']);
  record.lifecycleFixture = { defaultDocument: headers[0], cachedDocument: headers[1], actualTrustedEventsRequired: true, productionHostHeadersQualified: false };
  assert.ok(process.env.OBSERVATORY_PLAYWRIGHT_MODULE, 'Set OBSERVATORY_PLAYWRIGHT_MODULE to the pinned Playwright 1.62.1 index.mjs');
  const { chromium } = await import(pathToFileURL(path.resolve(process.env.OBSERVATORY_PLAYWRIGHT_MODULE)).href);
  browser = await chromium.launch({ headless: true, channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'],
    ...(process.env.OBSERVATORY_CHROMIUM_EXECUTABLE ? { executablePath: process.env.OBSERVATORY_CHROMIUM_EXECUTABLE } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], timeout: 30000 });
  record.browserStarted = true; record.browser = await browser.version(); record.node = process.version;
  const desktop = await context(), page = await open(desktop); activePage = page;

  await check('actual WebGL mounts the exact scene and preserved masters', async () => {
    await rendered(page, 'world'); await assertIdentity(page);
    const value = await stats(page); assert.equal(value.instanceCount, scene.instances.length);
    assert.deepEqual([...value.assetIds].sort(), [...new Set(scene.instances.map(instance => instance.assetId))].sort());
    assert.ok(value.verifiedAssetIds.includes('masters'));
    assert.ok(value.frame.rendering.optimizedMaterials > 0, 'Authored PBR material clones use the practical-light guard');
    assert.ok(value.frame.rendering.compiledShaders > 0, 'The guarded shader must compile in the actual WebGL renderer');
    assert.equal(value.frame.rendering.transmissiveMeshes, 56, 'The 37 authored and 19 preserved master glass meshes retain physical transmission');
    assert.equal(value.frame.rendering.transmissionResolutionScale, 1, 'Clear glazing uses a full-resolution transmission buffer');
    assertTransmissionFilter(value.frame.rendering);
    assert.deepEqual([...value.frame.lighting.pointLights].sort(), scene.lights.map(light => light.id).sort(), 'Only scene-declared practical lights illuminate the comparison');
    assert.equal(value.frame.lighting.excludedAssetLights, 37, 'The preserved master placements retain but disable their 37 unbounded green fixture lights');
    assert.equal(value.frame.routes.routeCount, scene.routes.length);
    assert.equal(value.frame.routes.pointCount, scene.routes.reduce((sum, route) => sum + route.points.length, 0));
    assert.ok(value.frame.routes.maxCenterError < 1e-4, 'Rendered route ring centers must retain the exact declared polyline samples');
    const gl = await page.locator('#reference-world canvas').evaluate(canvas => { const gl = canvas.getContext('webgl2') || canvas.getContext('webgl'); const ext = gl?.getExtension('WEBGL_debug_renderer_info'); return gl ? { version: gl.getParameter(gl.VERSION), renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) } : null; });
    assert.ok(gl); record.softwareWebGL = gl; return value;
  });
  await check('actual shared art retains supported roofs, route fittings and scoped mint fixtures', async () => {
    await rendered(page, 'world');
    const frame = (await stats(page)).frame, art = assertSharedArt(frame);
    assert.ok(art.diffuserMaterials.some(material => material.renderedInCurrentFrame
      && material.lastDraw?.frame === frame.frameCount && material.lastDraw?.view === frame.view),
    'At least one eligible mint fixture must actually draw in the current World frame');
    return art;
  });
  await check('all four fixed cameras render exact transforms and retain their bindings', async () => {
    await chooseMode(page, 'candidate'); const result = [];
    for (const view of CAMERA_VIEWS) {
      await chooseView(page, view); const value = await stats(page);
      assertSharedArt(value.frame);
      near(value.frame.camera.position, scene.cameras[view].position, `${view} position`); near(value.frame.camera.target, scene.cameras[view].target, `${view} target`);
      const base = scene.lighting, override = scene.cameras[view].lighting || {};
      const sourceLighting = { ...base, ...override, key: { ...base.key, ...override.key }, fill: { ...base.fill, ...override.fill } };
      const presentation = resolveBrowserPresentation(view, sourceLighting), lighting = presentation.lighting;
      assert.equal(value.frame.lighting.shadows, true, `${view} keeps architectural shadows`);
      assert.equal(value.frame.lighting.environment, true, `${view} keeps verified reflections`);
      assert.equal(value.frame.lighting.shadowMapSize, lighting.key.shadow.mapSize);
      assert.equal(value.frame.lighting.shadowExtent, lighting.key.shadow.extent);
      assert.equal(value.frame.lighting.environmentIntensity, lighting.environment.intensity);
      assert.equal(value.frame.lighting.keyIntensity, lighting.key.intensity);
      assert.equal(value.frame.lighting.fillIntensity, lighting.fill.intensity);
      assert.equal(value.frame.lighting.ambientIntensity, typeof lighting.ambient === 'number' ? lighting.ambient : lighting.ambient.intensity);
      assert.equal(value.frame.lighting.exposure, lighting.exposure);
      assert.equal(value.frame.lighting.fogDensity, lighting.fogDensity);
      assert.equal(value.frame.lighting.fogColor, lighting.fogDensity > 0 ? lighting.fogColor.toLowerCase() : null);
      assert.equal(value.frame.presentation.id, presentation.id);
      assert.equal(value.frame.presentation.toneMapping, presentation.toneMapping);
      assert.equal(value.frame.presentation.background, presentation.atmosphere ? 'world-space-atmosphere' : 'source-color');
      assert.deepEqual(value.frame.presentation.atmosphere, presentation.atmosphere);
      const workRoutes = scene.routes.filter(route => (route.kind || 'work') === 'work').length;
      assert.equal(value.frame.presentation.workGlow.routes, workRoutes);
      assert.equal(value.frame.presentation.workGlow.enabled, presentation.workGlow.enabled);
      assert.equal(value.frame.presentation.workGlow.widthPixels, presentation.workGlow.widthPixels);
      assert.equal(value.frame.presentation.workGlow.opacity, presentation.workGlow.opacity);
      assert.equal(value.frame.presentation.workGlow.visibleRoutes, presentation.workGlow.enabled ? workRoutes : 0);
      if (view === 'room' || view === 'neutral') assertAuthoredGlassFrame(value.frame);
      assert.equal(value.frame.camera.fov, scene.cameras[view].fov); await screenshot(page, `reference-3d-${view}`); result.push(value.frame);
    }
    assert.equal(result[0].rendering.shadowConfigurations, result[1].rendering.shadowConfigurations, 'World and Room reuse their identical static directional shadow map');
    assert.ok(result[2].rendering.shadowConfigurations > result[1].rendering.shadowConfigurations, 'Interior refreshes its distinct architectural shadow projection');
    assert.ok(result[3].rendering.shadowConfigurations > result[2].rendering.shadowConfigurations, 'Neutral refreshes its distinct architectural shadow projection');
    return result;
  });
  await check('desktop candidate stage centers the constrained fixed-aspect frame', async () => {
    const current = await state(page), view = current.view;
    assert.equal(current.mode, 'candidate'); await rendered(page, view);
    const layout = await page.evaluate(() => {
      const pane = document.getElementById('candidate-pane'), stage = document.getElementById('candidate-stage');
      const frame = pane.getBoundingClientRect(), image = stage.getBoundingClientRect();
      const canvas = stage.querySelector('canvas').getBoundingClientRect(), style = getComputedStyle(pane);
      const left = frame.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      const right = frame.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
      return { availableWidth: right - left, leftSpace: image.left - left, rightSpace: right - image.right,
        stage: { width: image.width, height: image.height }, canvas: { width: canvas.width, height: canvas.height, center: canvas.left + canvas.width / 2 },
        paneCenter: (left + right) / 2 };
    });
    assert.ok(layout.availableWidth - layout.stage.width > 20, 'The desktop fixture must exercise a height-constrained stage with horizontal free space');
    assert.ok(layout.leftSpace >= 0 && layout.rightSpace >= 0, 'The candidate stage must stay inside its frame');
    assert.ok(Math.abs(layout.leftSpace - layout.rightSpace) <= 1, `Candidate margins must be centered: ${JSON.stringify(layout)}`);
    assert.ok(Math.abs(layout.stage.width / layout.stage.height - 16 / 9) < 0.001, 'Centering must preserve the constrained 16:9 stage');
    assert.ok(Math.abs(layout.canvas.center - layout.paneCenter) <= 1, 'The actual canvas must share the frame center');
    assert.ok(Math.abs(layout.canvas.width - layout.stage.width) <= 1 && Math.abs(layout.canvas.height - layout.stage.height) <= 1, 'The canvas must fit the centered stage without stretching');
    assert.equal((await stats(page)).frame.camera.aspect, scene.cameras[view].aspect);
    return layout;
  });
  await check('world and room comparisons retain unchanged approved references beside actual geometry', async () => {
    await chooseMode(page, 'compare');
    for (const view of ['world', 'room']) {
      await chooseView(page, view); await assertActiveImages(page, view); assert.equal(await page.locator('#reference-image').isVisible(), true);
      if (view === 'room') assertAuthoredGlassFrame((await stats(page)).frame);
      assert.equal(await page.locator('#reference-world canvas').isVisible(), true); await screenshot(page, `reference-comparison-${view}`);
    }
  });
  await check('keyboard camera controls and reset restore the fixed camera without changing source identity', async () => {
    await chooseMode(page, 'candidate'); await chooseView(page, 'room');
    const canvas = page.locator('#reference-world canvas'), before = (await stats(page)).renderCount;
    await canvas.focus(); await page.keyboard.press('ArrowRight'); await rendered(page, 'room', before);
    assert.notDeepEqual((await stats(page)).frame.camera.position, scene.cameras.room.position);
    const resetBefore = await stats(page), after = resetBefore.renderCount; await page.keyboard.press('0'); await rendered(page, 'room', after);
    near((await stats(page)).frame.camera.position, scene.cameras.room.position, 'reset position');
    assert.equal((await stats(page)).frame.rendering.shadowConfigurations, resetBefore.frame.rendering.shadowConfigurations, 'Reset preserves the current static shadow map');
    await page.locator('button[data-view="interior"]').focus(); await page.keyboard.press('Enter'); await rendered(page, 'interior');
    assert.equal((await state(page)).view, 'interior'); await assertIdentity(page);
  });
  await check('view modes and independent link layers retain readable controls and route state', async () => {
    await chooseView(page, 'world');
    for (const mode of ['reference', 'candidate', 'compare']) { await chooseMode(page, mode); assert.equal((await state(page)).mode, mode); }
    await page.locator('#layer-work').uncheck(); await page.locator('#layer-economy').uncheck();
    await page.waitForFunction(() => { const layers = window.spawnReference.getStats().frame?.layers; return layers && !layers.work && !layers.economy; });
    assert.equal((await stats(page)).frame.presentation.workGlow.visibleRoutes, 0, 'Work halos share the work layer visibility');
    assert.equal((await stats(page)).frame.art.fittings.visibleCount, 0, 'Terminal fittings and mint bands share the Work layer visibility');
    assert.equal(new URL(page.url()).searchParams.get('work'), '0'); assert.equal(new URL(page.url()).searchParams.get('economy'), '0');
    await page.locator('#layer-work').check(); await page.locator('#layer-economy').check();
    await rendered(page, 'world');
    assert.equal((await stats(page)).frame.presentation.workGlow.visibleRoutes, scene.routes.filter(route => (route.kind || 'work') === 'work').length);
    assertSharedArt((await stats(page)).frame);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  });
  await check('explicit exported-render mode verifies and displays all four exact proof images', async () => {
    const ctx = await context(), proof = await open(ctx, '?renderer=proof');
    for (const view of CAMERA_VIEWS) { await chooseView(proof, view); await assertActiveImages(proof, view); assert.equal((await state(proof)).renderer, 'proof'); assert.equal((await stats(proof)).canvasCount, 0); assert.equal(await proof.locator('#candidate-image').isVisible(), true); }
    await assertIdentity(proof); await screenshot(proof, 'reference-proof-neutral'); await ctx.close(); activePage = page;
  });
  for (const navigation of ['cached-back', 'reload']) await check(`native ${navigation} preserves the exact comparison in both renderer modes`, async () => {
    const results = [];
    for (const renderer of ['scene', 'proof']) {
      const ctx = await context({ reducedMotion: 'reduce' });
      await ctx.addInitScript(() => {
        window.__referenceLifecycle = { id: `${performance.timeOrigin}:${Math.random()}`, shows: [], hides: [] };
        addEventListener('pageshow', event => window.__referenceLifecycle.shows.push({ persisted: event.persisted, trusted: event.isTrusted }));
        addEventListener('pagehide', event => window.__referenceLifecycle.hides.push({ persisted: event.persisted, trusted: event.isTrusted }));
      });
      const base = navigation === 'cached-back' ? cacheOrigin : origin;
      const p = await open(ctx, `?view=interior&mode=candidate&renderer=${renderer}`, base); if (renderer === 'scene') await rendered(p, 'interior');
      const before = await state(p), originalURL = p.url(), documentID = await p.evaluate(() => window.__referenceLifecycle.id);
      if (navigation === 'cached-back') { await p.goto(base + '/index.html?reference-lifecycle-check', { waitUntil: 'domcontentloaded' }); await p.goBack({ waitUntil: 'commit' }); }
      else await p.reload({ waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => window.spawnReference?.getState().status === 'ready' && window.__referenceLifecycle.shows.length > 0, null, { timeout: 90000 });
      const lifecycle = await p.evaluate(() => ({ ...window.__referenceLifecycle, navigationType: performance.getEntriesByType('navigation')[0]?.type, notRestored: performance.getEntriesByType('navigation')[0]?.notRestoredReasons?.toJSON?.() || null }));
      if (navigation === 'cached-back') {
        assert.equal(lifecycle.id, documentID, `The same document must return: ${JSON.stringify(lifecycle.notRestored)}`);
        assert.ok(lifecycle.hides.some(event => event.persisted && event.trusted)); assert.ok(lifecycle.shows.some(event => event.persisted && event.trusted));
      } else { assert.notEqual(lifecycle.id, documentID); assert.equal(lifecycle.navigationType, 'reload'); assert.ok(lifecycle.shows.some(event => !event.persisted && event.trusted)); }
      if (renderer === 'scene') await rendered(p, 'interior'); else await imagesReady(p);
      const after = await state(p); for (const key of ['view', 'mode', 'renderer', 'renderInputDigest', 'cameraDigest', 'browserInputDigest']) assert.equal(after[key], before[key], `${navigation} ${key}`);
      assert.equal(p.url(), originalURL); await screenshot(p, `reference-${navigation}-${renderer}`); results.push({ renderer, lifecycle, state: after });
      await ctx.close(); activePage = page;
    } return results;
  });
  await check('portrait reduced-motion viewport retains keyboard access and the actual 3D comparison', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), p = await open(ctx);
    await rendered(p, 'world'); assert.equal(await p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    const control = p.locator('button[data-view="room"]'); await control.focus(); await p.keyboard.press('Enter'); await rendered(p, 'room');
    assert.equal(await control.getAttribute('aria-pressed'), 'true'); await screenshot(p, 'reference-portrait-comparison'); await ctx.close(); activePage = page;
  });
  await check('unavailable WebGL gives verified proof fallback without claiming an interactive render', async () => {
    const ctx = await context(); await ctx.addInitScript(() => { const original = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...args) { return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args); }; });
    const p = await open(ctx); await imagesReady(p); assert.equal((await state(p)).renderer, 'proof'); assert.equal((await stats(p)).canvasCount, 0);
    assert.equal(await p.locator('#candidate-image').isVisible(), true); await screenshot(p, 'reference-webgl-unavailable'); await ctx.close(); activePage = page;
  });
  await check('actual context loss releases the canvas and restores focus to the verified fallback control', async () => {
    const ctx = await context(), p = await open(ctx); await rendered(p, 'world'); await p.locator('#reference-world canvas').focus();
    const lost = await p.locator('#reference-world canvas').evaluate(canvas => { const gl = canvas.getContext('webgl2') || canvas.getContext('webgl'); const extension = gl?.getExtension('WEBGL_lose_context'); if (!extension) return false; extension.loseContext(); return true; });
    assert.equal(lost, true, 'The test requires a genuine WebGL context-loss event');
    await p.waitForFunction(() => window.spawnReference.getState().renderer === 'proof' && window.spawnReference.getStats().canvasCount === 0);
    await imagesReady(p); assert.equal(await p.evaluate(() => document.activeElement.id), 'show-proof');
    assert.equal(await p.locator('#candidate-image').isVisible(), true); await assertIdentity(p);
    await screenshot(p, 'reference-context-loss'); await ctx.close(); activePage = page;
  });
  for (const [label, file] of [
    ['scene JSON', manifest.files.find(file => file.role === 'scene')],
    ['model', manifest.files.find(file => file.role === 'model')],
    ['approved reference', manifest.files.find(file => file.role === 'ref-world')],
    ['render proof', proofRecord.images[0]],
    ['frozen HTML source', browserRecord.files.find(file => file.role === 'entry-source')],
  ]) await check(`corrupt ${label} is rejected before geometry or images are exposed`, async () => {
    assert.ok(file); const ctx = await context(); let intercepted = 0;
    await ctx.route(`${origin}/${file.url}`, async route => {
      const response = await route.fetch(), body = new Uint8Array(await response.body()); body[Math.min(24, body.length - 1)] ^= 1; intercepted++;
      await route.fulfill({ response, body: Buffer.from(body) });
    });
    const p = await ctx.newPage(); activePage = p; await p.goto(origin + '/reference.html', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.spawnReference?.getState().status === 'error', null, { timeout: 90000 }); assert.ok(intercepted > 0);
    assert.equal(await p.locator('#package-error').isVisible(), true); assert.equal(await p.locator('#candidate-image').isVisible(), false); assert.equal(await p.locator('#reference-world canvas').count(), 0);
    assert.equal(await p.locator('#grain-download').getAttribute('href'), null); assert.equal((await state(p)).productionApproved, false); await ctx.close(); activePage = page;
  });
  await check('no uncaught page errors or outbound service requests', async () => { assert.deepEqual(record.pageErrors, []); assert.deepEqual(record.externalRequests, []); });
} catch (error) {
  record.fatalError = String(error.stack || error); console.error(record.fatalError);
} finally {
  for (const ctx of contexts) try { await ctx.close(); } catch { /* Already closed. */ }
  try { await browser?.close(); } catch { /* Preserve original result. */ }
  for (const server of servers) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  record.finishedAt = new Date().toISOString(); record.passed = record.cases.filter(item => item.status === 'PASS').length; record.failed = record.cases.filter(item => item.status === 'FAIL').length;
  record.status = record.fatalError || record.failed || record.cleanupErrors.length || !record.browserStarted ? 'FAIL' : 'PASS';
  await writeFile(path.join(output, 'reference-browser.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify({ status: record.status, passed: record.passed, failed: record.failed, cleanupFailures: record.cleanupErrors.length, screenshots: record.screenshots.length, output }));
  if (record.status !== 'PASS') process.exitCode = 1;
}

