import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { adaptIllustrativeWorld, illustrativeAssetRef, WORLD_MANIFEST_SHA256 } from '../web/adapters/illustrative.js';
import { adaptSyntheticSnapshot, createSyntheticSnapshot, syntheticRef, SYNTHETIC_SOURCE } from '../web/adapters/synthetic.js';
import { cloneJson, LIMITS, makeEntity, makeEvidence, refKey, stableStringify, validateAmount, validateEvent, validateSnapshot, WorldContractError } from '../web/contracts/world-contract.js';
import { applyEvents, applySnapshot, replay, serializeSnapshot } from '../web/contracts/world-state.js';
import { joinIllustrativeDiagram, resolveSelection, selectEntity, selectIllustrativeWorld, selectWorld } from '../web/contracts/world-selectors.js';
import { sha256Text } from '../web/contracts/sha256.js';

const readJSON = async relative => JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'));
const fresh = () => applySnapshot(null, createSyntheticSnapshot());
const originalWorld = await readJSON('../web/assets/world.json');
const diagram = await readJSON('../web/assets/diagram-projection.json');
function rejects(fn, code) {
  assert.throws(fn, error => error instanceof WorldContractError && (!code || error.code === code) && error.message === error.code);
}
function event(state, changes, extra = {}) {
  const source = state.sources[SYNTHETIC_SOURCE];
  return { schema_version: 'spawn-observatory.event/v1', event_id: `event:${source.cursor.sequence + 1}`, source_id: SYNTHETIC_SOURCE,
    source_revision: source.revision, next_source_revision: `revision:${source.cursor.sequence + 1}`, base_snapshot_id: state.snapshot.snapshot_id,
    visibility_scope_ref: state.snapshot.visibility_scope_ref, sequence: source.cursor.sequence + 1, cursor: `cursor:${source.cursor.sequence + 1}`,
    occurred_at: '2026-12-06T00:00:01.000Z', recorded_at: '2026-12-06T00:00:02.000Z', changes, ...extra };
}
function replace(state, ref, changes) {
  const old = selectEntity(state, ref);
  const entity = { ...cloneJson(old), ...changes, revision: `${old.revision}:next` };
  return { op: 'put_entity', entity, expected_revision: old.revision };
}

test('legacy adapter preserves exact four assets, sixteen ports and authored geometry without installed-room claims', async () => {
  const bytes = await readFile(new URL('../web/assets/world.json', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), WORLD_MANIFEST_SHA256);
  const state = applySnapshot(null, adaptIllustrativeWorld(originalWorld));
  assert.deepEqual(selectIllustrativeWorld(state), originalWorld);
  assert.equal(state.snapshot.entities.filter(entity => entity.ref.kind === 'room').length, 0);
  assert.equal(state.snapshot.entities.filter(entity => entity.ref.kind === 'visual_asset').length, 4);
  assert.equal(state.snapshot.asset_bindings.length, 4);
  assert.ok(state.snapshot.asset_bindings.every(binding => binding.subject === null && binding.status === 'unavailable'));
  assert.equal(selectIllustrativeWorld(state).buildings.flatMap(building => Object.keys(building.ports)).length, 16);
  assert.ok(state.snapshot.edges.every(edge => edge.evidence.class === 'illustrative' && edge.semantics.state === 'proposed'));
});

test('the DOM, WebGL and diagram compatibility data share normalized identities and relation membership', () => {
  const state = applySnapshot(null, adaptIllustrativeWorld(originalWorld));
  const view = selectIllustrativeWorld(state);
  const joined = joinIllustrativeDiagram(view, diagram);
  assert.deepEqual(joined.buildings.map(building => building.id), view.buildings.map(building => building.id));
  assert.deepEqual(joined.workRoutes.map(route => route.id), view.workRoutes.map(route => route.id));
  assert.deepEqual(joined.economicLinks.map(route => route.id), view.economicLinks.map(route => route.id));
  for (const building of view.buildings) assert.equal(resolveSelection(state, { visibility_scope_ref: state.snapshot.visibility_scope_ref, ref: illustrativeAssetRef(building.id), port: 'IN' }).entity.label, building.label);
  const staleGeometry = cloneJson(diagram); staleGeometry.buildings.push({ id: 'hidden-room-name' });
  rejects(() => joinIllustrativeDiagram(view, staleGeometry), 'WORLD_REFERENCE');
});

