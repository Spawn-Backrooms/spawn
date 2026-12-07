// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Actual browser qualification of pinned public definitions and proposed layout.
// No native installation, provider credential or consequential action is used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer } from './serve.mjs';
import { createAtlasProjection } from '../web/atlas/projection.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.OBSERVATORY_ATLAS_OUTPUT ? path.resolve(process.env.OBSERVATORY_ATLAS_OUTPUT) : await mkdtemp(path.join(os.tmpdir(), 'observatory-atlas-browser-'));
await mkdir(output, { recursive: true });
const record = {
  format: 'observatory-atlas-browser/v1', status: 'RUNNING',
  scope: 'Actual headless Chromium; pinned public catalogue definitions and proposed layout; software WebGL and viewport emulation',
  started_at: new Date().toISOString(), node: process.version,
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  working_tree_changed: Boolean(execFileSync('git', ['status', '--porcelain', '--', '.'], { cwd: root, encoding: 'utf8' }).trim()),
  browser_started: false, physical_device: false, hardware_gpu: false,
  installed_native_sources: false, live_actions: false, formal_accessibility_conformance: false,
  inputs: {}, cases: [], screenshots: [], viewports: [], page_errors: [], external_requests: [], mutating_requests: [],
  ui_checked_blueprints: 0, ui_checked_stages: 0, ui_checked_request_declarations: 0, ui_checked_native_references: 0,
};
let browser, server, origin, activePage, activeContext;
const contexts = [];
const atlas = JSON.parse(await readFile(path.join(root, 'web/fixtures/bull-atlas.v1.json'), 'utf8'));
const catalog = JSON.parse(await readFile(path.join(root, 'web/fixtures/atlas-metadata.v1.json'), 'utf8'));
const expected = createAtlasProjection(atlas, catalog);
const nodeSelector = id => `[data-node=${JSON.stringify(id)}]`;
const groupSelector = id => `[data-group=${JSON.stringify(id)}]`;
const requestSelector = id => `[data-request=${JSON.stringify(id)}]`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const state = page => page.evaluate(() => window.spawnAtlas.getState());
const projection = page => page.evaluate(() => window.spawnAtlas.getProjection());
const diagnostics = page => page.evaluate(() => window.spawnAtlas.getDiagnostics());

