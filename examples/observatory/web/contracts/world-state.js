import { cloneJson, freezeJson, refKey, requireWorld, scopeKey, stableStringify, validateEvent, validateSnapshot } from './world-contract.js';
import { sha256Text } from './sha256.js';

const STATE_VERSION = 'spawn-observatory.state/v1';
const EVENT_HISTORY_LIMIT = 2048;
const safeDictionary = entries => Object.assign(Object.create(null), Object.fromEntries(entries));
const dictionary = records => safeDictionary(records.map(record => [refKey(record.ref), record]));

function build(snapshot, history = [], revokedScopes = [], priorCohorts = {}) {
  const retained = history.slice(-EVENT_HISTORY_LIMIT);
  const sourceCohorts = safeDictionary(Object.entries(priorCohorts));
  for (const source of snapshot.source_revisions) sourceCohorts[sha256Text(JSON.stringify(source.source_id))] = source.evidence_class;
  requireWorld(Object.keys(sourceCohorts).length <= 4096 && revokedScopes.length <= 1024, 'WORLD_LIMIT');
  return freezeJson({
    schema_version: STATE_VERSION, snapshot,
    entities: dictionary(snapshot.entities), edges: dictionary(snapshot.edges), assetBindings: dictionary(snapshot.asset_bindings),
    sources: safeDictionary(snapshot.source_revisions.map(source => [source.source_id, source])),
    appliedEvents: retained, revokedScopes, sourceCohorts,
  });
}

/** Publish a complete snapshot and its cursors together. A revoked scope cannot return. */
export function applySnapshot(previous, input) {
  const next = cloneJson(input);
  validateSnapshot(next);
  const scope = scopeKey(next.visibility_scope_ref);
  const revoked = previous ? [...previous.revokedScopes] : [];
  if (previous) {
    requireWorld(previous.schema_version === STATE_VERSION, 'WORLD_SCHEMA');
    requireWorld(!revoked.includes(scope), 'WORLD_SCOPE');
    for (const source of next.source_revisions) {
      const old = previous.sourceCohorts[sha256Text(JSON.stringify(source.source_id))];
      if (old) requireWorld(old === source.evidence_class, 'WORLD_EVIDENCE');
    }
    const previousScope = scopeKey(previous.snapshot.visibility_scope_ref);
    if (scope === previousScope) {
      if (next.snapshot_id === previous.snapshot.snapshot_id) {
        requireWorld(stableStringify(next) === stableStringify(previous.snapshot), 'WORLD_REVISION');
        return previous;
      }
      const perSource = (snapshot, id) => ({
        entities: snapshot.entities.filter(record => record.ref.source_id === id).sort((a, b) => refKey(a.ref).localeCompare(refKey(b.ref))),
        edges: snapshot.edges.filter(record => record.ref.source_id === id).sort((a, b) => refKey(a.ref).localeCompare(refKey(b.ref))),
        asset_bindings: snapshot.asset_bindings.filter(record => record.ref.source_id === id).sort((a, b) => refKey(a.ref).localeCompare(refKey(b.ref))),
        capabilities: snapshot.capabilities.filter(record => record.source_id === id).sort((a, b) => a.key.localeCompare(b.key)),
      });
      requireWorld(previous.snapshot.source_revisions.every(old => next.source_revisions.some(source => source.source_id === old.source_id)), 'WORLD_SOURCE');
      for (const source of next.source_revisions) {
        const old = previous.sources[source.source_id];
        if (!old) continue;
        requireWorld(old.evidence_class === source.evidence_class, 'WORLD_EVIDENCE');
        requireWorld(source.cursor.sequence >= old.cursor.sequence, 'WORLD_EVENT_ORDER');
        if (source.cursor.sequence === old.cursor.sequence) {
          requireWorld(source.revision === old.revision && source.cursor.token === old.cursor.token, 'WORLD_REVISION');
          requireWorld(stableStringify(source) === stableStringify(old)
            && stableStringify(perSource(next, source.source_id)) === stableStringify(perSource(previous.snapshot, source.source_id)), 'WORLD_REVISION');
        } else requireWorld(source.revision !== old.revision && source.cursor.token !== old.cursor.token, 'WORLD_REVISION');
      }
      for (const [records, index] of [[next.entities, previous.entities], [next.edges, previous.edges], [next.asset_bindings, previous.assetBindings]]) {
        for (const record of records) {
          const old = index[refKey(record.ref)];
          if (old?.revision === record.revision) requireWorld(stableStringify(old) === stableStringify(record), 'WORLD_REVISION');
        }
      }
    } else revoked.push(previousScope);
  }
  return build(next, [], revoked, previous?.sourceCohorts);
}