test('two owners install one blueprint without merging rooms, projects, installations or mutable labels', () => {
  const state = fresh();
  const rooms = selectWorld(state).entities.filter(entity => entity.ref.kind === 'room');
  assert.equal(rooms.length, 2);
  assert.equal(new Set(rooms.map(room => room.identity.blueprint_id)).size, 1);
  assert.equal(new Set(rooms.map(room => room.identity.room_id)).size, 2);
  assert.equal(new Set(rooms.map(room => room.identity.installation_ref)).size, 2);
  assert.equal(new Set(rooms.map(room => room.identity.project_ref)).size, 2);
  assert.equal(new Set(rooms.map(room => room.label)).size, 1);
  assert.notEqual(refKey(rooms[0].ref), refKey(rooms[1].ref));
});

test('multiple visual representations retain separate assets and one explicit room identity', () => {
  const state = fresh();
  const bindings = selectWorld(state).asset_bindings;
  assert.equal(new Set(bindings.map(binding => refKey(binding.subject))).size, 1);
  assert.equal(new Set(bindings.map(binding => refKey(binding.visual_asset))).size, 2);
  assert.equal(selectEntity(state, bindings[0].subject).identity.visual_asset_id, null);
});

test('all six directed relationship variants retain applicable semantics without fake lineage grants', () => {
  const view = selectWorld(fresh());
  assert.deepEqual(view.edges.map(edge => edge.ref.kind).sort(), ['capability_offer', 'economic_movement', 'method_lineage', 'observed_exchange', 'permitted_contact', 'work_dependency']);
  const lineage = view.edges.find(edge => edge.ref.kind === 'method_lineage');
  assert.deepEqual(Object.keys(lineage.semantics).sort(), ['relation', 'rights']);
  assert.notDeepEqual(lineage.source, lineage.target);
  const exchange = view.edges.find(edge => edge.ref.kind === 'observed_exchange');
  assert.deepEqual(exchange.semantics.execution_original, { status: 'not_applicable' });
});

test('rename keeps the selected canonical room and leaves the original immutable state untouched', () => {
  const before = fresh(); const ref = syntheticRef('room', 'room:a');
  const selection = { visibility_scope_ref: before.snapshot.visibility_scope_ref, ref, port: 'OUT' };
  const after = applyEvents(before, [event(before, [replace(before, ref, { label: 'Renamed room' })])]);
  assert.equal(resolveSelection(after, selection).entity.label, 'Renamed room');
  assert.equal(resolveSelection(before, selection).entity.label, 'Same mutable display name');
  assert.deepEqual(resolveSelection(after, selection).ref, ref);
  assert.ok(Object.isFrozen(after.entities[refKey(ref)].payload));
  assert.equal(after.sources[SYNTHETIC_SOURCE].cursor.sequence, 1);
});

test('withdrawal changes an offer while preserving service identity and historical exchanges', () => {
  const before = fresh(); const ref = syntheticRef('service', 'service:a');
  const service = selectEntity(before, ref);
  const offer = before.snapshot.edges.find(edge => edge.ref.kind === 'capability_offer');
  const after = applyEvents(before, [event(before, [replace(before, ref, { axes: { ...service.axes, lifecycle: 'withdrawn' } }),
    { op: 'put_edge', expected_revision: offer.revision, edge: { ...cloneJson(offer), revision: '2', semantics: { ...offer.semantics, state: 'withdrawn' } } }])]);
  assert.deepEqual(selectEntity(after, ref).identity, service.identity);
  assert.equal(selectEntity(after, ref).axes.lifecycle, 'withdrawn');
  assert.equal(selectWorld(after).edges.find(edge => edge.ref.kind === 'capability_offer').semantics.state, 'withdrawn');
  assert.deepEqual(selectWorld(after).edges.find(edge => edge.ref.kind === 'observed_exchange'), selectWorld(before).edges.find(edge => edge.ref.kind === 'observed_exchange'));
});

