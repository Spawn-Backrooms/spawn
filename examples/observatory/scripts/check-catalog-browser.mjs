// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Execute the real gallery in Chromium. A manifest or a mocked renderer cannot
// satisfy the 120 mounted-model checks. Production acceptance remains separate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer } from './serve.mjs';
import { CATALOG_SHA256, BLUEPRINT_USE_SHA256 } from '../web/catalog/pins.js';
import { validateCatalog } from '../web/catalog/loader.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.OBSERVATORY_CATALOG_OUTPUT
  ? path.resolve(process.env.OBSERVATORY_CATALOG_OUTPUT)
  : await mkdtemp(path.join(os.tmpdir(), 'observatory-catalog-browser-'));
await mkdir(output, { recursive: true });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const changed = () => Boolean(execFileSync('git', ['status', '--porcelain', '--', '.'], { cwd: root, encoding: 'utf8' }).trim());
const record = {
  format: 'observatory-catalog-browser/v1', status: 'RUNNING',
  scope: 'Actual Chromium GLTFLoader parsing, mounted scene inspection and software WebGL rendering of authored candidates; viewport and lifecycle emulation',
  started_at: new Date().toISOString(), node: process.version, head: head(), working_tree_changed: changed(),
  browser_started: false, physical_device: false, hardware_gpu: false,
  production_approved: false, installed_native_sources: false, live_actions: false,
  formal_accessibility_conformance: false, independent_family_visual_review: false,
  deadline_ms: 15 * 60 * 1000, inputs: {}, cases: [], model_loads: [], screenshots: [], viewports: [],
  page_errors: [], external_requests: [], mutating_requests: [],
};
let browser, server, origin, activePage, activeContext, catalog, blueprintUse, atlas, frozen = false;
const contexts = [];
const manifestPath = 'web/assets/catalog-v1/catalog.json';
const modelPath = relative => path.join(root, 'web/assets/catalog-v1', relative);
const requestPath = relative => `/assets/catalog-v1/${relative}`;
const modelButton = id => `#catalog-list button[data-asset-id=${JSON.stringify(id)}]`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const state = page => page.evaluate(() => window.__observatoryCatalog.getState());
const assetById = id => catalog.assets.find(asset => asset.sourceAssetId === id);
const title = page => page.locator('#catalog-model-name').textContent();
const defaultId = 'derived_GRAIN_02_restoration';

function finalize() {
  record.finished_at = new Date().toISOString();
  record.passed = record.cases.filter(item => item.status === 'PASS').length;
  record.failed = record.cases.filter(item => item.status === 'FAIL').length;
  record.fatal_failures = record.fatal_error ? 1 : 0;
  record.model_loads_passed = record.model_loads.filter(item => item.status === 'PASS').length;
  record.model_loads_failed = record.model_loads.filter(item => item.status === 'FAIL').length;
  record.unique_models_rendered = new Set(record.model_loads.filter(item => item.status === 'PASS').map(item => item.source_asset_id)).size;
  record.status = record.browser_started && !record.fatal_error && record.failed === 0
    && record.model_loads_passed === 120 && record.unique_models_rendered === 40 && frozen ? 'PASS' : 'FAIL';
}
async function save() { await writeFile(path.join(output, 'catalog-browser.json'), `${JSON.stringify(record, null, 2)}\n`); }
const deadline = setTimeout(async () => {
  record.fatal_error = 'The actual browser qualification exceeded its 15-minute execution limit.';
  finalize();
  try { await save(); } catch { /* The process still fails if its evidence cannot be written. */ }
  console.error(record.fatal_error);
  // Closing the process also closes its child browser; no run can outlive this limit.
  process.exit(1);
}, record.deadline_ms);

