// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Real-browser qualification of the public fixture interface. No native sources,
// provider credentials or consequential effects are used by this runner.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer } from './serve.mjs';
import { applyEvents, applySnapshot } from '../web/contracts/world-state.js';
import { selectWorld } from '../web/contracts/world-selectors.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.OBSERVATORY_BROWSER_OUTPUT
  ? path.resolve(process.env.OBSERVATORY_BROWSER_OUTPUT)
  : await mkdtemp(path.join(os.tmpdir(), 'observatory-browser-'));
await mkdir(output, { recursive: true });
const record = {
  format: 'observatory-journey-browser/v1', status: 'RUNNING',
  scope: 'Actual headless Chromium; synthetic local fixture; software WebGL and responsive viewport emulation',
  started_at: new Date().toISOString(), node: process.version,
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  working_tree_changed: Boolean(execFileSync('git', ['status', '--porcelain', '--', '.'], { cwd: root, encoding: 'utf8' }).trim()),
  browser_started: false, physical_device: false, hardware_gpu: false,
  native_sources: false, live_actions: false, formal_accessibility_conformance: false,
  inputs: {}, cases: [], screenshots: [], page_errors: [], external_requests: [],
  parity_checkpoints: 0, viewports: [], software_webgl: null,
};
let browser;
let server;
let origin;
let cacheServer;
let cacheOrigin;
let activePage;
let sharedPage;
const contexts = [];
const scenarios = JSON.parse(await readFile(path.join(root, 'fixtures/creative-work-v1/scenarios.json'), 'utf8')).scenarios;
const atlas = JSON.parse(await readFile(path.join(root, 'web/fixtures/bull-atlas.v1.json'), 'utf8'));
const byVariant = new Map(scenarios.map(scenario => [scenario.variant, scenario]));
const ROOM = slug => `creative:room:${slug}`;
const JOB = slug => `creative:original:${slug}`;
const ARTIFACT = slug => `creative:${slug}`;
const selector = (kind, id) => `[data-${kind}=${JSON.stringify(id)}]`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function pinInputs(relative) {
  const absolute = path.join(root, relative);
  for (const entry of await readdir(absolute, { withFileTypes: true })) {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await pinInputs(child);
    else if (entry.isFile()) record.inputs[child] = createHash('sha256').update(await readFile(path.join(root, child))).digest('hex');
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
  try {
    const detail = await run();
    record.cases.push({ name, status: 'PASS', duration_ms: Math.round(performance.now() - started), ...(detail ? { detail } : {}) });
    console.log(`PASS ${name}`);
    return true;
  } catch (error) {
    const failure = { name, status: 'FAIL', duration_ms: Math.round(performance.now() - started), error: String(error?.stack || error).slice(0, 6000) };
    record.cases.push(failure);
    console.error(`FAIL ${name}: ${error.message}`);
    try { await screenshot(activePage, `failure-${name}`); } catch { /* Preserve the original failure. */ }
    // A failed isolated case must not retain a modal/context and block unrelated
    // cases. Dismiss via the real keyboard handler; never mutate application state.
    try {
      if (activePage && activePage !== sharedPage && !activePage.isClosed()) await activePage.context().close();
      if (sharedPage && !sharedPage.isClosed()) {
        activePage = sharedPage;
        for (let attempt = 0; attempt < 5 && await sharedPage.locator('dialog[open]').count(); attempt++) await sharedPage.keyboard.press('Escape');
        assert.equal(await sharedPage.locator('dialog[open]').count(), 0, 'Failure cleanup must dismiss open modals');
      }
    } catch (cleanupError) { failure.cleanup_error = String(cleanupError.message).slice(0, 1000); }
    return false;
  }
}
async function context(options = {}, { intercept = true, allowedOrigin = origin } = {}) {
  const result = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
  contexts.push(result);
  record.viewports.push({ viewport: options.viewport || { width: 1440, height: 1000 }, reducedMotion: options.reducedMotion || 'no-preference', isMobile: Boolean(options.isMobile), hasTouch: Boolean(options.hasTouch) });
  if (intercept) await result.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === allowedOrigin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    record.external_requests.push({ method: route.request().method(), url: `${url.origin}${url.pathname}` });
    return route.abort('blockedbyclient');
  });
  else result.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== allowedOrigin && !['data:', 'blob:'].includes(url.protocol)) record.external_requests.push({ method: request.method(), url: `${url.origin}${url.pathname}` });
  });
  result.on('page', page => page.on('pageerror', error => record.page_errors.push(String(error.message))));
  return result;
}
async function open(contextValue, query = '', baseURL = origin) {
  const page = await contextValue.newPage();
  activePage = page;
  page.setDefaultTimeout(10_000);
  await page.goto(`${baseURL}/journey.html${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.spawnJourney?.getState().mode === 'fixture');
  await page.locator('#journey-load').waitFor({ state: 'hidden' });
  return page;
}
const state = page => page.evaluate(() => window.spawnJourney.getState());
const projection = page => page.evaluate(() => window.spawnJourney.getProjection());
async function selectScenario(page, variant) {
  await page.locator('#journey-scenario').selectOption(variant);
  await page.waitForFunction(expected => {
    const state = window.spawnJourney.getState();
    return state.scenario === expected && state.cursor === 0;
  }, variant);
}
async function seek(page, cursor) {
  await page.locator('#journey-cursor').evaluate((input, value) => {
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, cursor);
  await page.waitForFunction(expected => window.spawnJourney.getState().cursor === expected, cursor);
}
async function selectRoom(page, slug) {
  const id = ROOM(slug);
  await page.locator(`#journey-rooms ${selector('room', id)}`).click();
  assert.equal((await state(page)).selectedRoom, id);
}
async function selectZone(page, zone) {
  await page.locator(`#journey-zones ${selector('zone', zone)}`).click();
  assert.equal((await state(page)).selectedZone, zone);
}
async function selectJob(page, slug) {
  await selectZone(page, 'work');
  await page.locator(`#journey-detail ${selector('job', JOB(slug))}`).first().click();
  assert.equal((await state(page)).selectedJob, JOB(slug));
}
async function selectArtifact(page, slug) {
  await page.locator(`#journey-detail ${selector('artifact', ARTIFACT(slug))}`).first().click();
  await page.locator('#artifact-dialog').waitFor({ state: 'visible' });
  assert.equal((await state(page)).selectedArtifact, ARTIFACT(slug));
}
async function closeArtifact(page) {
  if (await page.locator('#artifact-dialog').isVisible()) await page.locator('#close-artifact').click();
  await page.locator('#artifact-dialog').waitFor({ state: 'hidden' });
}
function expectedProjection(scenario, cursor) {
  let next = applySnapshot(null, scenario.snapshot);
  if (cursor) next = applyEvents(next, scenario.events.slice(0, cursor));
  return selectWorld(next);
}
function artifactCursor(id) {
  const scenario = byVariant.get('success');
  return scenario.events.findIndex(event => event.changes.some(change => change.op === 'put_entity' && change.entity.ref.id === id)) + 1;
}
async function assertArtifactImages(page, expected) {
  await page.waitForFunction(count => {
    const images = [...document.querySelectorAll('#artifact-preview img')];
    return images.length === count && images.every(image => image.complete && image.naturalWidth === 320 && image.naturalHeight === 180);
  }, expected);
  for (let index = 0; index < expected; index++) assert.equal(await page.locator('#artifact-preview img').nth(index).isVisible(), true, 'Decoded images must also be visibly presented');
  const descriptions = await page.locator('#artifact-preview img').evaluateAll(images => images.map(image => image.alt));
  assert.ok(descriptions.every(value => value.length > 12), 'All preview images need meaningful semantic descriptions');
}
async function waitForRenderIdle(page) {
  let previous = null, unchanged = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    const stats = await page.evaluate(() => window.spawnJourney.getStats());
    assert.ok(stats?.renderCount > 0, 'Entered-room screenshot requires an actual render');
    unchanged = stats.renderCount === previous ? unchanged + 1 : 0;
    if (unchanged >= 3) return;
    previous = stats.renderCount;
    await delay(100);
  }
  throw new Error('The entered room did not settle for its evidence screenshot');
}

