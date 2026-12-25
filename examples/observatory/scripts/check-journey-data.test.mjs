// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { prepareJourney } from './prepare-journey.mjs';
import { loadFixture, createFixtureSession, selectRoomDetail, JourneyError } from '../web/journey/fixture.js';
import { loadArtifactPreview, inspectArtifactBytes } from '../web/journey/media.js';
import { FIXTURE_PINS } from '../web/fixtures/creative-work-v1/pins.js';
import { stableStringify, refKey } from '../web/contracts/world-contract.js';
import { applySnapshot, applyEvents, serializeSnapshot } from '../web/contracts/world-state.js';
import { selectWorld } from '../web/contracts/world-selectors.js';

const delivery = new URL('../web/fixtures/creative-work-v1/', import.meta.url);
const originals = new URL('../fixtures/creative-work-v1/', import.meta.url);
const hash = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const errorCode = code => error => error instanceof JourneyError && error.code === code && error.message === code;
const neverFetch = () => assert.fail('Denied previews must not fetch');
let bundle;

function makeResponse(url, bytes, { mediaType = 'image/png', headers = {}, status = 200, responseUrl = url,
  redirected = false, body = bytes } = {}) {
  const response = new Response(body, { status, headers: { 'Content-Type': mediaType, ...headers } });
  Object.defineProperties(response, { url: { value: responseUrl }, redirected: { value: redirected } });
  return response;
}

function fixtureFetch(transform = null, calls = []) {
  return async (url, options) => {
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store'); assert.equal(options.mode, 'same-origin');
    assert.ok(url.startsWith(delivery.href));
    const relative = url.slice(delivery.href.length); const pin = FIXTURE_PINS.files[relative];
    assert.ok(pin, 'Only fixed committed allowlist paths may be fetched');
    const bytes = new Uint8Array(await fs.readFile(fileURLToPath(new URL(relative, delivery))));
    calls.push({ url, relative, options });
    return transform ? transform({ url, bytes, pin, options }) : makeResponse(url, bytes, { mediaType: pin.media_type, headers: { 'Content-Length': String(bytes.length) } });
  };
}

before(async () => { bundle = await loadFixture({ fetchImpl: fixtureFetch() }); });
const finalSession = () => createFixtureSession(bundle, 'success', 17);
const artifactRecord = id => bundle.corpus.artifacts.find(record => record.artifact_id === `creative:${id}`);
const artifactBytes = async id => new Uint8Array(await fs.readFile(new URL(artifactRecord(id).path, delivery)));

function alteredSession(mutate) {
  const session = finalSession(); const view = structuredClone(session.view);
  const artifact = view.entities.find(entity => entity.ref.id === 'creative:source-frame');
  mutate(artifact, view);
  return { ...session, view };
}

test('delivery verification preserves all 21 original files byte for byte without rewriting', async () => {
  const result = await prepareJourney();
  assert.equal(result.files, 22); assert.equal(result.artifact_count, 19); assert.equal(result.scenario_count, 8);
  for (const pin of Object.values(FIXTURE_PINS.files)) {
    const [source, copy] = await Promise.all([fs.readFile(new URL(pin.path, originals)), fs.readFile(new URL(pin.path, delivery))]);
    assert.deepEqual(copy, source); assert.equal(hash(copy), pin.sha256);
  }
});

test('ordinary delivery checks reject drift and extra files, and leave the changed bytes untouched', async () => {
  const destinationRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'journey-delivery-'));
  try {
    await prepareJourney({ destinationRoot, write: true });
    const file = path.join(destinationRoot, 'artifacts/source-frame.png'); const bytes = await fs.readFile(file);
    bytes[100] ^= 1; await fs.writeFile(file, bytes);
    await assert.rejects(prepareJourney({ destinationRoot }), /JOURNEY_DELIVERY_DRIFT/);
    assert.deepEqual(await fs.readFile(file), bytes);
    await prepareJourney({ destinationRoot, write: true });
    await fs.writeFile(path.join(destinationRoot, 'extra.html'), 'unregistered');
    await assert.rejects(prepareJourney({ destinationRoot }), /JOURNEY_DELIVERY_INVENTORY/);
  } finally { await fs.rm(destinationRoot, { recursive: true, force: true }); }
});