async function pinFile(relative) { record.inputs[relative] = sha256(await readFile(path.join(root, relative))); }
async function pinTree(relative) {
  for (const entry of (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const next = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await pinTree(next);
    else if (entry.isFile()) await pinFile(next);
  }
}
async function screenshot(page, name) {
  if (!page || page.isClosed()) return;
  const filename = `${name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 90)}.png`;
  await page.screenshot({ path: path.join(output, filename), fullPage: true, animations: 'disabled' });
  const bytes = await readFile(path.join(output, filename));
  record.screenshots.push({ path: filename, bytes: bytes.length, sha256: sha256(bytes) });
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
    try { await screenshot(activePage, `failure-${name}`); } catch { /* Preserve the underlying failure. */ }
  } finally {
    try { await activeContext?.close(); } catch { /* The page may already be closed. */ }
    activePage = null; activeContext = null;
    await save();
  }
}
async function context(options = {}) {
  const value = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, ...options });
  contexts.push(value); activeContext = value;
  record.viewports.push({ viewport: options.viewport || { width: 1440, height: 1000 }, reducedMotion: options.reducedMotion || 'no-preference', isMobile: Boolean(options.isMobile), hasTouch: Boolean(options.hasTouch) });
  await value.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) {
      record.mutating_requests.push({ method: request.method(), path: url.pathname });
      return route.abort('blockedbyclient');
    }
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    record.external_requests.push({ method: request.method(), url: `${url.origin}${url.pathname}` });
    return route.abort('blockedbyclient');
  });
  value.on('page', page => page.on('pageerror', error => record.page_errors.push(String(error.message))));
  return value;
}
async function open(contextValue, query = '', { terminal = true } = {}) {
  const page = await contextValue.newPage(); activePage = page;
  page.setDefaultTimeout(12_000);
  await page.goto(`${origin}/catalog.html${query}`, { waitUntil: 'domcontentloaded' });
  if (terminal) await page.waitForFunction(() => ['ready', 'proof', 'graphics-unavailable', 'error'].includes(window.__observatoryCatalog?.getState().status)
    && document.getElementById('catalog-loading').hidden);
  return page;
}
async function waitMounted(page, id, lod) {
  await page.waitForFunction(({ id, lod }) => {
    const s = window.__observatoryCatalog?.getState(), g = s?.graphics;
    return s?.status === 'ready' && s.sourceAssetId === id && s.lod === lod
      && g?.mountedSourceAssetId === id && g.mountedLod === lod && g.renders > 0
      && g.drawCalls > 0 && g.triangles > 0 && document.getElementById('catalog-loading').hidden;
  }, { id, lod });
  // Wait one subsequent frame so a new mount cannot borrow the prior frame's counters.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return state(page);
}
async function select(page, id, lod = null) {
  if ((await state(page)).sourceAssetId !== id) await page.locator(modelButton(id)).click();
  if (lod !== null && Number(await page.locator('#catalog-lod').inputValue()) !== lod) await page.locator('#catalog-lod').selectOption(String(lod));
  return waitMounted(page, id, lod ?? (await state(page)).lod);
}
async function waitProof(page, expectedView = null) {
  await page.waitForFunction(view => {
    const image = document.getElementById('catalog-proof');
    return image && !image.hidden && image.complete && image.naturalWidth > 0 && (!view || image.alt.includes(`— ${view} `));
  }, expectedView);
}
async function visibleIds(page) { return page.locator('#catalog-list button[data-asset-id]').evaluateAll(nodes => nodes.map(node => node.dataset.assetId)); }
async function hashVisibleProof(page) {
  const bytes = await page.locator('#catalog-proof').evaluate(async image => [...new Uint8Array(await (await fetch(image.src)).arrayBuffer())]);
  return sha256(Buffer.from(bytes));
}
async function assertUnselected(page) {
  const s = await state(page);
  assert.equal(s.status, 'error'); assert.equal(s.verifiedRoot, null);
  assert.equal(s.graphics?.modelRoot ?? null, null);
  assert.equal(await page.locator('#catalog-download').isVisible(), false);
  assert.equal(await page.locator('#catalog-error').isVisible(), true);
}
function gate() {
  let release, arrived;
  const held = new Promise(resolve => { release = resolve; });
  const seen = new Promise(resolve => { arrived = resolve; });
  const waitSeen = async () => {
    let timeout;
    try { await Promise.race([seen, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('The expected delayed browser request did not arrive')), 12_000); })]); }
    finally { clearTimeout(timeout); }
  };
  return { held, seen, waitSeen, release, arrived };
}
async function heldRoute(contextValue, relative, body, contentType) {
  const control = gate(), pattern = `**${requestPath(relative)}`;
  await contextValue.route(pattern, async route => {
    control.arrived(); await control.held;
    try { await route.fulfill({ status: 200, contentType, body }); } catch { /* Aborted navigation or a closed context. */ }
  });
  return { ...control, remove: () => contextValue.unroute(pattern) };
}