test('an unknown source has no invented rooms, zero balances or activity', () => {
  const view = selectWorld(fresh());
  assert.equal(view.completeness, 'partial');
  assert.equal(view.source_revisions.find(source => source.source_id === 'fixture:unknown-source').availability, 'unknown');
  assert.equal(view.entities.filter(entity => entity.ref.source_id === 'fixture:unknown-source').length, 0);
  assert.equal(view.edges.filter(edge => edge.ref.source_id === 'fixture:unknown-source').length, 0);
});

test('exact amounts survive serialization above Number.MAX_SAFE_INTEGER and invalid formats reject', () => {
  const state = fresh();
  const decoded = JSON.parse(serializeSnapshot(state));
  assert.equal(decoded.edges.find(edge => edge.ref.kind === 'economic_movement').semantics.amount.value, '9007199254740993');
  for (const value of [1, -1, '1.0', '1e3', '-1', '01', '+1', '', '0\n', '9'.repeat(79)]) rejects(() => validateAmount({ status: 'known', value, unit: 'USDC', scale: 6 }), 'WORLD_AMOUNT');
  rejects(() => validateAmount({ status: 'known', value: '1', unit: 'unknown unit', scale: 6 }), 'WORLD_AMOUNT');
  rejects(() => validateAmount({ status: 'known', value: '1', unit: 'USDC', scale: 19 }), 'WORLD_AMOUNT');
  assert.deepEqual(validateAmount({ status: 'unknown' }), { status: 'unknown' });
});

test('a failing multi-event transaction publishes neither earlier entity changes nor cursors', () => {
  const before = fresh(); const serialized = stableStringify(before);
  const first = event(before, [replace(before, syntheticRef('room', 'room:a'), { label: 'Would change' })]);
  const intermediate = applyEvents(before, [first]);
  const bad = event(intermediate, [replace(intermediate, syntheticRef('room', 'room:b'), { label: 'Must not leak' })]);
  bad.changes[0].expected_revision = 'wrong-revision';
  rejects(() => applyEvents(before, [first, bad]), 'WORLD_REVISION');
  assert.equal(stableStringify(before), serialized);
});

test('an atomic transaction may introduce a dependency before its target entity', () => {
  const before = fresh(); const target = syntheticRef('job', 'new:job');
  const edge = cloneJson(before.snapshot.edges.find(edge => edge.ref.kind === 'work_dependency'));
  edge.ref.id = 'new:dependency'; edge.target = target;
  const after = applyEvents(before, [event(before, [
    { op: 'put_edge', edge, expected_revision: null },
    { op: 'put_entity', entity: makeEntity({ ref: target, label: 'New job' }), expected_revision: null },
  ])]);
  assert.ok(selectEntity(after, target));
  assert.ok(selectWorld(after).edges.some(value => value.ref.id === 'new:dependency'));
});

test('deleting an entity without deleting its typed references rejects atomically', () => {
  const before = fresh();
  rejects(() => applyEvents(before, [event(before, [{ op: 'delete_entity', ref: syntheticRef('room', 'room:a'), expected_revision: '1' }])]), 'WORLD_REFERENCE');
  assert.ok(selectEntity(before, syntheticRef('room', 'room:a')));
});

test('snapshot-plus-events and final snapshot yield identical views and selection on every consumer', () => {
  const before = fresh(); const ref = syntheticRef('room', 'room:a');
  const first = event(before, [replace(before, ref, { label: 'A revised room' })]);
  const after = applyEvents(before, [first]);
  const snapshotState = applySnapshot(null, JSON.parse(serializeSnapshot(after)));
  const replayState = replay(before.snapshot, [first]);
  assert.deepEqual(selectWorld(snapshotState), selectWorld(after));
  assert.deepEqual(selectWorld(replayState), selectWorld(after));
  const selection = { visibility_scope_ref: before.snapshot.visibility_scope_ref, ref, port: 'IN' };
  assert.deepEqual(resolveSelection(snapshotState, selection), resolveSelection(replayState, selection));
});