async function pinFile(relative) {
  record.inputs[relative] = createHash('sha256').update(await readFile(path.join(root, relative))).digest('hex');
}
async function pinTree(relative) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const next = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await pinTree(next);
    else if (entry.isFile()) await pinFile(next);
  }
}
async function screenshot(page, name) {
  if (!page || page.isClosed()) return;
  const filename = `${name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 90)}.png`;
  await page.screenshot({ path: path.join(output, filename), fullPage: true, animations: 'disabled' });
  record.screenshots.push(filename);
}
async function check(name, run) {
  const started = performance.now();
  activePage = null; activeContext = null;
  try {
    const detail = await run();
    record.cases.push({ name, status: 'PASS', duration_ms: Math.round(performance.now() - started), ...(detail ? { detail } : {}) });
    console.log(`PASS ${name}`);
  } catch (error) {
    record.cases.push({ name, status: 'FAIL', duration_ms: Math.round(performance.now() - started), error: String(error?.stack || error).slice(0, 7000) });
    console.error(`FAIL ${name}: ${error.message}`);
    try { await screenshot(activePage, `failure-${name}`); } catch { /* Preserve the case failure. */ }
  } finally {
    // Every group has its own context. A failed page cannot poison later cases.
    try { await activeContext?.close(); } catch { /* Already closed or failed. */ }
    activePage = null; activeContext = null;
  }
}
async function context(options = {}) {
  const value = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
  contexts.push(value); activeContext = value;
  record.viewports.push({ viewport: options.viewport || { width: 1440, height: 1000 }, reducedMotion: options.reducedMotion || 'no-preference', isMobile: Boolean(options.isMobile), hasTouch: Boolean(options.hasTouch) });
  await value.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) record.mutating_requests.push({ method: request.method(), path: url.pathname });
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    record.external_requests.push({ method: request.method(), url: `${url.origin}${url.pathname}` });
    return route.abort('blockedbyclient');
  });
  value.on('page', page => page.on('pageerror', error => record.page_errors.push(String(error.message))));
  return value;
}
async function open(contextValue, query = '', { ready = true } = {}) {
  const page = await contextValue.newPage(); activePage = page;
  page.setDefaultTimeout(10_000);
  await page.goto(`${origin}/atlas.html${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => ['ready', 'error'].includes(window.spawnAtlas?.getState().status));
  await page.locator('#atlas-loading').waitFor({ state: 'hidden' });
  if (ready) assert.equal((await state(page)).status, 'ready', await page.locator('#atlas-error-message').textContent());
  return page;
}
async function select(page, id) {
  await page.locator(`#atlas-results ${nodeSelector(id)}`).click();
  assert.equal((await state(page)).selectedId, id);
  assert.equal(await page.locator('#atlas-selected-title').textContent(), expected.nodes.find(node => node.id === id).label);
}
async function visibleResultIds(page) {
  return page.locator('#atlas-results button[data-node]:not([hidden])').evaluateAll(nodes => nodes.map(node => node.dataset.node));
}
async function assertProjection(page) {
  assert.deepEqual(await projection(page), expected, 'Every interface consumes the same complete source projection');
}
async function settle3D(page) {
  await page.waitForFunction(() => window.spawnAtlas?.getState().renderer === '3d' && window.spawnAtlas.getDiagnostics().scene?.renderCount > 0);
  let previous = null, unchanged = 0;
  for (let attempt = 0; attempt < 30; attempt++) {
    const value = (await diagnostics(page)).scene;
    unchanged = value.renderCount === previous ? unchanged + 1 : 0;
    if (unchanged >= 3) return value;
    previous = value.renderCount; await delay(100);
  }
  throw new Error('The 3D atlas did not settle for its screenshot');
}
async function labelEvidence(page, { minimum = 2 } = {}) {
  await page.waitForFunction(() => [...document.querySelectorAll('#atlas-labels button')].some(button => !button.hidden && getComputedStyle(button).visibility === 'visible'));
  const value = await page.locator('#atlas-labels').evaluate(layer => {
    const bounds = element => { const box = element.getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }; };
    return { layer: bounds(layer), labels: [...layer.querySelectorAll('button')].filter(button => !button.hidden && getComputedStyle(button).visibility === 'visible').map(button => ({ id: button.dataset.node || button.dataset.group, selected: button.getAttribute('aria-pressed') === 'true', fontSize: getComputedStyle(button).fontSize, ...bounds(button) })) };
  });
  assert.ok(value.labels.length >= minimum, `At least ${minimum} labels should remain visible for meaningful separation inspection`);
  const gaps = [];
  for (const label of value.labels) {
    assert.ok(parseFloat(label.fontSize) >= 11, `${label.id} must retain readable text`);
    assert.ok(label.left >= value.layer.left + 8 && label.right <= value.layer.right - 8 && label.top >= value.layer.top + 8 && label.bottom <= value.layer.bottom - 8, `${label.id} must stay inside the spatial layer`);
  }
  for (let i = 0; i < value.labels.length; i++) for (let j = i + 1; j < value.labels.length; j++) {
    const a = value.labels[i], b = value.labels[j];
    const gap = Math.hypot(Math.max(a.left - b.right, b.left - a.right, 0), Math.max(a.top - b.bottom, b.top - a.bottom, 0));
    assert.ok(gap >= 5, `${a.id} / ${b.id} overlap or have insufficient separation (${gap}px)`); gaps.push(gap);
  }
  return { ...value, minimumGap: gaps.length ? Math.min(...gaps) : null };
}