test('a newly rehashed original cannot silently change the reviewed fixture pin', async () => {
  const sourceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'journey-original-'));
  try {
    await fs.writeFile(path.join(sourceRoot, 'scenarios.json'), '{}');
    await assert.rejects(prepareJourney({ sourceRoot }), /JOURNEY_ORIGINAL_PIN/);
  } finally { await fs.rm(sourceRoot, { recursive: true, force: true }); }
});

test('browser loader fetches only two fixed documents, freezes them and retains original data', async () => {
  const calls = []; const loaded = await loadFixture({ fetchImpl: fixtureFetch(null, calls) });
  assert.deepEqual(calls.map(call => call.relative).sort(), ['corpus.json', 'scenarios.json']);
  assert.equal(loaded.mode, 'fixture'); assert.ok(Object.isFrozen(loaded)); assert.ok(Object.isFrozen(loaded.scenarios[0].events));
  assert.deepEqual(loaded.scenarios, JSON.parse(await fs.readFile(new URL('scenarios.json', originals))).scenarios);
  assert.throws(() => { loaded.scenarios[0].variant = 'observed'; }, TypeError);
});

test('all eight timeline finals match committed independent projection receipts; all 81 prefixes restart exactly', async () => {
  const expected = JSON.parse(await fs.readFile(new URL('expected-projections.json', originals)));
  let prefixes = 0;
  for (const receipt of expected) {
    const scenario = bundle.scenarios.find(item => item.variant === receipt.variant);
    for (let cursor = 0; cursor <= scenario.events.length; cursor++) {
      const session = createFixtureSession(bundle, scenario.variant, cursor);
      assert.equal(session.cursor, cursor); assert.equal(session.eventCount, receipt.events);
      assert.equal(session.view.mode, 'fixture'); assert.equal(session.trace.length, cursor);
      assert.deepEqual(session.currentObservation, scenario.trace[cursor - 1] ?? null);
      assert.equal(session.view.entities.filter(entity => entity.ref.kind === 'room').length, 5);
      const restarted = applySnapshot(null, JSON.parse(serializeSnapshot(session.worldState)));
      const continued = applyEvents(restarted, scenario.events.slice(cursor));
      assert.equal(hash(stableStringify(selectWorld(continued))), receipt.projection_sha256);
      prefixes++;
    }
    const final = createFixtureSession(bundle, scenario.variant, receipt.events);
    assert.equal(hash(stableStringify(final.view)), receipt.projection_sha256);
    assert.equal(final.view.entities.find(entity => entity.ref.id === 'creative:original:restoration').payload.status, receipt.expected.restoration_status);
  }
  assert.equal(prefixes, 81);
});

test('cursor and variant changes replace the whole view; prior future outputs never leak', async () => {
  const final = finalSession(); const initial = createFixtureSession(bundle);
  const declined = createFixtureSession(bundle, 'use-time-refusal', 3);
  assert.ok(final.view.entities.some(entity => entity.ref.id === 'creative:teaser'));
  for (const session of [initial, declined]) {
    assert.equal(session.view.entities.some(entity => entity.ref.id === 'creative:teaser'), false);
    await assert.rejects(loadArtifactPreview(session, 'creative:teaser', { fetchImpl: neverFetch }), errorCode('JOURNEY_UNAVAILABLE'));
  }
  assert.equal(initial.trace.length, 0); assert.equal(initial.currentObservation, null);
  assert.equal(final.cursor, 17); assert.equal(final.view.entities.length, 57);
});

test('invalid variant, invalid cursor and counterfeit bundle are rejected', () => {
  assert.throws(() => createFixtureSession(bundle, 'invented'), errorCode('JOURNEY_VARIANT'));
  for (const cursor of [-1, 18, NaN, 1.5, '1']) assert.throws(() => createFixtureSession(bundle, 'success', cursor), errorCode('JOURNEY_CURSOR'));
  assert.throws(() => createFixtureSession({ ...bundle }), errorCode('JOURNEY_BUNDLE'));
});