test('scope replacement clears records and selection, rejects old events and cannot revive a revoked scope', () => {
  const before = fresh();
  const selection = { visibility_scope_ref: before.snapshot.visibility_scope_ref, ref: syntheticRef('room', 'room:a') };
  const next = cloneJson(before.snapshot);
  next.snapshot_id = 'fixture:new-scope'; next.visibility_scope_ref.revision = '2'; next.entities = []; next.edges = []; next.asset_bindings = [];
  const after = applySnapshot(before, next);
  assert.equal(selectWorld(after).entities.length, 0);
  assert.equal(resolveSelection(after, selection), null);
  rejects(() => applyEvents(after, [event(before, [])]), 'WORLD_SCOPE');
  rejects(() => applySnapshot(after, before.snapshot), 'WORLD_SCOPE');
  assert.equal(selectWorld(after).edges.length, 0);
});

test('identical source-event redelivery is idempotent and changed bytes under the same ID reject', () => {
  const before = fresh();
  const first = event(before, [replace(before, syntheticRef('room', 'room:a'), { label: 'Once' })]);
  const after = applyEvents(before, [first]);
  assert.equal(applyEvents(after, [first]), after);
  const conflict = cloneJson(first); conflict.changes[0].entity.label = 'Twice';
  rejects(() => applyEvents(after, [conflict]), 'WORLD_EVENT_CONFLICT');
});

test('gaps, stale snapshots, wrong source/base revision and source spoofing reject', () => {
  const before = fresh();
  rejects(() => applyEvents(before, [event(before, [], { sequence: 2 })]), 'WORLD_EVENT_ORDER');
  rejects(() => applyEvents(before, [event(before, [], { source_revision: 'wrong' })]), 'WORLD_REVISION');
  rejects(() => applyEvents(before, [event(before, [], { base_snapshot_id: 'foreign' })]), 'WORLD_REVISION');
  const invalid = event(before, [replace(before, syntheticRef('room', 'room:a'), { label: 'Attempted foreign write' })]);
  invalid.changes[0].entity.ref.source_id = 'fixture:unknown-source';
  rejects(() => applyEvents(before, [invalid]), 'WORLD_SOURCE');
  const after = applyEvents(before, [event(before, [])]);
  const stale = cloneJson(before.snapshot); stale.snapshot_id = 'older-source-snapshot';
  rejects(() => applySnapshot(after, stale), 'WORLD_EVENT_ORDER');
});

test('duplicate scoped identities and dangling typed endpoints give bounded diagnostics', () => {
  const duplicate = createSyntheticSnapshot(); duplicate.entities.push(cloneJson(duplicate.entities[0]));
  rejects(() => validateSnapshot(duplicate), 'WORLD_DUPLICATE');
  const missing = createSyntheticSnapshot(); missing.edges[0].target.id = 'hidden-room-and-owner-name';
  rejects(() => validateSnapshot(missing), 'WORLD_REFERENCE');
  const wrongKind = createSyntheticSnapshot(); wrongKind.edges[0].target.kind = 'account';
  rejects(() => validateSnapshot(wrongKind), 'WORLD_REFERENCE');
});

test('opaque delimiters and prototype-looking identifiers cannot collide or alter dictionaries', () => {
  assert.notEqual(refKey({ source_id: 'a|b', kind: 'room', id: 'c' }), refKey({ source_id: 'a', kind: 'room', id: 'b|c' }));
  const snapshot = createSyntheticSnapshot();
  snapshot.entities.push(makeEntity({ ref: syntheticRef('job', '__proto__'), label: 'Opaque ID' }));
  snapshot.source_revisions[0].revision = '2'; snapshot.source_revisions[0].cursor = { sequence: 1, token: 'added-opaque-job' };
  snapshot.source_revisions.push({ source_id: 'constructor', revision: '1', cursor: { sequence: 0, token: 'initial' }, evidence_class: 'synthetic', availability: 'unknown', freshness: 'unknown' });
  const state = applySnapshot(fresh(), { ...snapshot, snapshot_id: 'with-prototype-identifiers' });
  assert.equal(selectEntity(state, syntheticRef('job', '__proto__')).label, 'Opaque ID');
  assert.equal(state.sources.constructor.source_id, 'constructor');
  assert.equal(Object.getPrototypeOf(state.sources), null);
});