/** An ordered transaction: no state, source revision or cursor escapes on failure. */
export function applyEvents(previous, inputs) {
  requireWorld(previous?.schema_version === STATE_VERSION, 'WORLD_SCHEMA');
  requireWorld(Array.isArray(inputs) && inputs.length <= 20000, 'WORLD_LIMIT');
  const events = cloneJson(inputs);
  events.forEach(validateEvent);
  if (!events.length) return previous;
  const candidate = cloneJson(previous.snapshot);
  const collections = {
    entity: new Map(candidate.entities.map(record => [refKey(record.ref), record])),
    edge: new Map(candidate.edges.map(record => [refKey(record.ref), record])),
    binding: new Map(candidate.asset_bindings.map(record => [refKey(record.ref), record])),
  };
  const sources = new Map(candidate.source_revisions.map(source => [source.source_id, source]));
  const history = [...previous.appliedEvents];
  const seen = new Map(history.map(record => [record.key, record.fingerprint]));
  let changed = false;
  for (const event of events) {
    requireWorld(scopeKey(event.visibility_scope_ref) === scopeKey(candidate.visibility_scope_ref), 'WORLD_SCOPE');
    requireWorld(event.base_snapshot_id === candidate.snapshot_id, 'WORLD_REVISION');
    const key = sha256Text(JSON.stringify([event.source_id, event.event_id]));
    const fingerprint = sha256Text(stableStringify(event));
    if (seen.has(key)) { requireWorld(seen.get(key) === fingerprint, 'WORLD_EVENT_CONFLICT'); continue; }
    const source = sources.get(event.source_id);
    requireWorld(source, 'WORLD_SOURCE');
    requireWorld(event.source_revision === source.revision, 'WORLD_REVISION');
    requireWorld(event.sequence === source.cursor.sequence + 1, 'WORLD_EVENT_ORDER');
    requireWorld(event.cursor !== source.cursor.token, 'WORLD_EVENT_ORDER');
    for (const change of event.changes) {
      const [operation, kind] = change.op.split('_');
      const record = change[kind];
      const key = refKey(operation === 'put' ? record.ref : change.ref);
      const collection = collections[kind];
      const old = collection.get(key);
      requireWorld((old?.revision ?? null) === change.expected_revision, 'WORLD_REVISION');
      if (operation === 'put') {
        requireWorld(record.revision !== change.expected_revision, 'WORLD_REVISION');
        if (old) requireWorld(record.evidence.class === old.evidence.class, 'WORLD_EVIDENCE');
        collection.set(key, record);
      } else collection.delete(key);
    }
    source.revision = event.next_source_revision;
    source.cursor = { sequence: event.sequence, token: event.cursor };
    if (Date.parse(event.recorded_at) > Date.parse(candidate.as_of)) candidate.as_of = event.recorded_at;
    candidate.entities = [...collections.entity.values()];
    candidate.edges = [...collections.edge.values()];
    candidate.asset_bindings = [...collections.binding.values()];
    // Every event is an atomic valid graph: a later event cannot heal invalid history.
    validateSnapshot(candidate);
    history.push({ key, fingerprint }); seen.set(key, fingerprint); changed = true;
  }
  if (!changed) return previous;
  candidate.entities = [...collections.entity.values()];
  candidate.edges = [...collections.edge.values()];
  candidate.asset_bindings = [...collections.binding.values()];
  // Relationships may be introduced before their entities within this atomic batch.
  // Publication happens only after the complete final graph passes validation.
  validateSnapshot(candidate);
  return build(candidate, history, [...previous.revokedScopes], previous.sourceCohorts);
}

export function serializeSnapshot(state) { return stableStringify(state.snapshot); }

/** Replay creates an isolated store. It cannot move an active store's cursor back. */
export function replay(snapshot, events, count = events.length) {
  requireWorld(Number.isInteger(count) && count >= 0 && count <= events.length, 'WORLD_EVENT_ORDER');
  return applyEvents(applySnapshot(null, snapshot), events.slice(0, count));
}