test('GRAIN and SPLICE retain all ordered source stages before any job starts and at the final cursor', () => {
  for (const cursor of [0, 8, 17]) {
    const session = createFixtureSession(bundle, 'success', cursor);
    for (const [roomId, blueprintId, contributors, evidence] of [
      ['grain', 'GRAIN-02', ['human', 'agent', 'agent', 'human'], ['text', 'image', 'record', 'text']],
      ['splice', 'SPLICE-01', ['agent', 'agent', 'agent', 'human'], ['text', 'text', 'video', 'text']],
    ]) {
      const detail = selectRoomDetail(session, `creative:room:${roomId}`);
      assert.equal(detail.room.identity.blueprint_id, blueprintId); assert.equal(detail.workflows.length, 1);
      assert.deepEqual(detail.stages.map(stage => stage.ref.id), detail.workflows[0].payload.ordered_stage_ids);
      assert.deepEqual(detail.stages.map(stage => stage.payload.position), [0, 1, 2, 3]);
      assert.deepEqual(detail.stages.map(stage => stage.payload.contributor), contributors);
      assert.deepEqual(detail.stages.map(stage => stage.payload.evidence), evidence);
      for (const record of [detail.room, ...detail.jobs, ...detail.workflows, ...detail.stages, ...detail.artifacts, ...detail.reviews, ...detail.obligations]) {
        assert.strictEqual(record, session.view.entities.find(entity => refKey(entity.ref) === refKey(record.ref)));
        if (record.ref.kind === 'workflow_stage') assert.equal(Object.hasOwn(record.payload, 'progress'), false);
      }
    }
    assert.equal(selectRoomDetail(session, 'creative:room:commissioner').stages.length, 0);
  }
});

test('room details follow declared job, artifact, review and obligation references only', () => {
  const initial = selectRoomDetail(createFixtureSession(bundle), 'creative:room:grain');
  assert.equal(initial.jobs.length, 0); assert.equal(initial.artifacts.length, 0); assert.equal(initial.reviews.length, 0);
  const grain = selectRoomDetail(finalSession(), 'creative:room:grain');
  assert.deepEqual(grain.jobs.map(job => job.ref.id), ['creative:original:restoration']);
  assert.ok(grain.artifacts.some(artifact => artifact.ref.id === 'creative:corrected-master'));
  assert.ok(grain.reviews.some(review => review.ref.id === 'creative:review:restore:2'));
  assert.deepEqual(grain.obligations.map(obligation => obligation.payload.atomic), ['8']);
  assert.equal(grain.artifacts.some(artifact => artifact.ref.id === 'creative:teaser'), false);
  const method = selectRoomDetail(finalSession(), 'creative:room:method-destination');
  assert.ok(method.artifacts.some(artifact => artifact.ref.id === 'creative:method-release'));
  assert.ok(method.artifacts.some(artifact => artifact.ref.id === 'creative:evaluation'));
  assert.equal(method.room.axes.lifecycle, 'inactive'); assert.equal(method.jobs.length, 0);
  assert.equal(selectRoomDetail(finalSession(), 'missing').room, null);
});

test('all 19 exact available artifacts load as bounded image/video/text previews with source identity', async () => {
  const session = finalSession();
  for (const record of bundle.corpus.artifacts) {
    const calls = []; const preview = await loadArtifactPreview(session, record.artifact_id, { fetchImpl: fixtureFetch(null, calls) });
    assert.equal(calls.length, 1); assert.equal(calls[0].relative, record.path);
    assert.equal(hash(preview.bytes), record.sha256); assert.equal(preview.bytes.length, record.bytes);
    assert.equal(preview.mediaType, record.media_type); assert.equal(preview.metadata.artifactId, record.artifact_id);
    assert.equal(preview.metadata.revision, record.revision); assert.equal(preview.metadata.sha256, record.sha256);
    assert.equal(preview.metadata.cursor, 17); assert.equal(preview.metadata.variant, 'success');
    if (record.media_type === 'image/png') { assert.equal(preview.kind, 'image'); assert.equal(preview.metadata.width, 320); }
    else if (record.media_type === 'video/webm') { assert.equal(preview.kind, 'video'); assert.equal(preview.metadata.durationMs, record.duration_ms); }
    else { assert.equal(preview.kind, 'text'); assert.equal(typeof preview.text, 'string'); }
  }
});