test('verification, staleness and redaction remain independent and redacted content cannot leak', () => {
  const snapshot = createSyntheticSnapshot();
  const placeholder = makeEntity({ ref: syntheticRef('job', 'opaque:redacted'), label: null, availability: 'redacted', freshness: 'stale',
    identity: {}, evidence: { class: 'synthetic', verification: 'independently_verified', records: [] }, axes: { visibility: 'redacted' }, payload: {} });
  snapshot.entities.push(placeholder);
  const state = applySnapshot(null, snapshot);
  assert.equal(state.entities[refKey(placeholder.ref)].evidence.verification, 'independently_verified');
  assert.equal(state.entities[refKey(placeholder.ref)].freshness, 'stale');
  assert.equal(selectEntity(state, placeholder.ref), null);
  assert.ok(!selectWorld(state).entities.some(entity => entity.ref.id === 'opaque:redacted'));
  placeholder.payload = { secret: 'hidden field' };
  rejects(() => validateSnapshot(snapshot), 'WORLD_REDACTION');
});

test('synthetic data cannot promote itself to observed evidence through events, scopes or capabilities', () => {
  const before = fresh();
  const change = replace(before, syntheticRef('room', 'room:a'), {}); change.entity.evidence.class = 'source_observed';
  rejects(() => applyEvents(before, [event(before, [change])]), 'WORLD_EVIDENCE');
  const promoted = cloneJson(before.snapshot); promoted.snapshot_id = 'promoted'; promoted.visibility_scope_ref.revision = '2'; promoted.mode = 'observed';
  promoted.source_revisions.forEach(source => source.evidence_class = 'source_observed');
  promoted.entities.forEach(entity => entity.evidence.class = 'source_observed'); promoted.edges.forEach(edge => edge.evidence.class = 'source_observed'); promoted.asset_bindings.forEach(binding => binding.evidence.class = 'source_observed');
  rejects(() => applySnapshot(before, promoted), 'WORLD_EVIDENCE');
  rejects(() => adaptSyntheticSnapshot(promoted), 'WORLD_EVIDENCE');
  const capability = createSyntheticSnapshot(); capability.capabilities.find(item => item.key === 'review_handoff').availability = 'available';
  rejects(() => validateSnapshot(capability), 'WORLD_CAPABILITY');
});

test('unknown versions reject while the explicit legacy adapter remains compatible', () => {
  const future = createSyntheticSnapshot(); future.schema_version = 'spawn-observatory.world/v2';
  rejects(() => validateSnapshot(future), 'WORLD_SCHEMA');
  const futureEvent = event(fresh(), [], { schema_version: 'spawn-observatory.event/v2' });
  rejects(() => validateEvent(futureEvent), 'WORLD_SCHEMA');
  rejects(() => adaptIllustrativeWorld({ ...originalWorld, version: 2 }), 'WORLD_SCHEMA');
  assert.equal(adaptIllustrativeWorld(originalWorld).schema_version, 'spawn-observatory.world/v1');
});

test('JSON round trips retain discriminants, scope, fixture disclosure and exact source coordinates', () => {
  const before = fresh(); const after = applySnapshot(null, JSON.parse(serializeSnapshot(before)));
  assert.deepEqual(selectWorld(after), selectWorld(before));
  assert.equal(after.snapshot.mode, 'fixture');
  assert.deepEqual(after.snapshot.source_revisions, before.snapshot.source_revisions);
  assert.equal(stableStringify(after.snapshot), stableStringify(before.snapshot));
});