try {
  for (const relative of ['web/catalog', 'web/vendor', 'web/assets/catalog-v1', 'web/atlas', 'web/contracts']) await pinTree(relative);
  for (const relative of ['web/catalog.html', 'web/atlas.html', 'web/style.css', 'web/journey/atlas.js',
    'web/fixtures/bull-atlas.v1.json', 'web/fixtures/atlas-metadata.v1.json', 'scripts/serve.mjs', 'scripts/check-catalog-browser.mjs']) await pinFile(relative);
  const manifestBytes = await readFile(path.join(root, manifestPath));
  assert.equal(sha256(manifestBytes), CATALOG_SHA256, 'The actual gallery pin must match the delivered catalog');
  catalog = validateCatalog(JSON.parse(manifestBytes));
  record.catalog_sha256 = CATALOG_SHA256;
  const usageBytes = await readFile(path.join(root, 'web/catalog/blueprint-use.v1.json'));
  assert.equal(sha256(usageBytes), BLUEPRINT_USE_SHA256, 'The actual blueprint-use source must match its declared pin');
  blueprintUse = JSON.parse(usageBytes); atlas = JSON.parse(await readFile(path.join(root, 'web/fixtures/bull-atlas.v1.json')));
  record.blueprint_use_sha256 = BLUEPRINT_USE_SHA256;
  for (const source of blueprintUse.sourcePins) {
    await pinFile(source.path); assert.equal(record.inputs[source.path], source.sha256, `Mapping input ${source.path} remains source-pinned`);
  }
  for (const source of catalog.sourcePins) {
    await pinFile(source.path);
    assert.equal(record.inputs[source.path], source.sha256, `Build input ${source.path} must still match the model revision`);
  }
  for (const asset of catalog.assets) for (const entry of [...asset.lods, ...asset.proofs]) {
    const relative = `web/assets/catalog-v1/${entry.path}`, bytes = await readFile(path.join(root, relative));
    assert.equal(bytes.length, entry.bytes, `${entry.path} byte count`);
    assert.equal(record.inputs[relative], entry.sha256, `${entry.path} source pin`);
  }
  const configuredModule = process.env.OBSERVATORY_PLAYWRIGHT_MODULE;
  assert.ok(configuredModule && path.isAbsolute(configuredModule), 'OBSERVATORY_PLAYWRIGHT_MODULE must be an absolute reviewed Playwright module file');
  const packageMetadata = JSON.parse(await readFile(path.join(path.dirname(configuredModule), 'package.json'), 'utf8'));
  assert.equal(packageMetadata.version, '1.62.1', 'Use the reviewed Playwright version');
  record.playwright = packageMetadata.version;
  const { chromium } = await import(pathToFileURL(configuredModule).href);
  server = await createPreviewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true,
    ...(process.env.OBSERVATORY_CHROMIUM_EXECUTABLE ? { executablePath: process.env.OBSERVATORY_CHROMIUM_EXECUTABLE } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], timeout: 30_000 });
  record.browser_started = true; record.browser = await browser.version();

  await check('all 40 candidates parse mount and render their three exact exported LODs', async () => {
    const page = await open(await context());
    await waitMounted(page, defaultId, 0);
    const screenshotNames = new Map([
      ['derived_GRAIN_02_restoration', 'catalog-grain-restoration'], ['backroom_01_workshop', 'catalog-workshop'],
      ['backroom_02_commerce', 'catalog-commerce'], ['backroom_07_acoustic', 'catalog-acoustic'],
      ['PORT_ECON_ThreeLedger', 'catalog-three-ledger-hardware'], ['derived_INT_StageTrack_3Step', 'catalog-three-stage-track'],
      ['derived_INT_StageTrack_5Step', 'catalog-five-stage-track'],
    ]);
    // Alternate direction so choosing the next candidate preserves the current
    // detail level instead of starting an extra, immediately superseded load.
    for (const [index, asset] of catalog.assets.entries()) for (const lod of (index % 2 ? [...asset.lods].reverse() : asset.lods)) {
      const started = performance.now(), evidence = { source_asset_id: asset.sourceAssetId, lod: lod.level, sha256: lod.sha256, status: 'FAIL' };
      try {
        const s = await select(page, asset.sourceAssetId, lod.level), g = s.graphics;
        assert.equal(s.verifiedRoot, asset.rootNode); assert.equal(g.modelRoot, asset.rootNode);
        assert.equal(g.mountedSourceAssetId, asset.sourceAssetId); assert.equal(g.mountedLod, lod.level);
        assert.equal(s.declaredTriangles, lod.triangles);
        assert.equal(s.catalogAssets, 40); assert.equal(s.productionApproved, false); assert.equal(s.installed, false);
        for (const name of [...asset.requiredStructures, ...asset.anchors.map(anchor => anchor.name)]) assert.ok(g.mountedNodeNames.includes(name), `${asset.sourceAssetId}/LOD${lod.level} has mounted node ${name}`);
        assert.equal(g.visibleColliders, 0, 'Raycast-only envelopes must not appear as visual boxes');
        const stages = /(?:StageTrack_)([345])Step/.exec(asset.sourceAssetId);
        if (stages) assert.equal(g.mountedNodeNames.filter(name => /^Stage_\d\d_Pad$/.test(name)).length, Number(stages[1]), 'Actual mounted stage pads preserve the derivative count');
        assert.ok(g.drawCalls > 1 && g.triangles > 2 && g.renders > 0, 'Actual model drawing must exceed the two-triangle studio floor');
        assert.match(g.renderer, /swiftshader|llvmpipe|software/i, 'The evidence scope requires the actual software graphics backend');
        assert.equal(await page.locator('#catalog-inspector').getAttribute('aria-busy'), 'false');
        const detail = await page.locator('#catalog-detail').innerText();
        assert.ok(detail.includes(lod.sha256)); assert.match(detail, /Review pending/); assert.match(detail, /Unbound/);
        for (const socket of g.mountedNodeNames.filter(name => name.startsWith('Socket_'))) assert.ok(detail.includes(socket), `${asset.sourceAssetId} exposes its actual ${socket} attachment`);
        if (lod.level === 0 && screenshotNames.has(asset.sourceAssetId)) await screenshot(page, screenshotNames.get(asset.sourceAssetId));
        Object.assign(evidence, { status: 'PASS', root: g.modelRoot, mounted_lod: g.mountedLod, mounted_nodes: g.mountedNodeNames.length,
          draw_calls: g.drawCalls, rendered_triangles: g.triangles, declared_triangles: lod.triangles, geometries: g.geometries, textures: g.textures });
        if (!record.graphics_backend) record.graphics_backend = g.renderer;
      } catch (error) { evidence.error = error.message; throw error; }
      finally { evidence.duration_ms = Math.round(performance.now() - started); record.model_loads.push(evidence); }
    }
    assert.equal(record.model_loads.length, 120); assert.equal(new Set(record.model_loads.map(item => item.source_asset_id)).size, 40);
    return { candidates: 40, actual_GLTF_loads_and_renders: 120, rendered_backend: record.graphics_backend, production_approved: false };
  });

  await check('collection filters preserve typed candidate identities and source boundaries', async () => {
    const page = await open(await context(), '?mode=proof'); await waitProof(page);
    const groups = { rooms: a => ['ShellFamily', 'PrivateVariant'].includes(a.category) && !a.derivedFrom,
      kits: a => a.tier === 'Tier1_Kit' && !a.derivedFrom, native: a => a.category === 'HeroRoom',
      launchpads: a => a.category === 'InstitutionalMonolith', derivatives: a => Boolean(a.derivedFrom) };
    const counts = {};
    for (const [group, matches] of Object.entries(groups)) {
      await page.locator('#catalog-category').selectOption(group);
      const actual = await visibleIds(page), expected = catalog.assets.filter(matches).map(a => a.sourceAssetId);
      assert.deepEqual(actual, expected); counts[group] = actual.length;
    }
    assert.deepEqual(counts, { rooms: 11, kits: 12, native: 11, launchpads: 3, derivatives: 3 });
    await page.locator('#catalog-category').selectOption('all'); await page.locator('#catalog-query').fill('GRAIN');
    assert.deepEqual(await visibleIds(page), [defaultId]);
    await page.locator('#catalog-query').fill('no source candidate has this label');
    assert.equal(await page.locator('#catalog-empty').isVisible(), true); assert.equal((await visibleIds(page)).length, 0);
    await page.locator('#catalog-query').fill(''); assert.equal((await visibleIds(page)).length, 40);
    assert.equal((await state(page)).sourceAssetId, defaultId);
    return counts;
  });

  await check('exact atlas definitions and native references link to the intended model and back', async () => {
    const isolated = await context(), page = await isolated.newPage(); activePage = page; page.setDefaultTimeout(12_000);
    const openAtlas = async (id) => {
      await page.goto(`${origin}/atlas.html?renderer=diagram&node=${encodeURIComponent(id)}&scale=definition`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(id => window.spawnAtlas?.getState().status === 'ready' && window.spawnAtlas.getState().selectedId === id, id);
    };
    const returnToAtlas = async (label, id) => {
      await page.locator('#catalog-blueprint-use').getByRole('link', { name: label, exact: true }).click();
      await page.waitForFunction(id => window.spawnAtlas?.getState().status === 'ready' && window.spawnAtlas.getState().selectedId === id, id);
    };
    const links = [
      { id: 'GRAIN-02', model: 'derived_GRAIN_02_restoration', stages: 4 },
      { id: 'EMBER-51', model: 'backroom_09_galley', stages: 5 },
      { id: 'PETTY-25', model: 'backroom_08_amphitheater', stages: 5 },
    ];
    const evidence = [];
    for (const expected of links) {
      const definition = atlas.rooms.find(item => item.id === expected.id), mapping = blueprintUse.blueprints.find(item => item.blueprintId === expected.id);
      assert.equal(mapping.definitionHash, definition.definition_hash); assert.equal(mapping.sourceAssetId, expected.model);
      assert.equal(definition.stages.length, expected.stages); assert.equal(mapping.stageCount, expected.stages);
      await openAtlas(`blueprint:${expected.id}`);
      assert.ok((await page.locator('#atlas-source').innerText()).includes(definition.definition_hash));
      const link = page.locator('#atlas-candidate-geometry a[data-candidate-asset]');
      assert.equal(await link.getAttribute('data-candidate-asset'), expected.model);
      assert.equal(new URL(await link.getAttribute('href'), page.url()).searchParams.get('asset'), expected.model);
      assert.match(await page.locator('#atlas-candidate-geometry').innerText(), /authored candidate.*adaptation.*installation remain tracked work/i);
      await link.click(); await waitMounted(page, expected.model, 0);
      await returnToAtlas(`${expected.id} · ${expected.stages} stages`, `blueprint:${expected.id}`);
      assert.ok((await page.locator('#atlas-source').innerText()).includes(definition.definition_hash));
      if (expected.stages === 5) {
        await page.locator('#atlas-candidate-geometry').getByRole('link', { name: 'Inspect 5-stage unit →', exact: true }).click();
        const s = await waitMounted(page, 'derived_INT_StageTrack_5Step', 0);
        assert.equal(s.graphics.mountedNodeNames.filter(n => /^Stage_\d\d_Pad$/.test(n)).length, 5);
        await returnToAtlas(`${expected.id} · 5 stages`, `blueprint:${expected.id}`);
      }
      evidence.push({ blueprint_id: expected.id, definition_hash: definition.definition_hash, rendered_candidate: expected.model,
        stage_count: expected.stages, stage_unit: mapping.stageTrackSourceAssetId });
    }
    const native = atlas.native_targets.find(item => item.id === 'CLIPS-00');
    const mapped = blueprintUse.nativeReferences.find(item => item.label === 'CLIPS-00');
    assert.equal(mapped.roomId, native.room_id); assert.equal(mapped.sourceAssetId, 'native_CLIPS_00');
    await openAtlas('native:CLIPS-00'); assert.ok((await page.locator('#atlas-purpose').innerText()).includes(native.room_id));
    assert.equal(await page.locator('#atlas-workflow [data-stage]').count(), 0, 'A native reference must not inherit a blueprint workflow');
    await page.locator('#atlas-candidate-geometry a[data-candidate-asset="native_CLIPS_00"]').click(); await waitMounted(page, 'native_CLIPS_00', 0);
    await returnToAtlas('CLIPS-00 · native reference', 'native:CLIPS-00');
    assert.ok((await page.locator('#atlas-purpose').innerText()).includes(native.room_id));
    evidence.push({ native_label: 'CLIPS-00', exact_room_id: native.room_id, rendered_candidate: 'native_CLIPS_00' });
    return { checked_links: evidence, definitions_are_not_installations: true };
  });

  await check('keyboard activation deep links and browser history preserve asset LOD and view', async () => {
    const page = await open(await context(), '?asset=backroom_07_acoustic&lod=2&view=right');
    let s = await waitMounted(page, 'backroom_07_acoustic', 2); assert.equal(s.view, 'right');
    const ids = await visibleIds(page);
    await page.locator(modelButton(ids[0])).focus(); await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.assetId), ids.at(-1));
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await waitMounted(page, ids.at(-1), 2);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.assetId), ids.at(-1), 'Selection retains usable list keyboard focus');
    await page.keyboard.press('Home'); assert.equal(await page.evaluate(() => document.activeElement.dataset.assetId), ids[0]);
    await page.keyboard.press('Enter'); await waitMounted(page, ids[0], 2);
    await page.locator('[data-view="front"]').click(); assert.equal((await state(page)).view, 'front');
    await page.goBack(); await waitMounted(page, ids[0], 2); assert.equal((await state(page)).view, 'right');
    await page.goBack(); await waitMounted(page, ids.at(-1), 2);
    await page.goForward(); await waitMounted(page, ids[0], 2);
    const url = new URL(page.url()); assert.equal(url.searchParams.get('asset'), ids[0]); assert.equal(url.searchParams.get('lod'), '2');
    return { deep_link_asset: 'backroom_07_acoustic', restored_lod: 2, final_asset: ids[0], restored_view: (await state(page)).view };
  });

  await check('view zoom cutaway and wireframe controls change the actual mounted scene', async () => {
    const page = await open(await context()); await waitMounted(page, defaultId, 0);
    const before = (await state(page)).graphics.zoom;
    await page.locator('#catalog-zoom-in').click(); const closer = (await state(page)).graphics.zoom; assert.ok(closer > before);
    await page.locator('#catalog-zoom-out').click(); assert.ok((await state(page)).graphics.zoom < closer);
    await page.locator('[data-view="top"]').click(); assert.equal((await state(page)).view, 'top'); assert.equal((await state(page)).graphics.zoom, 1);
    assert.equal((await state(page)).graphics.visibleShutters, 0);
    await page.locator('#catalog-cutaway').uncheck(); assert.ok((await state(page)).graphics.visibleShutters > 0);
    await page.locator('#catalog-wireframe').check(); assert.equal((await state(page)).graphics.wireframe, true);
    await page.locator('#catalog-wireframe').uncheck(); await page.locator('#catalog-cutaway').check();
    assert.equal((await state(page)).graphics.wireframe, false); assert.equal((await state(page)).graphics.visibleShutters, 0);
    await select(page, 'ART_MethodCartridge', 0); assert.equal(await page.locator('#catalog-cutaway').isDisabled(), true);
    return { zoom_before: before, zoom_in: closer, scene_controls_executed: true };
  });

  await check('downloaded GLB bytes exactly match the selected detail level and source hash', async () => {
    const page = await open(await context(), '?asset=derived_GRAIN_02_restoration&lod=2&view=front&mode=proof'); await waitProof(page, 'front');
    const pending = page.waitForEvent('download'); await page.locator('#catalog-download').click();
    const download = await pending, filename = download.suggestedFilename();
    assert.equal(filename, `${defaultId}-lod2.glb`);
    const stream = await download.createReadStream(), chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const bytes = Buffer.concat(chunks), expected = assetById(defaultId).lods[2];
    assert.equal(bytes.length, expected.bytes); assert.equal(sha256(bytes), expected.sha256);
    assert.equal(bytes.readUInt32LE(0), 0x46546c67);
    return { filename, bytes: bytes.length, sha256: sha256(bytes), source_asset_id: defaultId, lod: 2 };
  });

  await check('explicit proof mode keeps verified geometry and measurements without WebGL imports', async () => {
    const isolated = await context(), requested = [];
    isolated.on('request', request => requested.push(new URL(request.url()).pathname));
    const page = await open(isolated, '?asset=backroom_07_acoustic&lod=1&view=front&mode=proof'); await waitProof(page, 'front');
    const s = await state(page), asset = assetById('backroom_07_acoustic');
    assert.equal(s.status, 'proof'); assert.equal(s.graphics, null); assert.equal(s.lod, 1);
    assert.equal(s.verifiedRoot, asset.rootNode); assert.equal(await page.locator('#catalog-world canvas').count(), 0);
    assert.ok(!requested.some(p => /\/vendor\/(?:three|GLTFLoader|OrbitControls|RoomEnvironment)/.test(p)), 'Proof mode must not require WebGL modules');
    assert.equal(await hashVisibleProof(page), asset.proofs.find(proof => proof.view === 'front').sha256);
    assert.match(await page.locator('#catalog-proof-note').innerText(), /detailed model.*selected detail level/i);
    assert.ok((await page.locator('#catalog-detail').innerText()).includes(asset.lods[1].sha256));
    assert.equal(await page.locator('#catalog-download').isVisible(), true);
    await screenshot(page, 'catalog-explicit-proof');
    return { no_WebGL_imports: true, proof_is_LOD0: true, selected_measurements_LOD: 1 };
  });

  await check('rapid proof view changes discard late images and hide a rejected replacement', async () => {
    const isolated = await context(), asset = assetById('backroom_07_acoustic');
    const page = await open(isolated, '?asset=backroom_07_acoustic&mode=proof'); await waitProof(page, 'hero');
    const front = asset.proofs.find(proof => proof.view === 'front'), right = asset.proofs.find(proof => proof.view === 'right');
    const held = await heldRoute(isolated, front.path, await readFile(modelPath(front.path)), 'image/png');
    try {
      await page.locator('[data-view="front"]').click(); await held.waitSeen();
      await page.locator('[data-view="right"]').click(); await waitProof(page, 'right');
      const rightHash = await hashVisibleProof(page); assert.equal(rightHash, right.sha256);
      held.release(); await delay(400); assert.equal((await state(page)).view, 'right'); assert.equal(await hashVisibleProof(page), rightHash);
    } finally { held.release(); await held.remove(); }
    const corrupt = Buffer.from(await readFile(modelPath(front.path))); corrupt[corrupt.length - 1] ^= 1;
    await isolated.route(`**${requestPath(front.path)}`, route => route.fulfill({ status: 200, contentType: 'image/png', body: corrupt }));
    await page.locator('[data-view="front"]').click();
    await page.waitForFunction(() => document.getElementById('catalog-proof-note').textContent.includes('could not be verified'));
    assert.equal(await page.locator('#catalog-proof').isVisible(), false, 'A stale Right image must not remain presented for rejected Front');
    assert.equal(await page.locator('#catalog-download').isVisible(), true);
    return { last_requested_view: 'front', rejected_proof_sha256: sha256(corrupt), stale_image_visible: false };
  });

  await check('graphics startup failure preserves exact candidate details proof and download', async () => {
    const isolated = await context();
    await isolated.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...options) {
        if (String(type).includes('webgl') || type === 'experimental-webgl') return null;
        return original.call(this, type, ...options);
      };
    });
    const page = await open(isolated); await waitProof(page, 'hero'); const s = await state(page);
    assert.equal(s.status, 'graphics-unavailable'); assert.equal(s.graphics, null); assert.equal(s.verifiedRoot, `Root_${defaultId}`);
    assert.equal((await visibleIds(page)).length, 40); assert.match(await page.locator('#catalog-mode').innerText(), /Proof/);
    assert.ok((await page.locator('#catalog-detail').innerText()).includes(assetById(defaultId).lods[0].sha256));
    assert.equal(await page.locator('#catalog-download').isVisible(), true); assert.equal(await page.locator('#catalog-world canvas').count(), 0);
    await screenshot(page, 'catalog-graphics-fallback');
    return { semantic_candidates: 40, verified_root: s.verifiedRoot, graphics_unavailable: true };
  });

  await check('actual context loss removes the renderer and retains the verified source', async () => {
    const page = await open(await context()); await waitMounted(page, defaultId, 0);
    const canLose = await page.locator('#catalog-world canvas').evaluate(canvas => {
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      const extension = gl?.getExtension('WEBGL_lose_context'); if (!extension) return false;
      extension.loseContext(); return true;
    });
    assert.equal(canLose, true, 'The browser must actually expose context-loss testing');
    await page.waitForFunction(() => window.__observatoryCatalog?.getState().status === 'graphics-unavailable'); await waitProof(page, 'hero');
    const s = await state(page); assert.equal(s.graphics, null); assert.equal(s.verifiedRoot, `Root_${defaultId}`);
    assert.equal(await page.locator('#catalog-world canvas').count(), 0); assert.equal(await page.locator('#catalog-download').isVisible(), true);
    return { context_lost: true, verified_source_retained: true };
  });

  await check('a rejected parse releases graphics and keeps proof views and model selection usable', async () => {
    const page = await open(await context()); await waitMounted(page, defaultId, 0);
    await page.evaluate(async () => {
      const { GLTFLoader } = await import('/vendor/GLTFLoader.js');
      const original = GLTFLoader.prototype.parseAsync;
      const control = { calls: 0, rejections: 0, restore: null };
      control.restore = () => { GLTFLoader.prototype.parseAsync = original; };
      globalThis.__catalogParseFailure = control;
      GLTFLoader.prototype.parseAsync = function (...args) {
        control.calls++;
        if (!control.rejections) {
          control.rejections++;
          return Promise.reject(new Error('Qualification injected parse rejection'));
        }
        return original.apply(this, args);
      };
    });
    try {
      const acoustic = assetById('backroom_07_acoustic');
      await page.locator(modelButton(acoustic.sourceAssetId)).click();
      await page.waitForFunction(() => window.__observatoryCatalog.getState().status === 'graphics-unavailable'
        && document.getElementById('catalog-loading').hidden);
      await waitProof(page, 'hero');
      let s = await state(page);
      assert.equal(s.verifiedRoot, acoustic.rootNode); assert.equal(s.graphics, null);
      assert.equal(await page.locator('#catalog-world canvas').count(), 0, 'A rejected parser must not retain a live, unusable renderer');
      assert.equal(await page.locator('#catalog-download').isVisible(), true);
      await page.locator('[data-view="front"]').click(); await waitProof(page, 'front');
      assert.equal((await state(page)).view, 'front');
      assert.equal(await hashVisibleProof(page), acoustic.proofs.find(proof => proof.view === 'front').sha256);
      await page.locator(modelButton(defaultId)).click();
      await page.waitForFunction(id => window.__observatoryCatalog.getState().status === 'proof'
        && window.__observatoryCatalog.getState().sourceAssetId === id
        && document.getElementById('catalog-loading').hidden, defaultId);
      await waitProof(page, 'front'); s = await state(page);
      assert.equal(s.graphics, null); assert.equal(s.verifiedRoot, assetById(defaultId).rootNode);
      assert.equal(await page.locator('#catalog-world canvas').count(), 0);
      assert.equal(await hashVisibleProof(page), assetById(defaultId).proofs.find(proof => proof.view === 'front').sha256);
      assert.equal(await page.locator('#catalog-download').getAttribute('download'), `${defaultId}-lod0.glb`);
      const fault = await page.evaluate(() => ({ calls: globalThis.__catalogParseFailure.calls, rejections: globalThis.__catalogParseFailure.rejections }));
      assert.deepEqual(fault, { calls: 1, rejections: 1 }, 'Later selection remains in the usable proof fallback');
      return { fault_injection: 'One rejected GLTFLoader parse after exact byte verification', failed_candidate: acoustic.sourceAssetId,
        fallback_front_proof_verified: true, next_candidate: defaultId, graphics_released: true, ...fault };
    } finally { await page.evaluate(() => { globalThis.__catalogParseFailure?.restore(); delete globalThis.__catalogParseFailure; }); }
  });

  await check('context loss during a real pending parse discards the late scene', async () => {
    const page = await open(await context()); await waitMounted(page, defaultId, 0);
    // Delay only the return of a completed real GLTFLoader parse. Model bytes,
    // parser implementation and exported scene are not replaced by a test stub.
    await page.evaluate(async () => {
      const { GLTFLoader } = await import('/vendor/GLTFLoader.js');
      const original = GLTFLoader.prototype.parseAsync;
      const control = { arrived: false, disposedGeometries: 0, parsedIdentity: null, release: null, restore: null };
      const held = new Promise(resolve => { control.release = resolve; });
      control.restore = () => { GLTFLoader.prototype.parseAsync = original; };
      globalThis.__catalogParseGate = control;
      GLTFLoader.prototype.parseAsync = async function (...args) {
        const parsed = await original.apply(this, args);
        parsed.scene.traverse(node => {
          if (node.userData.source_asset_id) control.parsedIdentity = node.userData.source_asset_id;
          node.geometry?.addEventListener('dispose', () => { control.disposedGeometries++; });
        });
        control.arrived = true; await held; return parsed;
      };
    });
    try {
      await page.locator(modelButton('backroom_02_commerce')).click();
      await page.waitForFunction(() => globalThis.__catalogParseGate.arrived);
      assert.equal(await page.evaluate(() => globalThis.__catalogParseGate.parsedIdentity), 'backroom_02_commerce');
      await page.locator('#catalog-world canvas').evaluate(canvas => {
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        const extension = gl?.getExtension('WEBGL_lose_context'); if (!extension) throw new Error('Context-loss extension unavailable');
        extension.loseContext();
      });
      await page.waitForFunction(() => window.__observatoryCatalog.getState().status === 'graphics-unavailable');
      await page.evaluate(() => globalThis.__catalogParseGate.release());
      await page.waitForFunction(() => globalThis.__catalogParseGate.disposedGeometries > 0); await waitProof(page, 'hero');
      const s = await state(page);
      assert.equal(s.status, 'graphics-unavailable'); assert.equal(s.sourceAssetId, 'backroom_02_commerce');
      assert.equal(s.graphics, null); assert.equal(await page.locator('#catalog-world canvas').count(), 0);
      return { actual_parsed_identity: 'backroom_02_commerce', discarded_geometries: await page.evaluate(() => globalThis.__catalogParseGate.disposedGeometries), fault_injection: 'Deferred return of actual parsed scene plus real WEBGL_lose_context' };
    } finally { await page.evaluate(() => { globalThis.__catalogParseGate?.release(); globalThis.__catalogParseGate?.restore(); delete globalThis.__catalogParseGate; }); }
  });

  await check('a hidden page cannot complete delayed catalog initialization', async () => {
    const isolated = await context();
    const held = await heldRoute(isolated, 'catalog.json', manifestBytes, 'application/json');
    const page = await open(isolated, '', { terminal: false });
    try {
      await held.waitSeen();
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      held.release(); await delay(400);
      assert.equal((await state(page)).catalogAssets, 0); assert.equal((await state(page)).graphics, null);
      assert.equal(await page.locator('#catalog-world canvas').count(), 0);
      await held.remove();
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await waitMounted(page, defaultId, 0);
    } finally { held.release(); await held.remove(); }
    return { synthetic_pagehide_during_real_catalog_fetch: true, verified_resume: true };
  });

  await check('a hidden page cannot create a renderer after delayed module initialization', async () => {
    const isolated = await context(), held = gate();
    await isolated.route('**/vendor/three.module.js', async route => {
      held.arrived(); await held.held;
      try { await route.continue(); } catch { /* The page can cancel the delayed request. */ }
    });
    const page = await open(isolated, '', { terminal: false });
    try {
      await held.waitSeen();
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      held.release(); await delay(600);
      assert.equal(await page.locator('#catalog-world canvas').count(), 0);
      assert.equal((await state(page)).graphics, null);
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await waitMounted(page, defaultId, 0);
      assert.equal(await page.locator('#catalog-world canvas').count(), 1);
    } finally { held.release(); }
    return { synthetic_pagehide_during_real_module_fetch: true, resumed_mounts: 1 };
  });

  await check('rapid model selection aborts obsolete geometry and retains the final source identity', async () => {
    const isolated = await context(), page = await open(isolated); await waitMounted(page, defaultId, 0);
    const first = assetById('backroom_01_workshop').lods[0];
    const held = await heldRoute(isolated, first.path, await readFile(modelPath(first.path)), 'model/gltf-binary');
    try {
      await page.locator(modelButton('backroom_01_workshop')).click(); await held.waitSeen();
      await page.locator(modelButton('backroom_02_commerce')).click(); await waitMounted(page, 'backroom_02_commerce', 0);
      held.release(); await delay(400); const s = await state(page);
      assert.equal(s.sourceAssetId, 'backroom_02_commerce'); assert.equal(s.graphics.mountedSourceAssetId, 'backroom_02_commerce');
      assert.equal(s.verifiedRoot, 'Root_backroom_02_commerce'); assert.ok((await title(page)).includes('Commerce'));
      assert.equal(await page.locator('#catalog-download').getAttribute('download'), 'backroom_02_commerce-lod0.glb');
    } finally { held.release(); await held.remove(); }
    return { delayed_source: 'backroom_01_workshop', final_source: 'backroom_02_commerce' };
  });

  await check('altered catalog and model bytes fail closed and Retry restores exact content', async () => {
    const isolated = await context(), corruptedCatalog = Buffer.from(manifestBytes); corruptedCatalog[0] ^= 1;
    await isolated.route('**/assets/catalog-v1/catalog.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: corruptedCatalog }));
    const page = await open(isolated); await assertUnselected(page); assert.equal((await visibleIds(page)).length, 0);
    assert.match(await page.locator('#catalog-error-message').innerText(), /reviewed source/);
    await isolated.unroute('**/assets/catalog-v1/catalog.json'); await page.locator('#catalog-retry').click(); await waitMounted(page, defaultId, 0);
    const asset = assetById('PORT_ECON_ThreeLedger'), level = asset.lods[0], corruptedGLB = Buffer.from(await readFile(modelPath(level.path)));
    corruptedGLB[corruptedGLB.length - 1] ^= 1;
    await isolated.route(`**${requestPath(level.path)}`, route => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: corruptedGLB }));
    await page.locator(modelButton(asset.sourceAssetId)).click(); await page.waitForFunction(() => window.__observatoryCatalog.getState().status === 'error');
    await assertUnselected(page); assert.match(await page.locator('#catalog-error-message').innerText(), /reviewed source/);
    await isolated.unroute(`**${requestPath(level.path)}`); await page.locator('#catalog-retry').click(); await waitMounted(page, asset.sourceAssetId, 0);
    return { catalog_substitution_rejected: true, GLB_substitution_rejected: true, exact_retry_restored: true };
  });

  await check('unsupported saved identities remain recoverable and cancel a pending valid load', async () => {
    const isolated = await context(), page = await open(isolated, '?asset=missing_candidate&lod=0&view=iso');
    await assertUnselected(page); assert.equal((await visibleIds(page)).length, 40, 'A rejected deep link must retain a usable collection');
    await page.locator(modelButton(defaultId)).click(); await waitMounted(page, defaultId, 0);
    await page.goto(`${origin}/catalog.html?asset=${defaultId}&lod=9&view=iso`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__observatoryCatalog?.getState().status === 'error'); await assertUnselected(page);
    assert.equal((await visibleIds(page)).length, 40);
    await page.locator(modelButton(defaultId)).click(); await waitMounted(page, defaultId, 0);
    const first = assetById('backroom_01_workshop').lods[0];
    const held = await heldRoute(isolated, first.path, await readFile(modelPath(first.path)), 'model/gltf-binary');
    try {
      await page.locator(modelButton('backroom_01_workshop')).click(); await held.waitSeen();
      await page.evaluate(() => { history.pushState(null, '', '?asset=missing_candidate&lod=0&view=iso'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.waitForFunction(() => window.__observatoryCatalog.getState().status === 'error');
      held.release(); await delay(400); await assertUnselected(page);
      assert.equal(new URL(page.url()).searchParams.get('asset'), 'missing_candidate');
      await page.locator(modelButton('backroom_02_commerce')).click(); await waitMounted(page, 'backroom_02_commerce', 0);
    } finally { held.release(); await held.remove(); }
    return { unknown_asset_rejected: true, invalid_LOD_rejected: true, pending_valid_load_canceled: true };
  });

  await check('repeated model replacement releases resources and renders only on demand', async () => {
    const page = await open(await context()); await waitMounted(page, defaultId, 0); await delay(150);
    const baseline = (await state(page)).graphics;
    for (let i = 0; i < 3; i++) { await select(page, 'PORT_ECON_ThreeLedger', 0); await select(page, defaultId, 0); }
    await delay(150); const after = (await state(page)).graphics;
    assert.equal(after.geometries, baseline.geometries, 'Disposed model geometry must not accumulate in renderer memory');
    assert.equal(after.textures, baseline.textures, 'The environment texture allocation must remain bounded');
    const renders = after.renders; await delay(350); assert.equal((await state(page)).graphics.renders, renders, 'The static inspection scene must stop drawing when unchanged');
    return { replacements: 6, baseline_geometries: baseline.geometries, final_geometries: after.geometries, textures: after.textures, idle_render_count: renders };
  });

  await check('portrait reduced-motion inspection preserves reachable controls and source measurements', async () => {
    const page = await open(await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', deviceScaleFactor: 1 }));
    await waitMounted(page, defaultId, 0);
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1, 'The portrait page must not overflow horizontally');
    await page.locator('[data-view="front"]').click(); assert.equal((await state(page)).view, 'front');
    await page.locator('#catalog-lod').selectOption('2'); await waitMounted(page, defaultId, 2);
    await page.locator('#catalog-download').scrollIntoViewIfNeeded(); assert.equal(await page.locator('#catalog-download').isVisible(), true);
    await page.locator('#catalog-query').fill('derived_INT_StageTrack_5Step');
    await page.locator(modelButton('derived_INT_StageTrack_5Step')).focus(); await page.keyboard.press('Enter');
    await waitMounted(page, 'derived_INT_StageTrack_5Step', 2);
    assert.equal((await state(page)).graphics.mountedNodeNames.filter(n => /^Stage_\d\d_Pad$/.test(n)).length, 5);
    await page.locator('#catalog-query').fill(''); await select(page, defaultId, 0);
    await page.locator('[data-view="iso"]').click(); await page.locator('.catalog-stage').scrollIntoViewIfNeeded();
    await screenshot(page, 'catalog-portrait-reduced-motion');
    return { viewport: { width: 390, height: 844 }, dimensions, keyboard_selected_five_stage_derivative: true };
  });

  await check('short desktop viewport keeps the last result and provenance footer reachable', async () => {
    const page = await open(await context({ viewport: { width: 1440, height: 720 } }), '?mode=proof'); await waitProof(page);
    const ids = await visibleIds(page); await page.locator(modelButton(ids[0])).focus(); await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.assetId), ids.at(-1));
    const last = await page.locator(modelButton(ids.at(-1))).boundingBox();
    assert.ok(last && last.y >= 0 && last.y + last.height <= 722, 'The last keyboard result must enter the short viewport');
    await page.keyboard.press('Enter'); await page.waitForFunction(id => window.__observatoryCatalog.getState().sourceAssetId === id
      && document.getElementById('catalog-loading').hidden, ids.at(-1));
    await waitProof(page);
    await page.locator('.catalog-sidebar-note').scrollIntoViewIfNeeded(); const note = await page.locator('.catalog-sidebar-note').boundingBox();
    assert.ok(note && note.y >= 0 && note.y + note.height <= 722);
    await page.locator('#catalog-download').scrollIntoViewIfNeeded(); const download = await page.locator('#catalog-download').boundingBox();
    assert.ok(download && download.y >= 0 && download.y + download.height <= 722);
    const proofLayout = await page.evaluate(() => {
      const bounds = selector => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height };
      };
      return { poster: bounds('#catalog-poster'), image: bounds('#catalog-proof'),
        caption: bounds('#catalog-proof-note'), footer: bounds('.catalog-stage-footer') };
    });
    for (const [name, bounds] of Object.entries(proofLayout)) assert.ok(bounds.width > 0 && bounds.height > 0, `${name} must have a visible layout box`);
    assert.ok(proofLayout.image.top >= proofLayout.poster.top - 1
      && proofLayout.image.bottom <= proofLayout.poster.bottom + 1, 'The proof image must fit the reserved poster area');
    assert.ok(proofLayout.image.bottom + 8 <= proofLayout.caption.top, 'The proof image and its caption must have a clear vertical gap');
    assert.ok(proofLayout.caption.top >= proofLayout.poster.top - 1
      && proofLayout.caption.bottom <= proofLayout.poster.bottom + 1, 'The caption must fit its reserved poster area');
    assert.ok(proofLayout.caption.bottom + 8 <= proofLayout.footer.top, 'The proof caption must remain separate from the render note and view controls');
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1); await screenshot(page, 'catalog-short-desktop');
    return { viewport: { width: 1440, height: 720 }, final_result_bounds: last, source_note_bounds: note, download_bounds: download, proof_layout: proofLayout };
  });

  await check('the complete read-only browser run has no unhandled errors or source drift', async () => {
    assert.deepEqual(record.page_errors, []); assert.deepEqual(record.external_requests, []); assert.deepEqual(record.mutating_requests, []);
    assert.equal(record.model_loads.filter(item => item.status === 'PASS').length, 120);
    record.finished_head = head(); assert.equal(record.finished_head, record.head, 'The tested Git HEAD must remain frozen throughout qualification');
    record.changed_inputs = [];
    for (const [relative, hash] of Object.entries(record.inputs)) if (sha256(await readFile(path.join(root, relative))) !== hash) record.changed_inputs.push(relative);
    assert.deepEqual(record.changed_inputs, [], 'The exact reviewed source set must remain frozen during the browser run');
    frozen = true;
    return { source_files_rechecked: Object.keys(record.inputs).length, actual_model_loads: 120, external_requests: 0, mutating_requests: 0, unhandled_errors: 0 };
  });
} catch (error) {
  record.fatal_error = String(error?.stack || error).slice(0, 10_000); console.error(error.message);
  try { await screenshot(activePage, 'catalog-fatal-failure'); } catch { /* Browser startup may have failed. */ }
} finally {
  for (const value of contexts) { try { await value.close(); } catch { /* Already closed. */ } }
  try { await browser?.close(); } catch { /* Preserve the original failure. */ }
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  clearTimeout(deadline); finalize(); await save();
  console.log(JSON.stringify({ status: record.status, cases_passed: record.passed, cases_failed: record.failed,
    actual_model_loads_passed: record.model_loads_passed, actual_model_loads_failed: record.model_loads_failed,
    unique_models_rendered: record.unique_models_rendered, fatal_failures: record.fatal_failures, output }));
  if (record.status !== 'PASS') process.exitCode = 1;
}