try {
  for (const relative of ['web/journey', 'web/contracts', 'web/fixtures', 'web/vendor']) await pinInputs(relative);
  for (const relative of ['web/journey.html', 'web/style.css', 'scripts/serve.mjs', 'scripts/check-journey-browser.mjs', 'fixtures/creative-work-v1/scenarios.json', 'fixtures/creative-work-v1/corpus.json']) {
    record.inputs[relative] = createHash('sha256').update(await readFile(path.join(root, relative))).digest('hex');
  }
  const configuredModule = process.env.OBSERVATORY_PLAYWRIGHT_MODULE;
  assert.ok(configuredModule && path.isAbsolute(configuredModule), 'OBSERVATORY_PLAYWRIGHT_MODULE must be the absolute pinned Playwright module file');
  const packageMetadata = JSON.parse(await readFile(path.join(path.dirname(configuredModule), 'package.json'), 'utf8'));
  assert.equal(packageMetadata.version, '1.62.1', 'Browser qualification uses the reviewed Playwright version');
  record.playwright = packageMetadata.version;
  const { chromium } = await import(pathToFileURL(configuredModule).href);
  server = await createPreviewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  cacheServer = await createPreviewServer({ cacheableDocuments: true });
  await new Promise((resolve, reject) => { cacheServer.once('error', reject); cacheServer.listen(0, '127.0.0.1', resolve); });
  cacheOrigin = `http://127.0.0.1:${cacheServer.address().port}`;
  const headers = await Promise.all([origin + '/journey.html', cacheOrigin + '/journey.html', cacheOrigin + '/journey/app.js'].map(async url => {
    const response = await fetch(url, { method: 'HEAD' }); assert.equal(response.status, 200); return response.headers.get('cache-control');
  }));
  assert.deepEqual(headers, ['no-store', 'private, max-age=0, must-revalidate', 'no-store']);
  record.lifecycle_fixture = { default_document_cache_control: headers[0], cached_return_document_cache_control: headers[1],
    asset_cache_control: headers[2], separate_local_server: true, network_interception: false, production_host_headers_qualified: false };
  // One bounded launch attempt. Missing or disallowed browser execution is a
  // failed qualification, never a skipped case represented as a pass.
  browser = await chromium.launch({
    headless: true, channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'],
    ...(process.env.OBSERVATORY_CHROMIUM_EXECUTABLE ? { executablePath: process.env.OBSERVATORY_CHROMIUM_EXECUTABLE } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], timeout: 30_000,
  });
  record.browser_started = true;
  record.browser = await browser.version();
  record.browser_channel = 'chromium';
  const desktop = await context();
  const page = await open(desktop);
  sharedPage = page;
  await check('desktop actual WebGL and initial inputs', async () => {
    const badge = page.locator('.fixture-badge');
    assert.equal(await badge.isVisible(), true, 'Fixture provenance must be visible');
    // innerText includes CSS text-transform. Preserve the exact semantic label
    // while accepting the deliberate uppercase visual treatment.
    assert.equal((await badge.textContent()).trim(), 'Fixture world');
    assert.equal((await badge.innerText()).trim().toLowerCase(), 'fixture world');
    await page.waitForFunction(() => window.spawnJourney.getState().renderer === '3d' && window.spawnJourney.getStats()?.renderCount > 0);
    const stats = await page.evaluate(() => window.spawnJourney.getStats());
    record.software_webgl = stats.webgl;
    assert.ok(stats.webgl?.version?.includes('WebGL'), 'Actual GL context is required');
    assert.match(stats.webgl.unmaskedRenderer || stats.webgl.renderer, /swiftshader|llvmpipe|software/i, 'The retained result must identify its software renderer');
    assert.deepEqual((await state(page)).visibleArtifactIds.slice().sort(), ['creative:brief', 'creative:edit-mask', 'creative:source-footage', 'creative:source-frame'].sort());
    assert.equal(await page.locator('#journey-rooms [data-room]').count(), 5);
    assert.equal((await projection(page)).entities.filter(entity => entity.ref.kind === 'job').length, 0);
    await screenshot(page, 'journey-desktop');
    return { renderer: stats.webgl, actual_render_count: stats.renderCount };
  });
  // A WebGL-specific failure remains a failed case, while the already loaded
  // semantic interface can still supply independent evidence below.

  await check('all eight scenarios and all replay checkpoints match shared state', async () => {
    for (const scenario of scenarios) {
      await selectScenario(page, scenario.variant);
      for (let cursor = 0; cursor <= scenario.events.length; cursor++) {
        await seek(page, cursor);
        assert.deepEqual(await projection(page), expectedProjection(scenario, cursor), `${scenario.variant} cursor ${cursor}`);
        record.parity_checkpoints++;
      }
    }
    assert.equal(record.parity_checkpoints, 81);
    return { scenarios: scenarios.length, checkpoints: record.parity_checkpoints };
  });

  await check('restoration comparison preserves source mask and candidate identity', async () => {
    const assertNeutralCandidateDescription = async figure => {
      assert.equal(await figure.count(), 1);
      const caption = figure.locator('figcaption');
      await caption.waitFor({ state: 'visible' });
      const descriptions = [await caption.innerText(), await figure.locator('img').getAttribute('alt')];
      for (const description of descriptions) {
        assert.ok(description?.trim().length > 12, 'Candidate image needs a meaningful visual description');
        assert.doesNotMatch(description, /\b(?:accepted|acceptance|approved|approval)\b/i, 'Candidate captions and alt text must describe the image; review decisions belong to the separate current evidence');
        assert.doesNotMatch(description, /\b(?:request(?:s|ed)?\s+(?:a\s+)?correction|rejected)\b/i, 'Candidate descriptions must not announce a later correction decision');
      }
    };
    await selectScenario(page, 'success');
    await seek(page, artifactCursor(ARTIFACT('candidate-1')));
    await selectRoom(page, 'grain');
    await selectJob(page, 'restoration');
    assert.equal((await state(page)).selectedTaskStatus, 'returned');
    await selectArtifact(page, 'candidate-1');
    await assertArtifactImages(page, 1);
    await assertNeutralCandidateDescription(page.locator('#artifact-preview figure'));
    await page.locator('#artifact-related').getByText(/No human decision for this exact artifact revision is retained at this checkpoint/).waitFor({ state: 'visible' });
    await closeArtifact(page);

    await seek(page, artifactCursor(ARTIFACT('corrected-master')));
    assert.equal((await state(page)).selectedTaskStatus, 'returned');
    await page.locator('#compare-restoration').click();
    await assertArtifactImages(page, 3);
    const candidateFigure = page.locator('#artifact-preview figure').filter({ has: page.getByRole('heading', { name: 'Current candidate', exact: true }) });
    const candidateReview = page.locator('#artifact-metadata .facts > div').filter({ has: page.getByText('Candidate review', { exact: true }) }).locator('dd');
    await assertNeutralCandidateDescription(candidateFigure);
    await candidateReview.waitFor({ state: 'visible' });
    assert.match((await candidateReview.innerText()).trim(), /^pending$/i);
    await page.locator('#artifact-related').getByText(/No human decision for this exact artifact revision is retained at this checkpoint/).waitFor({ state: 'visible' });
    const dialog = await page.locator('#artifact-dialog').innerText();
    for (const id of [ARTIFACT('source-frame'), ARTIFACT('edit-mask'), ARTIFACT('corrected-master')]) {
      const artifact = (await projection(page)).entities.find(entity => entity.ref.id === id);
      assert.ok(dialog.includes(artifact.payload.sha256), `Comparison exposes exact digest for ${id}`);
    }
    await screenshot(page, 'journey-restoration-comparison');
    await closeArtifact(page);
    await seek(page, artifactCursor(ARTIFACT('review-2')));
    assert.equal((await state(page)).selectedTaskStatus, 'accepted');
    assert.match(await page.locator('#journey-detail').innerText(), /unsettled/i);
    await page.locator('#compare-restoration').click();
    await assertArtifactImages(page, 3);
    await assertNeutralCandidateDescription(candidateFigure);
    await candidateReview.waitFor({ state: 'visible' });
    assert.match((await candidateReview.innerText()).trim(), /^accepted$/i);
    await page.locator('#artifact-related').getByRole('heading', { name: 'Decisions for this exact revision', exact: true }).waitFor({ state: 'visible' });
    await page.locator('#artifact-related').getByText(/^accept — /i).waitFor({ state: 'visible' });
    await closeArtifact(page);
  });

  await check('mismatched comparison deep link preserves the requested older candidate', async () => {
    const isolated = await context();
    const query = new URLSearchParams({ renderer: 'diagram', scenario: 'success', cursor: '8', room: ROOM('grain'), task: JOB('restoration'), artifact: ARTIFACT('candidate-1'), compare: 'restoration' });
    const older = await open(isolated, `?${query}`);
    await older.locator('#artifact-dialog').waitFor({ state: 'visible' });
    await assertArtifactImages(older, 1);
    const current = await state(older);
    assert.equal(current.selectedArtifact, ARTIFACT('candidate-1'));
    assert.equal(current.comparison, false);
    assert.equal(current.selectedTaskStatus, 'accepted', 'The current task may be accepted while this older candidate remains rejected');
    const view = await projection(older);
    const candidate = view.entities.find(entity => entity.ref.id === ARTIFACT('candidate-1'));
    const metadata = await older.locator('#artifact-metadata').innerText();
    assert.ok(metadata.includes(candidate.ref.id)); assert.ok(metadata.includes(candidate.payload.sha256));
    assert.ok(!metadata.includes(ARTIFACT('corrected-master')));
    assert.match(await older.locator('#artifact-related').innerText(), /request correction/i);
    assert.equal(new URL(older.url()).searchParams.get('artifact'), ARTIFACT('candidate-1'));
    assert.equal(new URL(older.url()).searchParams.has('compare'), false);
    await closeArtifact(older); await isolated.close(); activePage = page;
  });

  for (const navigation of ['cached-back', 'reload']) await check(`native ${navigation} preserves exact restoration comparison in both renderer modes`, async () => {
    const results = [];
    for (const renderer of ['3d', 'diagram']) {
      // Use real browser history with full Chromium. Interception is disabled
      // for these contexts. Only the cached-Back fixture changes HTML headers;
      // the reload control uses the default no-store preview without changes.
      const baseURL = navigation === 'cached-back' ? cacheOrigin : origin;
      const isolated = await context({ reducedMotion: 'reduce' }, { intercept: false, allowedOrigin: baseURL });
      await isolated.addInitScript(() => {
        window.__journeyLifecycle = { id: `${performance.timeOrigin}:${Math.random()}`, shows: [], hides: [] };
        addEventListener('pageshow', event => window.__journeyLifecycle.shows.push({ persisted: event.persisted, trusted: event.isTrusted }));
        addEventListener('pagehide', event => window.__journeyLifecycle.hides.push({ persisted: event.persisted, trusted: event.isTrusted }));
      });
      const cached = await open(isolated, renderer === 'diagram' ? '?renderer=diagram' : '', baseURL);
      await cached.waitForFunction(mode => window.spawnJourney.getState().renderer === mode, renderer);
      await seek(cached, artifactCursor(ARTIFACT('corrected-master'))); await selectRoom(cached, 'grain'); await selectJob(cached, 'restoration');
      await cached.locator('#compare-restoration').click(); await assertArtifactImages(cached, 3);
      const before = await state(cached), originalURL = cached.url(), documentId = await cached.evaluate(() => window.__journeyLifecycle.id);
      const expectedArtifacts = (await projection(cached)).entities.filter(entity => [ARTIFACT('source-frame'), ARTIFACT('edit-mask'), ARTIFACT('corrected-master')].includes(entity.ref.id))
        .map(entity => ({ id: entity.ref.id, revision: entity.payload.revision, sha256: entity.payload.sha256 }));
      assert.equal(expectedArtifacts.length, 3); assert.equal(before.selectedArtifact, ARTIFACT('corrected-master')); assert.equal(before.comparison, true);
      if (navigation === 'cached-back') {
        await cached.goto(baseURL + '/index.html?journey-cache-check', { waitUntil: 'domcontentloaded' });
        await cached.goBack({ waitUntil: 'commit' });
      } else await cached.reload({ waitUntil: 'domcontentloaded' });
      await cached.waitForFunction(() => window.spawnJourney?.getState().mode === 'fixture');
      await cached.waitForFunction(() => window.__journeyLifecycle.shows.length > 0);
      if (navigation === 'cached-back') await cached.waitForFunction(id => window.__journeyLifecycle.id !== id || window.__journeyLifecycle.shows.some(event => event.persisted && event.trusted), documentId);
      const lifecycle = await cached.evaluate(() => ({ ...window.__journeyLifecycle, navigationType: performance.getEntriesByType('navigation')[0]?.type,
        notRestored: performance.getEntriesByType('navigation')[0]?.notRestoredReasons?.toJSON?.() || null }));
      if (navigation === 'cached-back') {
        assert.equal(lifecycle.id, documentId, `The same cached ${renderer} document must return: ${JSON.stringify(lifecycle.notRestored)}`);
        assert.ok(lifecycle.hides.some(event => event.persisted && event.trusted), 'The browser must cache the actual departing document');
        assert.ok(lifecycle.shows.some(event => event.persisted && event.trusted), 'A trusted persisted pageshow must occur; a reload or synthetic event is insufficient');
      } else {
        assert.notEqual(lifecycle.id, documentId, 'Reload must initialize a different document');
        assert.equal(lifecycle.navigationType, 'reload');
        assert.ok(lifecycle.shows.some(event => !event.persisted && event.trusted), 'A trusted new-document pageshow is required');
        assert.ok(!lifecycle.shows.some(event => event.persisted), 'Reload must not be counted as cached return');
      }
      await cached.locator('#artifact-dialog').waitFor({ state: 'visible' }); await assertArtifactImages(cached, 3);
      await cached.waitForFunction(mode => window.spawnJourney.getState().renderer === mode, renderer);
      const after = await state(cached);
      for (const key of ['scenario', 'cursor', 'selectedRoom', 'selectedJob', 'selectedArtifact', 'comparison']) assert.equal(after[key], before[key], `${navigation} preserves ${key}`);
      assert.equal(cached.url(), originalURL);
      const text = await cached.locator('#artifact-dialog').innerText();
      for (const artifact of expectedArtifacts) { assert.ok(text.includes(artifact.id)); assert.ok(text.includes(artifact.sha256)); }
      if (renderer === '3d') { await cached.waitForFunction(() => window.spawnJourney.getStats()?.renderCount > 0); assert.equal(await cached.locator('#journey-world canvas').count(), 1); }
      await screenshot(cached, `journey-${navigation}-${renderer}-comparison`);
      await cached.locator('#close-artifact').click(); await cached.locator('#artifact-dialog').waitFor({ state: 'hidden' });
      assert.equal(await cached.evaluate(() => document.activeElement.id), 'compare-restoration', 'Close restores focus to the reconstructed comparison control');
      results.push({ renderer, lifecycle, artifact: after.selectedArtifact, comparisons: expectedArtifacts });
      await isolated.close(); activePage = page;
    }
    return { navigation, document_cache_control: navigation === 'cached-back' ? record.lifecycle_fixture.cached_return_document_cache_control : record.lifecycle_fixture.default_document_cache_control, actual_returns: results };
  });

  await check('accepted coverage audit exposes its exact task artifact link', async () => {
    await closeArtifact(page); await selectScenario(page, 'success');
    await seek(page, artifactCursor(ARTIFACT('coverage-audit')));
    await selectRoom(page, 'splice'); await selectJob(page, 'coverage-audit');
    assert.equal((await state(page)).selectedTaskStatus, 'accepted');
    const taskSection = page.locator('#journey-detail .detail-section').filter({ has: page.getByRole('heading', { name: 'Current task record', exact: true }) });
    const outputLink = taskSection.locator(selector('artifact', ARTIFACT('coverage-audit')));
    assert.equal(await outputLink.count(), 1, 'The selected task must link its artifact_id independently of the shared archive');
    await outputLink.click();
    await page.waitForFunction(() => document.querySelector('#artifact-preview pre')?.textContent.includes('fixture'));
    await page.locator('#artifact-preview pre').waitFor({ state: 'visible' });
    assert.equal((await state(page)).selectedArtifact, ARTIFACT('coverage-audit'));
    const expected = JSON.parse(await readFile(path.join(root, 'fixtures/creative-work-v1/artifacts/coverage-audit.json'), 'utf8'));
    assert.deepEqual(JSON.parse(await page.locator('#artifact-preview pre').textContent()), expected);
    await closeArtifact(page);
  });

  await check('method destination displays the severed source channel independently of release requirements', async () => {
    await closeArtifact(page);
    for (const variant of ['success', 'method-import-severed']) {
      await selectScenario(page, variant); await seek(page, byVariant.get(variant).events.length);
      await selectRoom(page, 'method-destination');
      const room = (await projection(page)).entities.find(entity => entity.ref.id === ROOM('method-destination'));
      assert.equal(room.payload.source_live_access, 'severed');
      assert.equal(room.axes.lifecycle, 'inactive');
      for (const zone of ['work', 'memory']) {
        await selectZone(page, zone);
        const sourceChannel = page.locator('#journey-detail .facts > div').filter({ has: page.getByText('Source channel', { exact: true }) }).locator('dd');
        await sourceChannel.waitFor({ state: 'visible' });
        assert.equal((await sourceChannel.innerText()).trim(), 'severed');
      }
      const detail = await page.locator('#journey-detail').innerText();
      assert.match(detail, /Live source required/i); assert.match(detail, /Inherited authority/i); assert.match(detail, /None/i);
      assert.ok(detail.includes('creative:method:restoration:v1'));
    }
  });

  await check('contribution integration and CLIPS output retain separate identities', async () => {
    await closeArtifact(page);
    await selectScenario(page, 'success');
    await seek(page, byVariant.get('success').events.length);
    const view = await projection(page);
    for (const id of ['restoration-contribution', 'shot-board', 'animatic', 'footage-selection', 'teaser']) assert.ok(view.entities.some(entity => entity.ref.id === ARTIFACT(id)));
    await selectRoom(page, 'clips');
    await selectJob(page, 'clips');
    await selectArtifact(page, 'teaser');
    await page.waitForFunction(() => {
      const video = document.querySelector('#artifact-preview video');
      return video?.readyState >= 2 && Number.isFinite(video.duration);
    });
    const video = page.locator('#artifact-preview video');
    const caption = page.locator('#artifact-preview figcaption');
    await caption.waitFor({ state: 'visible' });
    for (const description of [await caption.innerText(), await video.getAttribute('aria-label')]) {
      assert.match(description, /\bselected animatic\b/i, 'The preview identifies the exact selected source');
      assert.doesNotMatch(description, /\bapproved animatic\b/i, 'Selecting a source does not establish its human approval');
    }
    assert.equal(await video.getAttribute('controls') !== null, true);
    const media = await video.evaluate(element => ({ duration: element.duration, tracks: element.querySelectorAll('track[kind="captions"],track[kind="subtitles"]').length, autoplay: element.autoplay }));
    assert.ok(Math.abs(media.duration - 3) < 0.15, 'Three-second retained teaser');
    assert.equal(media.autoplay, false);
    assert.ok(media.tracks > 0, 'Caption track is mounted');
    await video.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('#artifact-preview video')?.currentTime > 0.05);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => [...document.querySelector('#artifact-preview video').textTracks].some(track => track.cues?.length > 0));
    const text = await page.locator('#artifact-dialog').innerText();
    assert.match(text, /2000|2\.000|2(?:\.0)?\s*s/);
    assert.match(text, /5000|5\.000|5(?:\.0)?\s*s/);
    await screenshot(page, 'journey-clips-output');
    await closeArtifact(page);
    return media;
  });

  await check('cancelled failed refused queued and unknown remain distinct in the inspector', async () => {
    await closeArtifact(page);
    for (const variant of ['receiver-offline', 'use-time-refusal', 'cancelled-obligation', 'corrupted-return', 'unknown-reconciliation']) {
      const scenario = byVariant.get(variant);
      await selectScenario(page, variant);
      await seek(page, scenario.events.length);
      await selectRoom(page, 'grain');
      await selectJob(page, 'restoration');
      assert.equal((await state(page)).selectedTaskStatus, scenario.expected.restoration_status);
      assert.ok(!(await state(page)).visibleArtifactIds.includes(ARTIFACT('teaser')));
      if (variant === 'cancelled-obligation') {
        const obligation = (await projection(page)).entities.find(entity => entity.ref.kind === 'obligation');
        assert.equal(obligation.payload.atomic, '3');
        assert.equal(obligation.payload.settlement, 'unsettled');
        await selectZone(page, 'resources');
        const text = await page.locator('#journey-detail').innerText();
        assert.match(text, /3/); assert.match(text, /unsettled/i);
      }
    }
  });

  await check('keyboard room selection history and interior return preserve context', async () => {
    await page.goto(`${origin}/journey.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.spawnJourney?.getState().mode === 'fixture');
    await selectRoom(page, 'splice');
    const grain = page.locator(`#journey-rooms ${selector('room', ROOM('grain'))}`);
    await grain.focus(); await page.keyboard.press('Enter');
    assert.equal((await state(page)).selectedRoom, ROOM('grain'));
    await page.goBack();
    await page.waitForFunction(() => window.spawnJourney.getState().selectedRoom === 'creative:room:splice');
    await page.goForward();
    await page.waitForFunction(() => window.spawnJourney.getState().selectedRoom === 'creative:room:grain');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.spawnJourney?.getState().selectedRoom === 'creative:room:grain');
    await page.locator('#enter-room').click();
    assert.equal((await state(page)).interior, true);
    if ((await state(page)).renderer === '3d') {
      await page.waitForFunction(() => window.spawnJourney.getStats()?.enteredRoom === 'creative:room:grain');
      await waitForRenderIdle(page);
      await screenshot(page, 'journey-grain-interior');
    }
    await page.locator('#enter-room').click();
    assert.equal((await state(page)).interior, false);
    assert.equal((await state(page)).selectedRoom, ROOM('grain'));
    await page.locator('#open-coverage').focus(); await page.keyboard.press('Enter');
    await page.locator('#coverage-dialog').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#coverage-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'open-coverage');
  });

  await check('room local ports select the shared exchange context', async () => {
    await selectScenario(page, 'success'); await seek(page, 8);
    await selectRoom(page, 'grain'); await selectZone(page, 'exchange');
    for (const port of ['IN', 'OUT', 'ECON', 'GOV']) {
      await page.locator(`#journey-detail ${selector('port', port)}`).click();
      const current = await state(page);
      assert.equal(current.selectedPort, port); assert.equal(current.selectedRoom, ROOM('grain'));
    }
  });

  await check('atlas exposes all workflow lengths and both exact five-stage definitions', async () => {
    await page.locator('#open-atlas').click();
    await page.waitForFunction(() => document.querySelectorAll('#atlas-list [data-blueprint]').length === 100);
    for (const length of [3, 4, 5]) {
      await page.locator('#atlas-length').selectOption(String(length));
      const expected = atlas.rooms.filter(room => room.stages.length === length);
      assert.equal(await page.locator('#atlas-list [data-blueprint]').count(), expected.length);
      for (const blueprint of length === 5 ? expected : expected.slice(0, 1)) {
        await page.locator(`#atlas-list ${selector('blueprint', blueprint.id)}`).click();
        const ids = await page.locator('#atlas-detail [data-stage]').evaluateAll(elements => elements.map(element => element.dataset.stage));
        assert.deepEqual(ids, blueprint.stages.map(stage => stage.id));
        const text = await page.locator('#atlas-detail').innerText();
        assert.ok(text.includes(blueprint.definition_hash));
        for (const stage of blueprint.stages) {
          const row = page.locator(`#atlas-detail ${selector('stage', stage.id)}`);
          await row.scrollIntoViewIfNeeded();
          assert.equal(await row.isVisible(), true, `${blueprint.id} ${stage.id} must be visible`);
          const stageText = await row.innerText();
          for (const value of [stage.id, stage.contributor, stage.evidence]) assert.ok(stageText.includes(value));
        }
      }
    }
    assert.deepEqual(atlas.rooms.filter(room => room.stages.length === 5).map(room => room.id).sort(), ['EMBER-51', 'PETTY-25']);
    await page.locator('#close-atlas').click();
  });

  await check('diagram switch preserves selection cursor and semantic evidence', async () => {
    await selectScenario(page, 'success'); await seek(page, 8);
    await selectRoom(page, 'grain'); await selectJob(page, 'restoration');
    const before = await projection(page);
    await page.waitForFunction(() => window.spawnJourney.getState().renderer === '3d');
    await page.locator('#toggle-diagram').click();
    await page.waitForFunction(() => window.spawnJourney.getState().renderer === 'diagram');
    assert.deepEqual(await projection(page), before);
    const current = await state(page);
    assert.equal(current.selectedRoom, ROOM('grain')); assert.equal(current.selectedJob, JOB('restoration')); assert.equal(current.cursor, 8);
    const expectedEdges = before.edges.filter(edge => edge.ref.kind === 'observed_exchange').map(edge => ({ id: edge.ref.id, source: edge.source.id, target: edge.target.id })).sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(expectedEdges.length, 3, 'Cursor 8 retains three distinct directed exchanges');
    const edgePaths = page.locator('#journey-diagram path.diagram-edge');
    assert.equal(await edgePaths.count(), expectedEdges.length);
    for (let index = 0; index < expectedEdges.length; index++) assert.equal(await edgePaths.nth(index).isVisible(), true, 'Each exchange path must be visibly rendered');
    const geometry = await page.locator('#journey-diagram svg').evaluate(drawing => {
      const point = value => ({ x: value.x, y: value.y });
      const rooms = Object.fromEntries([...drawing.querySelectorAll('[data-diagram-room]')].map(room => {
        const box = room.getBBox();
        return [room.dataset.diagramRoom, { x: box.x, y: box.y, width: box.width, height: box.height }];
      }));
      const edges = [...drawing.querySelectorAll('path.diagram-edge')].map(edge => {
        const length = edge.getTotalLength(), markerRef = edge.getAttribute('marker-end');
        const markerId = /^url\(#([^)]*)\)$/.exec(markerRef || '')?.[1];
        const marker = markerId && drawing.querySelector(`#${CSS.escape(markerId)}`);
        const markerPath = marker?.querySelector('path'), style = getComputedStyle(edge), markerStyle = markerPath && getComputedStyle(markerPath);
        return {
          id: edge.dataset.edge, source: edge.dataset.source, target: edge.dataset.target,
          start: point(edge.getPointAtLength(0)), end: point(edge.getPointAtLength(length)), midpoint: point(edge.getPointAtLength(length / 2)),
          markerVisible: Boolean(marker && marker.markerWidth.baseVal.value > 0 && marker.markerHeight.baseVal.value > 0 && markerPath?.getBBox().width > 0 && markerStyle.fill !== 'none' && Number(markerStyle.opacity) > 0 && style.stroke !== 'none' && Number(style.opacity) > 0),
        };
      });
      return { rooms, edges };
    });
    assert.deepEqual(geometry.edges.map(({ id, source, target }) => ({ id, source, target })).sort((a, b) => a.id.localeCompare(b.id)), expectedEdges);
    const clearance = (point, box) => Math.hypot(Math.max(box.x - point.x, 0, point.x - box.x - box.width), Math.max(box.y - point.y, 0, point.y - box.y - box.height));
    const endpointClearances = [];
    for (const edge of geometry.edges) {
      assert.equal(edge.markerVisible, true, `${edge.id} must retain a painted arrowhead`);
      for (const [point, room] of [[edge.start, edge.source], [edge.end, edge.target]]) {
        assert.ok(geometry.rooms[room], `${edge.id} refers to a displayed room`);
        const distance = clearance(point, geometry.rooms[room]); endpointClearances.push(distance);
        assert.ok(distance >= 5 && distance <= 12, `${edge.id} endpoint must sit visibly outside its room rectangle; measured ${distance} SVG units`);
      }
    }
    const reciprocalSeparations = [];
    for (let left = 0; left < geometry.edges.length; left++) {
      for (let right = left + 1; right < geometry.edges.length; right++) {
        const a = geometry.edges[left], b = geometry.edges[right];
        if (a.source === b.target && a.target === b.source) {
          const separation = Math.hypot(a.midpoint.x - b.midpoint.x, a.midpoint.y - b.midpoint.y);
          assert.ok(separation >= 10, `Reciprocal exchanges need visibly distinct lanes; measured ${separation} SVG units`);
          reciprocalSeparations.push(separation);
        }
      }
    }
    assert.equal(reciprocalSeparations.length, 1, 'The restoration request and return form one reciprocal pair');
    await screenshot(page, 'journey-diagram');
    return { rendered_exchanges: geometry.edges.length, endpoint_clearances_svg: endpointClearances, reciprocal_midpoint_separations_svg: reciprocalSeparations };
  });

  await check('explicit diagram route avoids WebGL modules and preserves direct task selection', async () => {
    const semantic = await context(); const requested = [];
    semantic.on('request', request => requested.push(new URL(request.url()).pathname));
    const url = new URLSearchParams({ renderer: 'diagram', scenario: 'success', cursor: '8', room: ROOM('grain'), zone: 'work', task: JOB('restoration') });
    const textPage = await open(semantic, `?${url}`);
    const current = await state(textPage);
    assert.equal(current.renderer, 'diagram'); assert.equal(current.cursor, 8);
    assert.equal(current.selectedRoom, ROOM('grain')); assert.equal(current.selectedJob, JOB('restoration'));
    assert.equal(current.selectedTaskStatus, 'accepted');
    assert.equal(await textPage.evaluate(() => window.spawnJourney.getStats()), null);
    assert.equal(await textPage.locator('#journey-world canvas').count(), 0);
    assert.ok(!requested.some(value => /\/journey\/scene\.js$|\/vendor\/three/.test(value)), 'Semantic entry must not load the heavyweight renderer');
    await textPage.locator('#compare-restoration').click();
    await assertArtifactImages(textPage, 3);
    await screenshot(textPage, 'journey-semantic-comparison');
    await closeArtifact(textPage);
    await semantic.close(); activePage = page;
  });

  await check('future artifact deep link cannot fetch or reveal a later output', async () => {
    const isolated = await context(); const requests = [];
    isolated.on('request', request => requests.push(new URL(request.url()).pathname));
    const query = new URLSearchParams({ renderer: 'diagram', scenario: 'success', cursor: '0', room: ROOM('clips'), artifact: ARTIFACT('teaser') });
    const early = await open(isolated, `?${query}`);
    assert.equal((await state(early)).selectedArtifact, null);
    assert.ok(!(await state(early)).visibleArtifactIds.includes(ARTIFACT('teaser')));
    assert.equal(await early.locator('#artifact-dialog').isVisible(), false);
    assert.ok(!requests.some(value => value.endsWith('/artifacts/teaser.webm')));
    assert.equal(new URL(early.url()).searchParams.has('artifact'), false);
    await isolated.close(); activePage = page;
  });

  await check('WebGL failure leaves the full semantic journey usable', async () => {
    const fallback = await context();
    await fallback.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...options) {
        if (String(type).includes('webgl') || type === 'experimental-webgl') return null;
        return original.call(this, type, ...options);
      };
    });
    const failedGraphics = await open(fallback);
    await failedGraphics.waitForFunction(() => window.spawnJourney.getState().renderer === 'diagram');
    await selectScenario(failedGraphics, 'cancelled-obligation');
    await seek(failedGraphics, byVariant.get('cancelled-obligation').events.length);
    await selectRoom(failedGraphics, 'grain'); await selectJob(failedGraphics, 'restoration');
    assert.equal((await state(failedGraphics)).selectedTaskStatus, 'cancelled');
    assert.deepEqual(await projection(failedGraphics), expectedProjection(byVariant.get('cancelled-obligation'), 5));
    await screenshot(failedGraphics, 'journey-graphics-fallback');
    await fallback.close(); activePage = page;
  });

  await check('malformed and denied artifact previews retain permitted metadata', async () => {
    const isolated = await context(); const mediaPage = await open(isolated);
    await selectScenario(mediaPage, 'success'); await seek(mediaPage, 8);
    await selectRoom(mediaPage, 'grain'); await selectJob(mediaPage, 'restoration');
    for (const denial of [false, true]) {
      await mediaPage.route('**/artifacts/corrected-master.png', route => route.fulfill(denial
        ? { status: 403, contentType: 'text/plain', body: 'Preview unavailable' }
        : { status: 200, contentType: 'text/html', body: '<script>window.__unsafe_preview_executed=true</script>' }));
      await selectArtifact(mediaPage, 'corrected-master');
      await mediaPage.locator('#artifact-preview').getByText(/unavailable|failed|could not|verify|mismatch/i).first().waitFor({ state: 'visible' });
      assert.equal(await mediaPage.evaluate(() => Boolean(window.__unsafe_preview_executed)), false);
      assert.equal(await mediaPage.locator('#artifact-preview iframe,#artifact-preview object,#artifact-preview embed,#artifact-preview script').count(), 0);
      assert.ok((await mediaPage.locator('#artifact-metadata').innerText()).includes(ARTIFACT('corrected-master')));
      await closeArtifact(mediaPage); await mediaPage.unroute('**/artifacts/corrected-master.png');
    }
    await isolated.close(); activePage = page;
  });

  await check('dismissed delayed preview cannot repopulate a rewound cursor', async () => {
    const isolated = await context(); const mediaPage = await open(isolated, '?renderer=diagram');
    await selectScenario(mediaPage, 'success'); await seek(mediaPage, 8);
    await selectRoom(mediaPage, 'grain'); await selectJob(mediaPage, 'restoration');
    let signalRequest, release;
    const seen = new Promise(resolve => { signalRequest = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    await mediaPage.route('**/artifacts/corrected-master.png', async route => {
      signalRequest(); await held;
      try { await route.fulfill({ status: 200, contentType: 'image/png', path: path.join(root, 'web/fixtures/creative-work-v1/artifacts/corrected-master.png') }); }
      catch { /* An aborted request is the expected outcome after dismissal. */ }
    });
    try {
      await selectArtifact(mediaPage, 'corrected-master');
      await Promise.race([seen, delay(10_000).then(() => { throw new Error('The expected artifact request was not observed'); })]);
      await closeArtifact(mediaPage); await seek(mediaPage, 0); release();
      await delay(100);
      assert.equal((await state(mediaPage)).selectedArtifact, null);
      assert.equal((await state(mediaPage)).cursor, 0);
      assert.ok(!(await state(mediaPage)).visibleArtifactIds.includes(ARTIFACT('corrected-master')));
      assert.equal(await mediaPage.locator('#artifact-preview img,#artifact-preview video').count(), 0);
      assert.equal(await mediaPage.locator('#artifact-dialog').isVisible(), false);
      assert.deepEqual(await projection(mediaPage), expectedProjection(byVariant.get('success'), 0));
    } finally { release(); await isolated.close(); activePage = page; }
  });

  await check('downloaded state retains fixture provenance and current projection', async () => {
    await selectScenario(page, 'cancelled-obligation'); await seek(page, 5);
    await selectRoom(page, 'grain'); await selectJob(page, 'restoration');
    const downloadEvent = page.waitForEvent('download');
    await page.locator('#export-journey').click();
    const download = await downloadEvent;
    const filename = 'journey-fixture-export.json';
    await download.saveAs(path.join(output, filename));
    const exported = JSON.parse(await readFile(path.join(output, filename), 'utf8'));
    assert.equal(exported.mode, 'fixture'); assert.equal(exported.scenario, 'cancelled-obligation'); assert.equal(exported.cursor, 5);
    assert.equal(exported.selection.room, ROOM('grain')); assert.equal(exported.selection.task, JOB('restoration'));
    assert.deepEqual(exported.world, await projection(page));
    record.export_artifact = filename;
  });

  await check('portrait and reduced motion retain readable keyboard controls', async () => {
    const portrait = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', deviceScaleFactor: 1 });
    const small = await open(portrait);
    assert.equal(await small.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    await selectScenario(small, 'success'); await seek(small, 8);
    await selectRoom(small, 'grain'); await selectJob(small, 'restoration');
    assert.equal((await state(small)).selectedTaskStatus, 'accepted');
    await small.waitForFunction(() => window.spawnJourney.getState().renderer === '3d' && window.spawnJourney.getStats()?.renderCount > 0);
    await waitForRenderIdle(small);
    const labelBounds = await small.locator('#journey-labels').evaluate(layer => {
      const bounds = element => { const box = element.getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }; };
      return { layer: bounds(layer), labels: [...layer.querySelectorAll('.journey-label')].filter(label => !label.hidden && getComputedStyle(label).display !== 'none').map(label => ({ name: label.getAttribute('aria-label'), font_size_css: getComputedStyle(label).fontSize, ...bounds(label) })) };
    });
    assert.ok(labelBounds.labels.length >= 2, 'Portrait WebGL must retain multiple visible room labels for separation checks');
    for (const label of labelBounds.labels) {
      const layer = labelBounds.layer;
      assert.equal(label.font_size_css, '12px', `${label.name} must use the intended overview label type size`);
      assert.ok(label.left >= layer.left + 7 && label.right <= layer.right - 7 && label.top >= layer.top + 7 && label.bottom <= layer.bottom - 7, `${label.name} must fit within the portrait scene with its inset`);
    }
    const labelGaps = [];
    for (let left = 0; left < labelBounds.labels.length; left++) {
      for (let right = left + 1; right < labelBounds.labels.length; right++) {
        const a = labelBounds.labels[left], b = labelBounds.labels[right];
        const gap = Math.hypot(Math.max(a.left - b.right, b.left - a.right, 0), Math.max(a.top - b.bottom, b.top - a.bottom, 0));
        assert.ok(gap >= 4, `${a.name} and ${b.name} must have at least a 4 px gap; measured ${gap} px`);
        labelGaps.push(gap);
      }
    }
    const dimensions = await small.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scroll <= dimensions.width + 1, 'Portrait viewport must not clip into horizontal document overflow');
    await small.locator('#open-events').focus(); await small.keyboard.press('Enter');
    await small.locator('#events-dialog').waitFor({ state: 'visible' });
    await small.keyboard.press('Escape'); await small.locator('#events-dialog').waitFor({ state: 'hidden' });
    assert.equal(await small.evaluate(() => document.activeElement.id), 'open-events');
    await screenshot(small, 'journey-portrait-reduced-motion');
    await portrait.close(); activePage = page;
    return { visible_room_labels: labelBounds.labels.length, minimum_label_gap_css: Math.min(...labelGaps), label_bounds: labelBounds, viewport: { width: 390, height: 844 } };
  });

  await check('no unhandled page errors or outbound service requests', async () => {
    assert.deepEqual(record.page_errors, []);
    assert.deepEqual(record.external_requests, []);
  });
} catch (error) {
  record.fatal_error = String(error?.stack || error).slice(0, 10_000);
  console.error(error.message);
  try { await screenshot(activePage, 'fatal-failure'); } catch { /* Browser may never have started. */ }
} finally {
  for (const current of contexts) { try { await current.close(); } catch { /* Already closed. */ } }
  try { await browser?.close(); } catch { /* Preserve original result. */ }
  for (const current of [server, cacheServer]) if (current) await new Promise(resolve => { current.close(resolve); current.closeAllConnections(); });
  record.finished_at = new Date().toISOString();
  record.passed = record.cases.filter(item => item.status === 'PASS').length;
  record.failed = record.cases.filter(item => item.status === 'FAIL').length;
  record.fatal_failures = record.fatal_error ? 1 : 0;
  record.status = record.browser_started && !record.fatal_error && record.failed === 0 && record.cases.length > 0 ? 'PASS' : 'FAIL';
  await writeFile(path.join(output, 'journey-browser.json'), `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify({ status: record.status, cases_passed: record.passed, cases_failed: record.failed, fatal_failures: record.fatal_failures, parity_checkpoints: record.parity_checkpoints, output }));
  if (record.status !== 'PASS') process.exitCode = 1;
}