test('non-JSON values, accessors, sparse arrays and malformed changes fail without executing supplied code', () => {
  const snapshot = createSyntheticSnapshot(); let ran = false;
  Object.defineProperty(snapshot, 'as_of', { enumerable: true, get() { ran = true; return 'anything'; } });
  rejects(() => validateSnapshot(snapshot)); assert.equal(ran, false);
  const nonfinite = createSyntheticSnapshot(); nonfinite.entities[0].payload.value = Infinity;
  rejects(() => validateSnapshot(nonfinite));
  const malformed = event(fresh(), [null]); rejects(() => validateEvent(malformed));
  const sparse = event(fresh(), Array(1)); rejects(() => validateEvent(sparse));
});

test('portable SHA-256 fingerprints match independent Node and WebCrypto implementations', async () => {
  const examples = ['', 'abc', 'SPAWN 🟢', '\ud800', '\u0000\uffff', ...[1, 7, 31, 55, 56, 63, 64, 65, 119, 120, 127, 128, 129, 1024, 65536].flatMap(length => ['x'.repeat(length), 'Ω🟢'.repeat(length)])];
  for (const value of examples) {
    const node = createHash('sha256').update(value).digest('hex');
    const web = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).toString('hex');
    assert.equal(sha256Text(value), node); assert.equal(node, web);
  }
  assert.equal(sha256Text('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('legacy input cannot retain the original source pin after a model or port substitution', () => {
  const changed = cloneJson(originalWorld); changed.buildings[0].node = 'FORGED_NODE';
  rejects(() => adaptIllustrativeWorld(changed), 'WORLD_SOURCE');
  const moved = cloneJson(originalWorld); moved.buildings[0].ports.IN.position = [99, 99, 99];
  rejects(() => adaptIllustrativeWorld(moved), 'WORLD_SOURCE');
});

test('diagram geometry cannot reverse a relationship while retaining its public ID', () => {
  const view = selectIllustrativeWorld(applySnapshot(null, adaptIllustrativeWorld(originalWorld)));
  const changed = cloneJson(diagram); changed.workRoutes[0].source = 'pyramid-01'; changed.workRoutes[0].target = 'splice-01';
  rejects(() => joinIllustrativeDiagram(view, changed), 'WORLD_REFERENCE');
  const wrongPort = cloneJson(diagram); wrongPort.workRoutes[0].sourcePort = 'GOV';
  rejects(() => joinIllustrativeDiagram(view, wrongPort), 'WORLD_REFERENCE');
  const moved = cloneJson(diagram); moved.buildings[0].center[0] += 100;
  rejects(() => joinIllustrativeDiagram(view, moved), 'WORLD_SOURCE');
});

test('a snapshot cannot rewrite source content without advancing its source revision and cursor', () => {
  const before = fresh(); const next = cloneJson(before.snapshot); next.snapshot_id = 'new-id-same-source-watermark';
  next.entities.find(entity => entity.ref.kind === 'room').label = 'Changed'; next.entities.find(entity => entity.ref.kind === 'room').revision = '2';
  rejects(() => applySnapshot(before, next), 'WORLD_REVISION');
  next.source_revisions[0].cursor = { sequence: 1, token: 'new-token' };
  rejects(() => applySnapshot(before, next), 'WORLD_REVISION');
  next.source_revisions[0].revision = '2';
  assert.equal(selectWorld(applySnapshot(before, next)).entities.find(entity => entity.ref.kind === 'room').label, 'Changed');
});

test('immutable record revisions cover edges and asset bindings as well as entities', () => {
  const before = fresh();
  for (const mutate of [snapshot => snapshot.edges.find(edge => edge.ref.kind === 'work_dependency').semantics.state = 'satisfied',
    snapshot => snapshot.asset_bindings[0].representation_role = 'changed-role']) {
    const next = cloneJson(before.snapshot); next.snapshot_id = 'new-watermark';
    next.source_revisions[0].revision = '2'; next.source_revisions[0].cursor = { sequence: 1, token: 'next' };
    mutate(next); rejects(() => applySnapshot(before, next), 'WORLD_REVISION');
  }
});

test('redaction removes prior payloads from retained state and duplicate-event fingerprints', () => {
  const before = fresh(); const ref = syntheticRef('artifact', 'artifact:input');
  const first = event(before, [replace(before, ref, { label: 'CONFIDENTIAL-ARTIFACT', payload: { content: 'CONFIDENTIAL-CONTENT' } })], { event_id: 'CONFIDENTIAL-EVENT-ID' });
  const withPrivate = applyEvents(before, [first]);
  const redacted = replace(withPrivate, ref, { label: null, payload: {}, links: [], availability: 'redacted',
    evidence: { class: 'synthetic', verification: 'independently_verified', records: [] }, axes: { ...selectEntity(withPrivate, ref).axes, visibility: 'redacted' } });
  const after = applyEvents(withPrivate, [event(withPrivate, [redacted])]);
  assert.doesNotMatch(JSON.stringify(after), /CONFIDENTIAL/);
  assert.ok(after.appliedEvents.every(record => /^[a-f0-9]{64}$/.test(record.key) && /^[a-f0-9]{64}$/.test(record.fingerprint)));
  assert.equal(applyEvents(after, [first]), after);
});

test('a later event cannot conceal an invalid earlier revision in an atomic batch', () => {
  const before = fresh(); const edge = cloneJson(before.snapshot.edges.find(value => value.ref.kind === 'economic_movement'));
  edge.revision = '2'; edge.semantics.amount.value = '-9';
  const bad = event(before, [{ op: 'put_edge', expected_revision: '1', edge }]);
  const fixed = cloneJson(edge); fixed.revision = '3'; fixed.semantics.amount.value = '9';
  const tail = event(before, [{ op: 'put_edge', expected_revision: '2', edge: fixed }], { event_id: 'event:2', source_revision: 'revision:1', next_source_revision: 'revision:2', sequence: 2, cursor: 'cursor:2' });
  rejects(() => applyEvents(before, [bad, tail]), 'WORLD_AMOUNT');
  const hiddenWithinEvent = event(before, [{ op: 'put_edge', expected_revision: '1', edge }, { op: 'put_edge', expected_revision: '2', edge: fixed }]);
  rejects(() => applyEvents(before, [hiddenWithinEvent]), 'WORLD_DUPLICATE');
});

test('dropping a source during a scope change cannot erase its synthetic evidence identity', () => {
  const before = fresh(); const without = cloneJson(before.snapshot); without.snapshot_id = 'scope2'; without.visibility_scope_ref.revision = '2';
  without.entities = []; without.edges = []; without.asset_bindings = []; without.capabilities = [];
  without.source_revisions = without.source_revisions.filter(source => source.source_id !== SYNTHETIC_SOURCE);
  const after = applySnapshot(before, without);
  const promoted = cloneJson(before.snapshot); promoted.snapshot_id = 'scope3'; promoted.visibility_scope_ref.revision = '3'; promoted.mode = 'mixed';
  promoted.source_revisions[0].evidence_class = 'source_observed';
  for (const record of [...promoted.entities, ...promoted.edges, ...promoted.asset_bindings]) record.evidence.class = 'source_observed';
  rejects(() => applySnapshot(after, promoted), 'WORLD_EVIDENCE');
});

test('a mixed snapshot cannot attach source-observed semantic claims to synthetic endpoints', () => {
  const snapshot = createSyntheticSnapshot(); snapshot.mode = 'mixed';
  snapshot.source_revisions.push({ source_id: 'native:observation', revision: '1', cursor: { sequence: 0, token: 'native:0' }, evidence_class: 'source_observed', availability: 'available', freshness: 'current' });
  const edge = cloneJson(snapshot.edges.find(value => value.ref.kind === 'observed_exchange'));
  edge.ref.source_id = 'native:observation'; edge.ref.id = 'attempted-mixed-claim'; edge.evidence = makeEvidence('native:observation', edge.ref.id, '1', 'source_observed');
  snapshot.edges.push(edge);
  rejects(() => validateSnapshot(snapshot), 'WORLD_EVIDENCE');
});

test('authority intervals compare actual instants when milliseconds are omitted', () => {
  const snapshot = createSyntheticSnapshot();
  snapshot.edges.find(edge => edge.ref.kind === 'permitted_contact').semantics.authority_interval = {
    status: 'known', not_before: '2026-12-06T00:00:00.999Z', not_after: '2026-12-06T00:00:00Z', source_record: { source_id: SYNTHETIC_SOURCE, record_id: 'interval', revision: '1' },
  };
  rejects(() => validateSnapshot(snapshot));
  rejects(() => validateAmount({ status: 'known', value: '1', unit: 'USDC\n', scale: 6 }), 'WORLD_AMOUNT');
});

test('source cohort history distinguishes opaque IDs containing different lone surrogates', () => {
  const initial = createSyntheticSnapshot(); initial.mode = 'mixed';
  initial.source_revisions.push({ source_id: '\ud800', revision: '1', cursor: { sequence: 0, token: 'a' }, evidence_class: 'synthetic', availability: 'unknown', freshness: 'unknown' });
  initial.source_revisions.push({ source_id: '\udc00', revision: '1', cursor: { sequence: 0, token: 'b' }, evidence_class: 'source_observed', availability: 'unknown', freshness: 'unknown' });
  const state = applySnapshot(null, initial);
  const next = cloneJson(initial); next.snapshot_id = 'surrogate-scope2'; next.visibility_scope_ref.revision = '2';
  next.entities = []; next.edges = []; next.asset_bindings = []; next.capabilities = []; next.mode = 'observed';
  next.source_revisions = next.source_revisions.filter(source => source.source_id === '\ud800'); next.source_revisions[0].evidence_class = 'source_observed';
  rejects(() => applySnapshot(state, next), 'WORLD_EVIDENCE');
});

test('campus, district, family, variant, template and shared facility identities stay typed', () => {
  const snapshot = createSyntheticSnapshot();
  const kinds = { campus: 'campus', district: 'district', family: 'room_family', variant: 'visual_variant', template: 'template', facility: 'shared_facility' };
  for (const [role, kind] of Object.entries(kinds)) snapshot.entities.push(makeEntity({ ref: syntheticRef(kind, `named:${role}`), label: 'Same mutable place label' }));
  const room = snapshot.entities.find(entity => entity.ref.kind === 'room');
  room.links.push(...Object.entries(kinds).map(([role, kind]) => ({ role, target: syntheticRef(kind, `named:${role}`) })));
  const state = applySnapshot(null, snapshot);
  assert.equal(new Set(selectEntity(state, room.ref).links.filter(link => Object.hasOwn(kinds, link.role)).map(link => refKey(link.target))).size, 6);
  const swapped = cloneJson(snapshot); swapped.entities.find(entity => entity.ref.kind === 'room').links.find(link => link.role === 'campus').target.kind = 'room_family';
  rejects(() => validateSnapshot(swapped), 'WORLD_REFERENCE');
});

test('serialized JSON size limits count UTF-8 bytes instead of JavaScript code units', () => {
  const oversized = createSyntheticSnapshot(); oversized.entities[0].payload.text = 'é'.repeat(LIMITS.bytes / 2);
  rejects(() => validateSnapshot(oversized), 'WORLD_LIMIT');
});

test('source-observed authority intervals cannot cite a synthetic authority record', () => {
  const snapshot = createSyntheticSnapshot(); snapshot.mode = 'mixed'; snapshot.source_revisions[0].evidence_class = 'source_observed';
  for (const record of [...snapshot.entities, ...snapshot.edges, ...snapshot.asset_bindings]) record.evidence.class = 'source_observed';
  snapshot.edges.find(edge => edge.ref.kind === 'permitted_contact').semantics.authority_interval = {
    status: 'known', not_before: '2026-12-06T00:00:00Z', not_after: '2026-12-06T00:01:00Z',
    source_record: { source_id: 'fixture:unknown-source', record_id: 'synthetic-grant', revision: '1' },
  };
  rejects(() => validateSnapshot(snapshot), 'WORLD_EVIDENCE');
});