test('unavailable, unknown, redacted, omitted and foreign-source records cause no media fetch', async () => {
  for (const availability of ['unavailable', 'unknown', 'redacted']) {
    const session = alteredSession(artifact => { artifact.availability = availability; });
    await assert.rejects(loadArtifactPreview(session, 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_UNAVAILABLE'));
  }
  for (const mutate of [(_, view) => { view.entities = view.entities.filter(entity => entity.ref.id !== 'creative:source-frame'); },
    artifact => { artifact.ref.source_id = 'another-source'; }, artifact => { artifact.ref.kind = 'visual_asset'; }]) {
    await assert.rejects(loadArtifactPreview(alteredSession(mutate), 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_UNAVAILABLE'));
  }
  await assert.rejects(loadArtifactPreview(finalSession(), '../../secret', { fetchImpl: neverFetch }), errorCode('JOURNEY_UNAVAILABLE'));
});

test('inspection rights, fixture evidence and exact ID/revision/digest/path metadata are checked before fetching', async () => {
  await assert.rejects(loadArtifactPreview(alteredSession(artifact => { artifact.payload.permitted_transformations = ['copy']; }), 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_RIGHTS'));
  for (const [key, value] of [['artifact_id', 'creative:edit-mask'], ['revision', '2'], ['sha256', `sha256:${'0'.repeat(64)}`],
    ['path', 'https://example.invalid/private'], ['media_type', 'text/html'], ['bytes', 1000000]]) {
    await assert.rejects(loadArtifactPreview(alteredSession(artifact => { artifact.payload[key] = value; }), 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_ARTIFACT_BINDING'));
  }
  await assert.rejects(loadArtifactPreview(alteredSession(artifact => { artifact.evidence.class = 'observed'; }), 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_MODE'));
  await assert.rejects(loadArtifactPreview({ ...finalSession() }, 'creative:source-frame', { fetchImpl: neverFetch }), errorCode('JOURNEY_SESSION'));
});

test('HTML, SVG, generic binary and missing response types cannot masquerade as a pinned image', async () => {
  for (const mediaType of ['text/html', 'image/svg+xml', 'application/octet-stream', '']) {
    await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, { mediaType })) }), errorCode('JOURNEY_TYPE'));
  }
});

test('redirects, unexpected final URLs and non-200 responses are rejected without surfacing locators', async () => {
  for (const override of [{ redirected: true }, { responseUrl: 'https://example.invalid/secret?token=private' }]) {
    await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, override)) }), errorCode('JOURNEY_REDIRECT'));
  }
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, { status: 206 })) }), errorCode('JOURNEY_RESPONSE'));
});

test('declared oversized, shortened and noncanonical lengths are rejected before streaming', async () => {
  for (const length of ['999999999', '1', '01827', '-1', 'not-a-number']) {
    await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, { headers: { 'Content-Length': length } })) }), errorCode('JOURNEY_SIZE'));
  }
});

test('an undeclared oversized stream stops and cancels as soon as the byte cap is crossed', async () => {
  let cancelled = false; let sent = 0;
  const fetchImpl = fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, { body: new ReadableStream({
    pull(controller) { sent++; controller.enqueue(bytes); }, cancel() { cancelled = true; },
  }) }));
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl }), errorCode('JOURNEY_SIZE'));
  assert.equal(cancelled, true); assert.ok(sent <= 3);
});

test('truncated streams and same-length altered bytes fail exact size and SHA checks', async () => {
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes.subarray(1))) }), errorCode('JOURNEY_SIZE'));
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => { bytes[100] ^= 1; return makeResponse(url, bytes); }) }), errorCode('JOURNEY_DIGEST'));
});

test('data documents are pinned too; a same-length scenario edit cannot load', async () => {
  await assert.rejects(loadFixture({ fetchImpl: fixtureFetch(({ url, bytes, pin }) => {
    if (pin.path === 'scenarios.json') bytes[200] ^= 1;
    return makeResponse(url, bytes, { mediaType: pin.media_type });
  }) }), errorCode('JOURNEY_DIGEST'));
});