try {
  for (const relative of ['web/atlas', 'web/contracts', 'web/vendor']) await pinTree(relative);
  for (const relative of ['web/atlas.html', 'web/style.css', 'web/journey/atlas.js', 'web/fixtures/bull-atlas.v1.json', 'web/fixtures/atlas-metadata.v1.json',
    'web/catalog/pins.js', 'web/catalog/loader.js', 'web/catalog/blueprint-use.js', 'web/catalog/blueprint-use.v1.json',
    'scripts/serve.mjs', 'scripts/check-atlas-browser.mjs']) await pinFile(relative);
  const configuredModule = process.env.OBSERVATORY_PLAYWRIGHT_MODULE;
  assert.ok(configuredModule && path.isAbsolute(configuredModule), 'OBSERVATORY_PLAYWRIGHT_MODULE must be an absolute reviewed Playwright module file');
  const packageMetadata = JSON.parse(await readFile(path.join(path.dirname(configuredModule), 'package.json'), 'utf8'));
  assert.equal(packageMetadata.version, '1.62.1', 'Use the reviewed Playwright version');
  record.playwright = packageMetadata.version;
  const { chromium } = await import(pathToFileURL(configuredModule).href);
  server = await createPreviewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  // One bounded attempt. A blocked or absent browser is a failure, never a pass.
  browser = await chromium.launch({ headless: true,
    ...(process.env.OBSERVATORY_CHROMIUM_EXECUTABLE ? { executablePath: process.env.OBSERVATORY_CHROMIUM_EXECUTABLE } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], timeout: 30_000 });
  record.browser_started = true; record.browser = await browser.version();

  await check('desktop renders the complete proposed atlas in actual software WebGL', async () => {
    const page = await open(await context());
    const scene = await settle3D(page); record.software_webgl = scene.webgl;
    assert.match(scene.webgl.version, /WebGL/);
    assert.match(scene.webgl.unmaskedRenderer || scene.webgl.renderer, /swiftshader|llvmpipe|software/i);
    assert.equal(scene.sourceNodes, 108); assert.equal(scene.blueprintNodes, 100); assert.equal(scene.nativeReferences, 8);
    assert.equal(scene.declaredRequests, 101); assert.equal(scene.installed, false);
    assert.ok(scene.drawCalls > 0 && scene.triangles > 0); assert.equal(scene.continuousAnimation, false);
    assert.equal((await visibleResultIds(page)).length, 108);
    assert.equal(await page.locator('#atlas-districts [data-group]').count(), 11);
    assert.match(await page.locator('#atlas-result-count').innerText(), /100 \/ 100 blueprints.*8 \/ 8 references/);
    assert.equal((await page.locator('.atlas-source-badge').textContent()).trim(), 'Public definitions');
    assert.match(await page.locator('.atlas-stage-footer').innerText(), /Proposed layout/);
    await assertProjection(page);
    const labels = await labelEvidence(page);
    await screenshot(page, 'atlas-desktop-overview');
    return { source: expected.counts, scene, labels };
  });

  await check('all 100 rendered blueprint inspectors preserve every ordered stage and exact declaration', async () => {
    const page = await open(await context(), '?renderer=diagram');
    const requestsSeen = new Set();
    for (const original of atlas.rooms) {
      await select(page, `blueprint:${original.id}`);
      const details = await page.locator('#atlas-detail').innerText();
      for (const value of [original.input, original.deliverable, original.acceptance, original.definition_hash]) assert.ok(details.includes(value), `${original.id} retains exact source content`);
      const stages = await page.locator('#atlas-workflow [data-stage]').evaluateAll(elements => elements.map(element => ({ id: element.dataset.stage, contributor: element.querySelector('[data-contributor]').dataset.contributor, evidence: element.querySelector('[data-evidence]').dataset.evidence })));
      assert.deepEqual(stages, original.stages, original.id);
      const sourceMetadata = catalog.blueprints.find(blueprint => blueprint.id === original.id);
      for (const action of sourceMetadata.workflow) assert.ok(details.includes(action.action), `${original.id}/${action.id} retains the proposed action`);
      const displayed = await page.locator('#atlas-requests [data-request]').evaluateAll(elements => elements.map(element => ({ id: element.dataset.request, text: element.querySelector('p').textContent })));
      const related = expected.requests.filter(request => request.sourceId === `blueprint:${original.id}` || request.targetId === `blueprint:${original.id}`);
      assert.deepEqual(displayed.map(item => item.id), related.map(item => item.id));
      for (const request of displayed) { assert.equal(request.text, expected.requests.find(item => item.id === request.id).request); requestsSeen.add(request.id); }
      record.ui_checked_blueprints++; record.ui_checked_stages += stages.length;
    }
    assert.equal(record.ui_checked_blueprints, 100); assert.equal(record.ui_checked_stages, 325);
    record.ui_checked_request_declarations = requestsSeen.size; assert.equal(requestsSeen.size, 101);
    await select(page, 'blueprint:PETTY-25');
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 5);
    await screenshot(page, 'atlas-definition-workflow');
    return { blueprints: record.ui_checked_blueprints, stages: record.ui_checked_stages, unique_request_declarations: requestsSeen.size, classification: 'Source definitions and proposed roles; no execution acceptance claim' };
  });

  await check('native references preserve exact room identities and directed blueprint handoffs', async () => {
    const page = await open(await context(), '?renderer=diagram');
    for (const native of atlas.native_targets) {
      await select(page, `native:${native.id}`);
      const detail = await page.locator('#atlas-detail').innerText();
      assert.ok(detail.includes(native.room_id)); assert.match(detail, /Availability\s+Unverified/);
      assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 0);
      assert.equal((await state(page)).selectedId, `native:${native.id}`); record.ui_checked_native_references++;
    }
    assert.equal(record.ui_checked_native_references, 8);
    await select(page, 'blueprint:SPLICE-01');
    await page.locator(`#atlas-requests ${requestSelector('request:SPLICE-01/1')} [data-target="native:CLIPS-00"]`).click();
    assert.equal((await state(page)).selectedId, 'native:CLIPS-00');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'atlas-selected-title');
    assert.ok((await page.locator('#atlas-purpose').innerText()).includes('room_352cc372cf5a46f99e8f5311244ed2a6'));
    const incoming = expected.requests.filter(request => request.targetId === 'native:CLIPS-00');
    assert.equal(await page.locator('#atlas-requests [data-request]').count(), incoming.length);
    await screenshot(page, 'atlas-native-reference');
    return { native_references: record.ui_checked_native_references, clips_incoming_declarations: incoming.length };
  });

  await check('district search and workflow filters preserve the complete cohort and fixed anchors', async () => {
    const page = await open(await context()); await settle3D(page);
    const before = (await projection(page)).nodes.map(node => [node.id, node.position]);
    for (const district of catalog.districts) {
      await page.locator(`#atlas-districts ${groupSelector(`district:${district.id}`)}`).click();
      const expectedIds = catalog.blueprints.filter(node => node.districtId === district.id).map(node => `blueprint:${node.id}`).sort();
      assert.deepEqual((await visibleResultIds(page)).sort(), expectedIds);
      assert.equal((await state(page)).scale, 'district');
      assert.deepEqual((await projection(page)).nodes.map(node => [node.id, node.position]), before);
      assert.deepEqual((await diagnostics(page)).scene.attention, { kind: 'group', id: `district:${district.id}` });
    }
    await page.locator(`#atlas-districts ${groupSelector('district:visual')}`).click(); await settle3D(page);
    await screenshot(page, 'atlas-district');
    await page.locator('#atlas-reset-filters').click();
    for (const length of [3, 4, 5]) {
      await page.locator('#atlas-stage-count').selectOption(String(length));
      assert.equal((await visibleResultIds(page)).length, atlas.rooms.filter(room => room.stages.length === length).length);
    }
    await page.locator('#atlas-stage-count').selectOption('all');
    await page.locator('#atlas-query').fill(' GRAIN-02 ');
    assert.deepEqual(await visibleResultIds(page), ['blueprint:GRAIN-02']);
    await page.locator('#atlas-clear-query').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'atlas-query');
    assert.equal((await visibleResultIds(page)).length, 108);
    await page.locator('.atlas-more-filters summary').click();
    await page.locator('#atlas-contributor').selectOption('human'); await page.locator('#atlas-evidence').selectOption('image');
    const sourceIds = atlas.rooms.filter(room => room.stages.some(stage => stage.contributor === 'human') && room.stages.some(stage => stage.evidence === 'image')).map(room => `blueprint:${room.id}`).sort();
    assert.deepEqual((await visibleResultIds(page)).sort(), sourceIds);
    assert.deepEqual((await projection(page)).counts, expected.counts);
    return { district_counts: Object.fromEntries(catalog.districts.map(district => [district.id, catalog.blueprints.filter(room => room.districtId === district.id).length])), source_positions_unchanged: true };
  });

  await check('a selected definition outside filters stays inspectable and can be revealed', async () => {
    const page = await open(await context(), '?renderer=diagram');
    await select(page, 'blueprint:GRAIN-02');
    await page.locator(`#atlas-districts ${groupSelector('district:food')}`).click();
    assert.equal((await state(page)).selectedId, 'blueprint:GRAIN-02');
    assert.equal((await state(page)).scale, 'district');
    const offscreen = page.locator('#atlas-labels [data-node="blueprint:GRAIN-02"]');
    await page.waitForFunction(() => document.querySelector('#atlas-labels [data-node="blueprint:GRAIN-02"]')?.dataset.offscreen === 'true');
    assert.equal(await offscreen.isVisible(), true);
    assert.match(await offscreen.innerText(), /Recenter [→↘↓↙←↖↑↗]/);
    assert.match(await offscreen.getAttribute('aria-label'), /selected outside.*Recenter/);
    await screenshot(page, 'atlas-offscreen-selection');
    await offscreen.click();
    assert.equal((await state(page)).scale, 'definition');
    assert.equal((await state(page)).filters.districtId, 'food', 'Recentering must preserve the independent source filter');
    await page.waitForFunction(() => document.querySelector('#atlas-labels [data-node="blueprint:GRAIN-02"]')?.dataset.offscreen === 'false');
    await page.locator('#atlas-query').fill('no matching blueprint xyz');
    assert.equal((await visibleResultIds(page)).length, 0);
    assert.equal((await state(page)).selectedId, 'blueprint:GRAIN-02');
    assert.equal(await page.locator('#atlas-empty').isVisible(), true);
    assert.equal(await page.locator('#atlas-selection-notice').isVisible(), true);
    assert.match(await page.locator('#atlas-selection-notice-text').innerText(), /GRAIN-02.*outside/);
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 4);
    await page.waitForFunction(() => [...document.querySelectorAll('#atlas-labels button')].some(button => button.dataset.node === 'blueprint:GRAIN-02' && !button.hidden));
    await page.locator('#atlas-reveal').click();
    assert.equal((await visibleResultIds(page)).length, 108);
    assert.equal(await page.locator('#atlas-selection-notice').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.node), 'blueprint:GRAIN-02');
    await assertProjection(page);
  });

  await check('keyboard selection history and typed deep links retain identity and layout', async () => {
    const page = await open(await context(), '?renderer=diagram');
    await page.locator('#atlas-query').focus(); await page.keyboard.type('GRAIN-02'); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.node), 'blueprint:GRAIN-02');
    await page.keyboard.press('Enter'); assert.equal((await state(page)).selectedId, 'blueprint:GRAIN-02');
    await page.locator('#atlas-clear-query').focus(); await page.keyboard.press('Enter');
    await page.locator('#atlas-query').press('Enter');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.node), 'blueprint:WAYBILL-39');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    assert.equal((await state(page)).selectedId, 'blueprint:WAYBILL-39');
    await page.goBack(); await page.waitForFunction(() => window.spawnAtlas.getState().selectedId === 'blueprint:GRAIN-02');
    await page.goForward(); await page.waitForFunction(() => window.spawnAtlas.getState().selectedId === 'blueprint:WAYBILL-39');
    const query = new URLSearchParams({ renderer: 'diagram', node: 'blueprint:EMBER-51', scale: 'definition', layout: expected.layout.version });
    await page.goto(`${origin}/atlas.html?${query}`); await page.waitForFunction(() => window.spawnAtlas?.getState().status === 'ready');
    assert.equal(await page.locator('#atlas-selected-title').textContent(), 'EMBER-51');
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 5);
    assert.equal(new URL(page.url()).searchParams.get('layout'), expected.layout.version);
    assert.equal((await state(page)).scale, 'definition');
  });

  await check('zoom controls move closer and farther consistently in WebGL and diagram views', async () => {
    const page = await open(await context()); await settle3D(page);
    const before = (await diagnostics(page)).scene.zoom;
    await page.locator('#atlas-zoom-in').click(); await settle3D(page);
    const closer = (await diagnostics(page)).scene.zoom; assert.ok(closer > before, 'Zoom in must increase camera zoom');
    await page.locator('#atlas-zoom-out').click(); await settle3D(page);
    assert.ok((await diagnostics(page)).scene.zoom < closer, 'Zoom out must decrease camera zoom');
    await page.locator('#atlas-top').click(); assert.equal((await diagnostics(page)).scene.view, 'top');
    await page.locator('#atlas-toggle-diagram').click(); await page.waitForFunction(() => window.spawnAtlas.getState().renderer === 'diagram');
    const width = (await diagnostics(page)).diagram.viewBox[2];
    await page.locator('#atlas-zoom-in').click(); const diagramCloser = (await diagnostics(page)).diagram.viewBox[2];
    assert.ok(diagramCloser < width, 'Diagram zoom in must reduce viewBox width');
    await page.locator('#atlas-zoom-out').click(); assert.ok((await diagnostics(page)).diagram.viewBox[2] > diagramCloser);
  });

  await check('explicit diagram route avoids WebGL imports and retains directed request geometry', async () => {
    const isolated = await context(), requested = [];
    isolated.on('request', request => requested.push(new URL(request.url()).pathname));
    const page = await open(isolated, '?renderer=diagram&node=blueprint%3ASPLICE-01');
    assert.equal((await state(page)).renderer, 'diagram');
    assert.equal((await diagnostics(page)).scene, null);
    assert.equal(await page.locator('#atlas-world canvas').count(), 0);
    assert.ok(!requested.some(value => /\/atlas\/scene\.js$|\/vendor\/three/.test(value)));
    assert.equal(await page.locator('#atlas-diagram g[data-node]').count(), 108);
    const related = expected.requests.filter(request => request.sourceId === 'blueprint:SPLICE-01' || request.targetId === 'blueprint:SPLICE-01');
    const edges = await page.locator('#atlas-diagram path[data-request]').evaluateAll(paths => paths.map(path => ({
      id: path.dataset.request, sourceId: path.dataset.source, targetId: path.dataset.target,
      length: path.getTotalLength(), start: (() => { const p = path.getPointAtLength(0); return [p.x, p.y]; })(),
      end: (() => { const p = path.getPointAtLength(path.getTotalLength()); return [p.x, p.y]; })(),
      marker: path.getAttribute('marker-end'), markerPaint: getComputedStyle(document.querySelector('#atlas-request-arrow path')).fill,
    })));
    assert.deepEqual(edges.map(edge => edge.id), related.map(request => request.id));
    for (const edge of edges) {
      const request = related.find(request => request.id === edge.id);
      assert.equal(edge.sourceId, request.sourceId); assert.equal(edge.targetId, request.targetId);
      assert.ok(edge.length > 1); assert.equal(edge.marker, 'url(#atlas-request-arrow)'); assert.notEqual(edge.markerPaint, 'none');
      for (const [point, id] of [[edge.start, edge.sourceId], [edge.end, edge.targetId]]) {
        const node = expected.nodes.find(node => node.id === id);
        const clearance = Math.hypot(Math.max(Math.abs(point[0] - node.position[0]) - 3, 0), Math.max(Math.abs(point[1] - node.position[2]) - 2.5, 0));
        assert.ok(clearance >= 0.6, `${edge.id} arrow endpoint must remain outside its node silhouette`);
      }
    }
    await assertProjection(page); await screenshot(page, 'atlas-diagram');
    return { rendered_declarations: edges.length, no_webgl_imports: true, edges };
  });

  await check('graphics failure keeps the complete semantic atlas and exact workflows usable', async () => {
    const isolated = await context();
    await isolated.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...options) {
        if (String(type).includes('webgl') || type === 'experimental-webgl') return null;
        return original.call(this, type, ...options);
      };
    });
    const page = await open(isolated);
    await page.waitForFunction(() => window.spawnAtlas.getState().renderer === 'diagram' && document.getElementById('atlas-stage-context').textContent.includes('Graphics unavailable'));
    assert.equal((await visibleResultIds(page)).length, 108);
    await select(page, 'blueprint:GRAIN-02');
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 4);
    assert.equal(await page.locator('#atlas-toggle-diagram').textContent(), 'Try 3D');
    await assertProjection(page); await screenshot(page, 'atlas-graphics-fallback');
  });

  await check('initial source failure rejects replacement metadata and Retry restores verified content', async () => {
    const isolated = await context();
    await isolated.route('**/fixtures/atlas-metadata.v1.json', route => route.fulfill({ status: 403, contentType: 'text/plain', body: 'Unavailable catalogue' }));
    const page = await open(isolated, '?renderer=diagram', { ready: false });
    assert.equal((await state(page)).status, 'error'); assert.equal(await page.locator('#atlas-error').isVisible(), true);
    assert.equal(await page.locator('#atlas-results [data-node]').count(), 0);
    assert.equal(await page.locator('#atlas-world canvas').count(), 0);
    await isolated.unroute('**/fixtures/atlas-metadata.v1.json');
    await page.locator('#atlas-retry').click();
    await page.waitForFunction(() => window.spawnAtlas.getState().status === 'ready');
    assert.equal((await visibleResultIds(page)).length, 108); await assertProjection(page);
    await isolated.route('**/fixtures/atlas-metadata.v1.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...catalog, format: 'forged-catalogue' }) }));
    await page.reload(); await page.waitForFunction(() => window.spawnAtlas?.getState().status === 'error');
    assert.equal(await page.locator('#atlas-results [data-node]').count(), 0);
    assert.equal(await page.locator('#atlas-detail [data-stage]').count(), 0);
    assert.equal(await page.locator('#atlas-error').isVisible(), true);
  });

  await check('unsupported saved layouts and aliased node IDs never select replacement identities', async () => {
    const page = await open(await context(), '?renderer=diagram&layout=atlas-archipelago%2Fv999&node=blueprint%3AGRAIN-02', { ready: false });
    assert.equal((await state(page)).status, 'error');
    assert.match(await page.locator('#atlas-error-message').textContent(), /different layout revision/);
    assert.equal(await page.locator('#atlas-results [data-node]').count(), 0);
    await page.goto(`${origin}/atlas.html?renderer=diagram&node=blueprint%3ACLIPS-00&scale=definition`);
    await page.waitForFunction(() => window.spawnAtlas?.getState().status === 'ready');
    assert.equal((await state(page)).selectedId, null); assert.equal((await state(page)).scale, 'world');
    assert.equal(await page.locator('#atlas-selected-title').textContent(), 'The complete atlas.');
    assert.equal((await visibleResultIds(page)).length, 108);
    assert.equal(await page.locator('#atlas-results [aria-pressed="true"]').count(), 0);
  });

  await check('portrait reduced-motion layout retains separated labels and keyboard source inspection', async () => {
    const page = await open(await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', deviceScaleFactor: 1 }));
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    await settle3D(page);
    const labels = await labelEvidence(page);
    assert.ok(labels.labels.some(label => label.id === 'blueprint:SPLICE-01' && label.selected), 'The selected label retains first priority');
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1, 'The portrait page must not overflow horizontally');
    await page.locator('#atlas-query').focus(); await page.keyboard.type('EMBER-51'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    assert.equal((await state(page)).selectedId, 'blueprint:EMBER-51');
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 5);
    await page.locator('#atlas-detail-tabs a[href="#atlas-source"]').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'atlas-source');
    assert.ok((await page.locator('#atlas-source').innerText()).includes(atlas.rooms.find(room => room.id === 'EMBER-51').definition_hash));
    await page.locator('#atlas-clear-query').click(); await page.locator('#atlas-overview').click();
    await settle3D(page); const finalLabels = await labelEvidence(page);
    await page.locator('.atlas-stage').scrollIntoViewIfNeeded();
    await screenshot(page, 'atlas-portrait-reduced-motion');
    return { viewport: { width: 390, height: 844 }, initial_labels: labels, final_labels: finalLabels, dimensions };
  });

  await check('short desktop viewport keeps all results and the source footer reachable', async () => {
    const page = await open(await context({ viewport: { width: 1440, height: 720 } }), '?renderer=diagram');
    await page.locator('#atlas-results button[data-node]').first().focus();
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.node), 'blueprint:WAYBILL-39');
    const last = await page.locator('#atlas-results [data-node="blueprint:WAYBILL-39"]').boundingBox();
    assert.ok(last && last.y >= 0 && last.y + last.height <= 722, 'Keyboard focus must bring the final source result into the short viewport');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#atlas-selected-title').textContent(), 'WAYBILL-39');
    await page.locator('.atlas-sidebar-note').scrollIntoViewIfNeeded();
    const footer = await page.locator('.atlas-sidebar-note').boundingBox();
    assert.ok(footer && footer.y >= 0 && footer.y + footer.height <= 722, 'The source boundary note remains reachable');
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1);
    await screenshot(page, 'atlas-short-desktop');
    return { viewport: { width: 1440, height: 720 }, final_result_bounds: last, source_note_bounds: footer };
  });

  await check('read-only qualification has no unhandled errors outbound services or mutating requests', async () => {
    assert.deepEqual(record.page_errors, []);
    assert.deepEqual(record.external_requests, []);
    assert.deepEqual(record.mutating_requests, []);
    assert.equal(record.ui_checked_blueprints, 100); assert.equal(record.ui_checked_stages, 325);
    assert.equal(record.ui_checked_request_declarations, 101); assert.equal(record.ui_checked_native_references, 8);
  });
} catch (error) {
  record.fatal_error = String(error?.stack || error).slice(0, 10_000);
  console.error(error.message);
  try { await screenshot(activePage, 'atlas-fatal-failure'); } catch { /* Browser may not have started. */ }
} finally {
  for (const value of contexts) { try { await value.close(); } catch { /* Already closed. */ } }
  try { await browser?.close(); } catch { /* Preserve original failure. */ }
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  record.finished_at = new Date().toISOString();
  record.passed = record.cases.filter(value => value.status === 'PASS').length;
  record.failed = record.cases.filter(value => value.status === 'FAIL').length;
  record.fatal_failures = record.fatal_error ? 1 : 0;
  record.status = record.browser_started && !record.fatal_error && !record.failed && record.cases.length > 0 ? 'PASS' : 'FAIL';
  await writeFile(path.join(output, 'atlas-browser.json'), `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify({ status: record.status, cases_passed: record.passed, cases_failed: record.failed, fatal_failures: record.fatal_failures, ui_blueprints: record.ui_checked_blueprints, ui_stages: record.ui_checked_stages, ui_request_definitions: record.ui_checked_request_declarations, ui_native_references: record.ui_checked_native_references, output }));
  if (record.status !== 'PASS') process.exitCode = 1;
}
