// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readObservations } from '../web/constellation/observations.js';

// The public atlas supplies only the vocabulary. Every instance, checkpoint,
// receipt and session below is synthetic. The mocked fetch never opens a socket.
const atlasBytes = await readFile(new URL('../web/fixtures/bull-atlas.v1.json', import.meta.url));
const atlas = JSON.parse(atlasBytes);
const digest = s => 'sha256:' + createHash('sha256').update(s).digest('hex');
const syntheticHash = digest('test-only');
const sample = atlas.rooms.find(row => row.exchanges.length && row.stages.length);
const incident = sample.exchanges[0];
const instance = { room_id: 'room_synthetic', room_revision: 4, definition_status: 'current',
  readiness: 'ready', peer_report_status: 'complete' };
const localStage = sample.stages[0].id;
const empty = { status: 'unavailable', rooms: [], connections: [] };
const session = { authenticated: true, project_id: 'project_example', secret: 'sensitive-synthetic-value' };

function census() {
  const natives = new Map(atlas.native_targets.map(item => [item.id, item.room_id]));
  const rooms = atlas.rooms.map(def => {
    const active = def.id === sample.id;
    const status = active ? 'observed' : 'no_authorized_materialization';
    return { id: def.id, definition_hash: def.definition_hash, status, instances: active ? [{ ...instance }] : [],
      stages: def.stages.map(stage => ({ ...stage, status, observations: active ? [{
        stage_id: stage.id, room_id: instance.room_id, room_revision: instance.room_revision,
        disposition: stage.id === localStage ? 'checkpoint_current' : 'not_accepted',
        checkpoint_hash: syntheticHash, artifact_hash: syntheticHash, artifact_revision: 1,
      }] : [] })) };
  });
  const directions = atlas.rooms.flatMap(def => def.exchanges.map(edge => {
    const active = def.id === sample.id;
    const reviewed = active && edge.target === incident.target;
    const status = active ? 'observed' : 'no_authorized_materialization';
    return { from: def.id, to: edge.target, request_hash: digest(edge.request), status,
      target_kind: natives.has(edge.target) ? 'native' : 'blueprint', native_directory_room_id: natives.get(edge.target),
      recipient_status: 'unresolved_live_service_qualification',
      reports: active ? [{ room_id: instance.room_id, room_revision: instance.room_revision,
        status: reviewed ? 'observed' : 'no_original_observed', observations: reviewed ? [{
          stage_id: localStage, disposition: 'retained_reviewed_text', peer_request_digest: syntheticHash,
          receipt_hash: syntheticHash, order_digest: syntheticHash, artifact_hash: syntheticHash, artifact_revision: 1,
          child_order_id: 'child_example', service_revision: syntheticHash, enrollment_revision: syntheticHash,
          delivery_receipt_id: 'delivery_example', review_receipt_id: 'review_example',
        }] : [] }] : [] };
  }));
  return { schema: 'spawn.owner-bull-census.v1', scope: 'owner_project_ordinary_rooms_only',
    complete: true, scope_complete: true, scope_error: null, invalid_retained_rooms: 0,
    guarded_rooms_included: false, global_census: false, qualification_authority: false,
    current_chain_verified: false, media_bytes_reverified: false, rooms, directions };
}

function setup(t, options = {}) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: options.href || 'https://example.test/observatory/' } });
  t.after(() => original ? Object.defineProperty(globalThis, 'location', original) : delete globalThis.location);
  const source = census();
  options.change?.(source);
  const calls = [];
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    url = new URL(url);
    calls.push(url.pathname);
    assert.equal(url.origin, 'https://example.test');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.signal, controller.signal);
    assert.equal(init.body, undefined);
    assert.equal(init.method ?? 'GET', 'GET');
    if (url.pathname.endsWith('/fixtures/bull-atlas.v1.json')) {
      assert.equal(init.credentials, 'omit');
      return new Response(options.badAtlas ? '{}' : atlasBytes, { headers: { 'content-type': 'application/json' } });
    }
    assert.equal(init.credentials, 'same-origin');
    if (url.pathname === '/api/v1/auth/session') {
      if (options.abort) controller.abort('private reason');
      return options.sessionResponse ?? Response.json({ data: options.session ?? session });
    }
    assert.equal(url.pathname, '/api/v1/projects/project_example/backrooms/bull-coverage');
    return options.reportResponse ?? Response.json({ data: source });
  });
  return { calls, read: () => readObservations({ signal: controller.signal }) };
}