test('cancellation before and during streaming returns a bounded abort and cancels the reader', async () => {
  const first = new AbortController(); first.abort('https://secret.invalid');
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: neverFetch, signal: first.signal }), errorCode('JOURNEY_ABORTED'));
  let cancelled = false; const during = new AbortController();
  const fetchImpl = fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, { body: new ReadableStream({
    pull(controller) { controller.enqueue(bytes.subarray(0, 10)); during.abort(); }, cancel() { cancelled = true; },
  }) }));
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl, signal: during.signal }), errorCode('JOURNEY_ABORTED'));
  assert.equal(cancelled, true);
});

test('network and stream exceptions do not reveal their source URLs or server messages', async () => {
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: async () => { throw new Error('secret https://invalid/private'); } }), errorCode('JOURNEY_FETCH'));
  await assert.rejects(loadArtifactPreview(finalSession(), 'creative:source-frame', { fetchImpl: fixtureFetch(({ url, bytes }) => makeResponse(url, bytes, {
    body: new ReadableStream({ start(controller) { controller.error(new Error('private upstream body')); } }),
  })) }), errorCode('JOURNEY_BODY'));
});

test('PNG inspection independently rejects malformed signatures, CRCs and mismatched dimensions', async () => {
  const record = artifactRecord('source-frame'); const bytes = await artifactBytes('source-frame');
  const signature = bytes.slice(); signature[0] ^= 1;
  const crc = bytes.slice(); crc[40] ^= 1;
  assert.throws(() => inspectArtifactBytes(signature, record), errorCode('JOURNEY_PNG'));
  assert.throws(() => inspectArtifactBytes(crc, record), errorCode('JOURNEY_PNG'));
  assert.throws(() => inspectArtifactBytes(bytes, { ...record, width: 1024 }), errorCode('JOURNEY_DIMENSIONS'));
});

test('WebM inspection independently enforces dimensions, duration and finite bounded metadata', async () => {
  const record = artifactRecord('teaser'); const bytes = await artifactBytes('teaser');
  const signature = bytes.slice(); signature[0] = 0;
  assert.throws(() => inspectArtifactBytes(signature, record), errorCode('JOURNEY_WEBM'));
  assert.throws(() => inspectArtifactBytes(bytes, { ...record, width: 999 }), errorCode('JOURNEY_DIMENSIONS'));
  assert.throws(() => inspectArtifactBytes(bytes, { ...record, duration_ms: 1000 }), errorCode('JOURNEY_DURATION'));
  const marker = Buffer.from(bytes).indexOf(Buffer.from([0x44, 0x89, 0x88])); assert.ok(marker > 0);
  for (const duration of [11000, NaN, Infinity, -1]) {
    const mutated = bytes.slice(); new DataView(mutated.buffer).setFloat64(marker + 3, duration);
    assert.throws(() => inspectArtifactBytes(mutated, { ...record, duration_ms: duration }), errorCode('JOURNEY_DURATION'));
  }
});

test('text inspection rejects invalid UTF-8, invalid JSON, controls and active formats', () => {
  const record = artifactRecord('brief');
  assert.throws(() => inspectArtifactBytes(new Uint8Array([0xff]), { ...record, bytes: 1 }), errorCode('JOURNEY_UTF8'));
  for (const [text, code] of [['not JSON', 'JOURNEY_JSON'], ['{"mode":"fixture","x":"<script>alert(1)</script>"}', 'JOURNEY_ACTIVE_FORMAT'], ['\0', 'JOURNEY_TEXT']]) {
    const bytes = new TextEncoder().encode(text);
    assert.throws(() => inspectArtifactBytes(bytes, { ...record, bytes: bytes.length }), errorCode(code));
  }
  const bytes = new TextEncoder().encode('<svg/>');
  assert.throws(() => inspectArtifactBytes(bytes, { ...record, bytes: bytes.length, media_type: 'image/svg+xml' }), errorCode('JOURNEY_ACTIVE_FORMAT'));
});

test('caption cue ranges must fit the bounded declared video duration', () => {
  const record = artifactRecord('teaser-captions');
  const bytes = new TextEncoder().encode('WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nToo long\n');
  assert.throws(() => inspectArtifactBytes(bytes, { ...record, bytes: bytes.length }), errorCode('JOURNEY_DURATION'));
});
