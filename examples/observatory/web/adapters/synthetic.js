import { cloneJson, makeEntity, makeEvidence, requireWorld, SNAPSHOT_VERSION, validateSnapshot } from '../contracts/world-contract.js';

export const SYNTHETIC_SOURCE = 'fixture:directory-v1';
export const syntheticRef = (kind, id) => ({ source_id: SYNTHETIC_SOURCE, kind, id });

/** Authoritative-shaped inputs, always synthetic evidence. No production lookup. */
export function adaptSyntheticSnapshot(input) {
  const snapshot = cloneJson(input);
  // Validate the caller's cohort declarations; never silently relabel live inputs.
  requireWorld(snapshot?.mode === 'fixture' && Array.isArray(snapshot.source_revisions) && snapshot.source_revisions.every(source => source?.evidence_class === 'synthetic'), 'WORLD_EVIDENCE');
  validateSnapshot(snapshot);
  return snapshot;
}

export function createSyntheticSnapshot() {
  const entity = (kind, id, extra = {}) => makeEntity({ ref: syntheticRef(kind, id), label: id,
    evidence: makeEvidence(SYNTHETIC_SOURCE, id, '1'), ...extra });
  const link = (role, kind, id) => ({ role, target: syntheticRef(kind, id) });
  const entities = [
    entity('owner', 'owner:a'), entity('owner', 'owner:b'),
    entity('project', 'project:a', { links: [link('owner', 'owner', 'owner:a')], axes: { ownership: 'known' } }),
    entity('project', 'project:b', { links: [link('owner', 'owner', 'owner:b')], axes: { ownership: 'known' } }),
    entity('room_blueprint', 'blueprint:shared', { label: 'Shared blueprint', payload: { definition_digest: 'synthetic:definition:1' } }),
    entity('installation', 'installation:a', { links: [link('owner', 'owner', 'owner:a'), link('project', 'project', 'project:a')], axes: { ownership: 'known' } }),
    entity('installation', 'installation:b', { links: [link('owner', 'owner', 'owner:b'), link('project', 'project', 'project:b')], axes: { ownership: 'known' } }),
    ...['a', 'b'].map(id => entity('room', `room:${id}`, {
      label: 'Same mutable display name', identity: { blueprint_id: 'blueprint:shared', project_ref: `project:${id}`, installation_ref: `installation:${id}` },
      links: [link('owner', 'owner', `owner:${id}`), link('blueprint', 'room_blueprint', 'blueprint:shared'), link('project', 'project', `project:${id}`), link('installation', 'installation', `installation:${id}`)],
      axes: { ownership: 'known', lifecycle: 'active', connectivity: 'connected' },
    })),
    entity('service', 'service:a', { identity: { room_id: 'room:a', service_revision: 'service-revision:1' }, links: [link('room', 'room', 'room:a')], axes: { lifecycle: 'active' } }),
    entity('visual_asset', 'asset:front'), entity('visual_asset', 'asset:interior'),
    entity('artifact', 'artifact:input'), entity('artifact', 'artifact:output'),
    entity('job', 'job:a'), entity('job', 'job:b'), entity('method_release', 'method:1'),
    entity('account', 'account:a'), entity('account', 'account:b'),
  ];
  const edge = (kind, id, source, target, semantics) => ({ ref: syntheticRef(kind, id), revision: '1', source, target,
    evidence: makeEvidence(SYNTHETIC_SOURCE, id, '1'), availability: 'available', freshness: 'current', completeness: 'complete',
    attachment: { source: null, target: null }, semantics });
  const edges = [
    edge('capability_offer', 'offer', syntheticRef('room', 'room:a'), syntheticRef('service', 'service:a'), { state: 'available', service_revision: 'service-revision:1' }),
    edge('permitted_contact', 'contact', syntheticRef('room', 'room:a'), syntheticRef('room', 'room:b'), { state: 'permitted', message_class: 'fixture.text', authority_interval: { status: 'not_applicable' } }),
    edge('observed_exchange', 'exchange', syntheticRef('room', 'room:a'), syntheticRef('room', 'room:b'), { state: 'accepted', message_class: 'fixture.text', authority_interval: { status: 'not_applicable' }, execution_original: { status: 'not_applicable' } }),
    edge('work_dependency', 'dependency', syntheticRef('job', 'job:a'), syntheticRef('job', 'job:b'), { state: 'pending', dependency_kind: 'specialist_contribution' }),
    edge('method_lineage', 'lineage', syntheticRef('artifact', 'artifact:output'), syntheticRef('method_release', 'method:1'), { relation: 'release', rights: 'available' }),
    edge('economic_movement', 'movement', syntheticRef('account', 'account:a'), syntheticRef('account', 'account:b'), { state: 'observed', amount: { status: 'known', value: '9007199254740993', unit: 'fixture.credit', scale: 6 }, ledger: 'commercial', finality: 'unknown' }),
  ];
  const snapshot = {
    schema_version: SNAPSHOT_VERSION, mode: 'fixture', snapshot_id: 'fixture:directory:initial', as_of: '2026-12-06T00:00:00.000Z',
    visibility_scope_ref: { id: 'fixture:viewer', revision: '1' }, completeness: 'partial',
    source_revisions: [
      { source_id: SYNTHETIC_SOURCE, revision: '1', cursor: { sequence: 0, token: 'fixture:0' }, evidence_class: 'synthetic', availability: 'available', freshness: 'current' },
      { source_id: 'fixture:unknown-source', revision: 'unknown:1', cursor: { sequence: 0, token: 'unknown:0' }, evidence_class: 'synthetic', availability: 'unknown', freshness: 'unknown' },
    ], entities, edges,
    asset_bindings: ['front', 'interior'].map(role => ({ ref: syntheticRef('asset_binding', `representation:${role}`), revision: '1', visual_asset: syntheticRef('visual_asset', `asset:${role}`), subject: syntheticRef('room', 'room:a'), status: 'bound', representation_role: role, evidence: makeEvidence(SYNTHETIC_SOURCE, `representation:${role}`, '1') })),
    capabilities: [{ key: 'inspect', source_id: SYNTHETIC_SOURCE, availability: 'available', reason: 'Synthetic conformance fixture only.' },
      { key: 'review_handoff', source_id: SYNTHETIC_SOURCE, availability: 'unavailable', reason: 'No executable host capability in a fixture.' }],
  };
  return adaptSyntheticSnapshot(snapshot);
}