test('explicit read discloses only authorized checkpoint IDs and one-sided receipt counts', async t => {
  const { read, calls } = setup(t);
  assert.equal(calls.length, 0);
  const result = await read();
  assert.deepEqual(result, { status: 'available', rooms: [{ id: sample.id,
    stages: [{ id: localStage, status: 'checkpoint-current' }], reviewedReturnCount: 1 }], connections: [] });
  assert.equal(calls.length, 3);
  assert.doesNotMatch(JSON.stringify(result), /project_example|room_synthetic|child_example|sha256:|sensitive|delivery_example/);
});

test('file previews, absent consent signal, denied sessions and invalid project paths stay empty', async t => {
  for (const [label, config, count] of [
    ['file', { href: 'file:///tmp/site/index.html' }, 0],
    ['signed out', { session: { authenticated: false, project_id: null } }, 1],
    ['unsafe project', { session: { authenticated: true, project_id: '../escape' } }, 1],
    ['static HTML', { sessionResponse: new Response('<html/>', { headers: { 'content-type':'text/html' } }) }, 1],
    ['denied', { sessionResponse: new Response('private diagnostic', { status: 403 }) }, 1],
    ['damaged public definition registry', { badAtlas: true }, 2],
    ['denied project', { reportResponse: new Response('private diagnostic', { status:403 }) }, 3],
    ['oversize session', { sessionResponse: Response.json({ data: session }, { headers: { 'content-length': '1000000' } }) }, 1],
  ]) {
    await t.test(label, async st => {
      const adapter = setup(st, config);
      assert.deepEqual(await readObservations(), empty);
      assert.deepEqual(await adapter.read(), empty);
      assert.equal(adapter.calls.length, count);
    });
  }
});

const pickRoom = report => report.rooms.find(room => room.id === sample.id);
const pickEdge = report => report.directions.find(row => row.from === sample.id && row.to === incident.target);
test('partial, forged, duplicate or stale bindings cannot become activity', async t => {
  for (const [name, change] of [
    ['partial scope', c => { c.scope_complete = false; }],
    ['definition digest changed', c => { pickRoom(c).definition_hash = syntheticHash; }],
    ['scope changed', c => { c.global_census = true; }],
    ['duplicate blueprint', c => { c.rooms.push(pickRoom(c)); }],
    ['unbound stage', c => { pickRoom(c).stages[0].observations[0].room_id = 'somewhere_else'; }],
    ['stale revision', c => { pickEdge(c).reports[0].room_revision--; }],
    ['missing receipt', c => { delete pickEdge(c).reports[0].observations[0].review_receipt_id; }],
    ['replayed receipt', c => { const rows = pickEdge(c).reports[0].observations; rows.push(rows[0]); }],
    ['forged pairing', c => { pickEdge(c).recipient_status = 'confirmed'; }],
    ['target substituted', c => { pickEdge(c).to = 'UNRELATED-00'; }],
  ]) {
    await t.test(name, async st => assert.deepEqual(await setup(st, { change }).read(), empty));
  }
});
test('ambiguous room instances do not identify one shell', async t => {
  const change = c => pickRoom(c).instances.push({ ...instance, room_id: 'room_other' });
  assert.deepEqual(await setup(t, { change }).read(), { status: 'available', rooms: [], connections: [] });
});
test('declared work and unreviewed, stale or held returns are never promoted', async t => {
  for (const state of ['original_pending', 'reviewed_return_stale', 'released_unreviewed', 'reviewed_return_held']) {
    await t.test(state, async st => {
      const change = c => { pickEdge(c).reports[0].observations[0].disposition = state; };
      const result = await setup(st, { change }).read();
      assert.equal(result.rooms[0].reviewedReturnCount, 0);
      assert.deepEqual(result.connections, []);
    });
  }
});
test('cancellation rejects with a sanitized AbortError', async t => {
  await assert.rejects(setup(t, { abort: true }).read(), error => error.name === 'AbortError' && !/private/.test(error.message));
});
