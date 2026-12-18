/** Versioned presentation records. This module grants no native authority. */
export const SNAPSHOT_VERSION = 'spawn-observatory.world/v1';
export const EVENT_VERSION = 'spawn-observatory.event/v1';
export const LIMITS = Object.freeze({ entities: 20000, edges: 40000, sources: 256, changes: 20000, bytes: 16 * 1024 * 1024, depth: 24 });
export const ENTITY_KINDS = Object.freeze(['assembly', 'visual_asset', 'campus', 'district', 'room_family', 'visual_variant', 'template', 'room_blueprint', 'room', 'shared_facility', 'owner', 'project', 'installation', 'service', 'participant', 'workflow', 'workflow_stage', 'job', 'artifact', 'review', 'method_release', 'obligation', 'account']);
export const EDGE_KINDS = Object.freeze(['capability_offer', 'permitted_contact', 'observed_exchange', 'work_dependency', 'method_lineage', 'economic_movement']);
export const IDENTITY_FIELDS = Object.freeze(['visual_asset_id', 'blueprint_id', 'room_id', 'project_ref', 'installation_ref', 'service_id', 'service_revision']);
const EVIDENCE_CLASSES = ['illustrative', 'synthetic', 'source_observed', 'derived'];
const AVAILABILITY = ['available', 'unavailable', 'redacted', 'unknown'];
const FRESHNESS = ['current', 'stale', 'unknown'];
const COMPLETENESS = ['complete', 'partial', 'unknown'];
const PORTS = ['IN', 'OUT', 'ECON', 'GOV'];
const ENTITY_FIELDS = ['ref', 'revision', 'label', 'identity', 'links', 'evidence', 'availability', 'freshness', 'completeness', 'axes', 'payload'];
const LINK_KINDS = Object.freeze({
  campus: ['campus'], district: ['district'], family: ['room_family'], variant: ['visual_variant'], template: ['template'], facility: ['shared_facility'],
  owner: ['owner'], project: ['project'], installation: ['installation'], blueprint: ['room_blueprint'],
  room: ['room'], service: ['service'], workflow: ['workflow'], stage: ['workflow_stage'], artifact: ['artifact'],
  review: ['review'], method: ['method_release'], participant: ['participant'], account: ['account'],
  dependency: ['job', 'workflow', 'workflow_stage', 'artifact', 'room'], derived_from: ['artifact', 'method_release'],
});
const CANONICAL_ID = Object.freeze({ visual_asset: 'visual_asset_id', room_blueprint: 'blueprint_id', room: 'room_id', project: 'project_ref', installation: 'installation_ref', service: 'service_id' });
const ENDPOINTS = Object.freeze({
  capability_offer: [['room', 'installation'], ['service']],
  permitted_contact: [['room', 'participant', 'installation', 'service'], ['room', 'participant', 'installation', 'service']],
  observed_exchange: [['room', 'participant', 'installation', 'service', 'job', 'artifact'], ['room', 'participant', 'installation', 'service', 'job', 'artifact']],
  work_dependency: [['room', 'job', 'workflow', 'workflow_stage', 'artifact', 'visual_asset'], ['room', 'job', 'workflow', 'workflow_stage', 'artifact', 'visual_asset']],
  method_lineage: [['method_release', 'artifact'], ['method_release', 'artifact', 'room']],
  economic_movement: [['account', 'obligation', 'room', 'job', 'visual_asset'], ['account', 'obligation', 'room', 'job', 'visual_asset']],
});

export class WorldContractError extends Error {
  constructor(code) { super(code); this.name = 'WorldContractError'; this.code = code; }
}
export function requireWorld(condition, code = 'WORLD_SHAPE') { if (!condition) throw new WorldContractError(code); }
function object(value) { requireWorld(value !== null && typeof value === 'object' && !Array.isArray(value)); }
function fields(value, required, optional = []) {
  object(value);
  requireWorld(required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key)));
}
function text(value) { requireWorld(typeof value === 'string' && value.length > 0 && value.length <= 4096); }
function choice(value, options, code = 'WORLD_SHAPE') { requireWorld(options.includes(value), code); }
function array(value, max = LIMITS.entities) { requireWorld(Array.isArray(value) && value.length <= max, 'WORLD_LIMIT'); }
function integer(value) { requireWorld(Number.isSafeInteger(value) && value >= 0); }
export function timestamp(value) {
  requireWorld(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value));
  const time = Date.parse(value);
  requireWorld(Number.isFinite(time) && new Date(time).toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z')));
}
/** Reject non-JSON values/accessors before serialization; keep diagnostics payload-free. */
export function assertJson(value) {
  let budget = 250000;
  function visit(item, depth) {
    requireWorld(--budget >= 0 && depth <= LIMITS.depth, 'WORLD_LIMIT');
    if (item === null || typeof item === 'boolean') return;
    if (typeof item === 'number') { requireWorld(Number.isFinite(item)); return; }
    if (typeof item === 'string') { requireWorld(item.length <= LIMITS.bytes, 'WORLD_LIMIT'); return; }
    requireWorld(typeof item === 'object');
    requireWorld(Array.isArray(item) || [Object.prototype, null].includes(Object.getPrototypeOf(item)));
    const descriptors = Object.getOwnPropertyDescriptors(item);
    requireWorld(Reflect.ownKeys(item).every(key => typeof key === 'string'));
    if (Array.isArray(item)) requireWorld(Object.keys(item).length === item.length);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (Array.isArray(item) && key === 'length') continue;
      requireWorld(Object.hasOwn(descriptor, 'value') && descriptor.enumerable);
      visit(descriptor.value, depth + 1);
    }
  }
  visit(value, 0);
  requireWorld(new TextEncoder().encode(JSON.stringify(value)).byteLength <= LIMITS.bytes, 'WORLD_LIMIT');
}
export function cloneJson(value) { assertJson(value); return JSON.parse(JSON.stringify(value)); }
export function freezeJson(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}
export function stableStringify(value) {
  assertJson(value);
  const sort = item => item === null || typeof item !== 'object' ? item : Array.isArray(item) ? item.map(sort)
    : Object.fromEntries(Object.keys(item).sort().map(key => [key, sort(item[key])]));
  return JSON.stringify(sort(value));
}
export function validateRef(ref, kinds = ENTITY_KINDS) {
  fields(ref, ['source_id', 'kind', 'id']); text(ref.source_id); text(ref.id); choice(ref.kind, kinds, 'WORLD_REFERENCE');
  return ref;
}
/** JSON tuples, never delimiter concatenation: opaque IDs may contain delimiters. */
export function refKey(ref) { validateRef(ref, [...ENTITY_KINDS, ...EDGE_KINDS, 'asset_binding']); return JSON.stringify([ref.source_id, ref.kind, ref.id]); }
export function scopeKey(scope) { fields(scope, ['id', 'revision']); text(scope.id); text(scope.revision); return JSON.stringify([scope.id, scope.revision]); }
function sourceRecord(record, sources) {
  fields(record, ['source_id', 'record_id', 'revision']); text(record.source_id); text(record.record_id); text(record.revision);
  requireWorld(sources.has(record.source_id), 'WORLD_SOURCE');
}
function evidence(value, sources, owner) {
  fields(value, ['class', 'verification', 'records']); choice(value.class, EVIDENCE_CLASSES, 'WORLD_EVIDENCE');
  choice(value.verification, ['unverified', 'source_asserted', 'independently_verified', 'failed'], 'WORLD_EVIDENCE');
  array(value.records, 128);
  const origin = sources.get(owner);
  requireWorld(origin, 'WORLD_SOURCE');
  // Derived observations retain their source cohort; synthetic sources cannot become live.
  requireWorld(value.class === origin.evidence_class || (value.class === 'derived' && origin.evidence_class === 'source_observed'), 'WORLD_EVIDENCE');
  for (const record of value.records) {
    sourceRecord(record, sources);
    requireWorld(sources.get(record.source_id).evidence_class === origin.evidence_class, 'WORLD_EVIDENCE');
  }
}
function recordAxes(record, sources) {
  text(record.revision); choice(record.availability, AVAILABILITY); choice(record.freshness, FRESHNESS); choice(record.completeness, COMPLETENESS);
  evidence(record.evidence, sources, record.ref.source_id);
  if (record.availability === 'available') requireWorld(record.evidence.records.length > 0, 'WORLD_EVIDENCE');
}
function validateEntity(entity, sources) {
  fields(entity, ENTITY_FIELDS); validateRef(entity.ref); recordAxes(entity, sources);
  requireWorld(entity.label === null || typeof entity.label === 'string' && entity.label.length <= 4096);
  fields(entity.identity, IDENTITY_FIELDS);
  for (const value of Object.values(entity.identity)) if (value !== null) text(value);
  fields(entity.axes, ['ownership', 'visibility', 'lifecycle', 'connectivity', 'action_authority']);
  choice(entity.axes.ownership, ['known', 'unknown', 'not_applicable']);
  choice(entity.axes.visibility, ['public', 'scoped', 'redacted', 'unknown']);
  choice(entity.axes.lifecycle, ['active', 'inactive', 'withdrawn', 'retired', 'unknown', 'not_applicable']);
  choice(entity.axes.connectivity, ['connected', 'disconnected', 'unknown', 'not_applicable']);
  choice(entity.axes.action_authority, ['unavailable', 'external_review', 'not_applicable']);
  object(entity.payload); array(entity.links, 2048);
  const links = new Set();
  for (const link of entity.links) {
    fields(link, ['role', 'target']); requireWorld(Object.hasOwn(LINK_KINDS, link.role), 'WORLD_REFERENCE');
    validateRef(link.target, LINK_KINDS[link.role]);
    const key = JSON.stringify([link.role, refKey(link.target)]);
    requireWorld(!links.has(key), 'WORLD_DUPLICATE'); links.add(key);
  }
  if (entity.availability === 'redacted') {
    requireWorld(entity.label === null && Object.values(entity.identity).every(value => value === null)
      && entity.links.length === 0 && Object.keys(entity.payload).length === 0 && entity.evidence.records.length === 0
      && entity.axes.visibility === 'redacted' && entity.axes.ownership === 'unknown'
      && entity.axes.action_authority === 'unavailable', 'WORLD_REDACTION');
    return;
  }
  const ownField = CANONICAL_ID[entity.ref.kind];
  if (ownField) requireWorld(entity.identity[ownField] === entity.ref.id, 'WORLD_REFERENCE');
  if (entity.ref.kind !== 'visual_asset') requireWorld(entity.identity.visual_asset_id === null, 'WORLD_REFERENCE');
  if (entity.ref.kind !== 'service') requireWorld(entity.identity.service_revision === null, 'WORLD_REFERENCE');
  if (entity.ref.kind === 'service') requireWorld(entity.identity.service_revision !== null, 'WORLD_REVISION');
  if (entity.axes.ownership === 'known') requireWorld(entity.links.some(link => link.role === 'owner'), 'WORLD_REFERENCE');
  for (const [field, role] of [['blueprint_id', 'blueprint'], ['room_id', 'room'], ['project_ref', 'project'], ['installation_ref', 'installation'], ['service_id', 'service']]) {
    if (field !== ownField && entity.identity[field] !== null) requireWorld(entity.links.some(link => link.role === role && link.target.id === entity.identity[field]), 'WORLD_REFERENCE');
  }
}
function tagged(value, knownKeys, check) {
  object(value);
  choice(value.status, ['known', 'unknown', 'not_applicable']);
  if (value.status === 'known') { fields(value, ['status', ...knownKeys]); check(value); }
  else fields(value, ['status']);
}
export function validateAmount(value) {
  try {
    tagged(value, ['value', 'unit', 'scale'], amount => {
      requireWorld(typeof amount.value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(amount.value) && !/\s/.test(amount.value), 'WORLD_AMOUNT');
      requireWorld(typeof amount.unit === 'string' && /^[A-Za-z][A-Za-z0-9._:/-]{0,95}$/.test(amount.unit) && !/\s/.test(amount.unit), 'WORLD_AMOUNT');
      requireWorld(Number.isInteger(amount.scale) && amount.scale >= 0 && amount.scale <= 18, 'WORLD_AMOUNT');
    });
  } catch { throw new WorldContractError('WORLD_AMOUNT'); }
  return value;
}
function authority(value, sources, owner) {
  tagged(value, ['not_before', 'not_after', 'source_record'], interval => {
    timestamp(interval.not_before); timestamp(interval.not_after);
    requireWorld(Date.parse(interval.not_before) < Date.parse(interval.not_after)); sourceRecord(interval.source_record, sources);
    requireWorld(sources.get(interval.source_record.source_id).evidence_class === sources.get(owner).evidence_class, 'WORLD_EVIDENCE');
  });
}
function execution(value) { tagged(value, ['id'], original => text(original.id)); }
function validateEdge(edge, sources) {
  fields(edge, ['ref', 'revision', 'source', 'target', 'evidence', 'availability', 'freshness', 'completeness', 'attachment', 'semantics']);
  validateRef(edge.ref, EDGE_KINDS); recordAxes(edge, sources);
  validateRef(edge.source, ENDPOINTS[edge.ref.kind][0]); validateRef(edge.target, ENDPOINTS[edge.ref.kind][1]);
  fields(edge.attachment, ['source', 'target']);
  for (const port of Object.values(edge.attachment)) if (port !== null) choice(port, PORTS);
  const value = edge.semantics;
  switch (edge.ref.kind) {
    case 'capability_offer':
      fields(value, ['state', 'service_revision']); choice(value.state, ['available', 'withdrawn', 'unknown']); text(value.service_revision); break;
    case 'permitted_contact':
      fields(value, ['state', 'message_class', 'authority_interval']); choice(value.state, ['permitted', 'denied', 'unknown']); text(value.message_class); authority(value.authority_interval, sources, edge.ref.source_id); break;
    case 'observed_exchange':
      fields(value, ['state', 'message_class', 'authority_interval', 'execution_original']);
      choice(value.state, ['proposed', 'queued', 'sent', 'accepted', 'refused', 'cancelled', 'failed', 'unknown']);
      text(value.message_class); authority(value.authority_interval, sources, edge.ref.source_id); execution(value.execution_original); break;
    case 'work_dependency':
      fields(value, ['state', 'dependency_kind']); choice(value.state, ['proposed', 'pending', 'satisfied', 'failed', 'cancelled', 'unknown']); text(value.dependency_kind); break;
    case 'method_lineage':
      fields(value, ['relation', 'rights']); choice(value.relation, ['release', 'fork', 'derived_from']); choice(value.rights, ['available', 'unavailable', 'unknown']); break;
    case 'economic_movement':
      fields(value, ['state', 'amount', 'ledger', 'finality']); choice(value.state, ['proposed', 'observed', 'reconciled', 'unknown']);
      validateAmount(value.amount); choice(value.ledger, ['prepaid', 'commercial', 'treasury', 'cost', 'unknown']); choice(value.finality, ['pending', 'final', 'unknown', 'not_applicable']); break;
  }
  if ([edge.source.kind, edge.target.kind].includes('visual_asset')) {
    requireWorld(edge.evidence.class === 'illustrative' && value.state === 'proposed', 'WORLD_EVIDENCE');
  }
  // Redacted relationships are omitted, not exposed as a hidden topology census.
  requireWorld(edge.availability !== 'redacted', 'WORLD_REDACTION');
}
function validateBinding(binding, sources) {
  fields(binding, ['ref', 'revision', 'visual_asset', 'subject', 'status', 'representation_role', 'evidence']);
  validateRef(binding.ref, ['asset_binding']); text(binding.revision); validateRef(binding.visual_asset, ['visual_asset']);
  choice(binding.status, ['bound', 'unavailable']); evidence(binding.evidence, sources, binding.ref.source_id);
  if (binding.status === 'bound') {
    validateRef(binding.subject, ['room', 'room_blueprint', 'shared_facility', 'room_family', 'visual_variant', 'template']); text(binding.representation_role);
  } else requireWorld(binding.subject === null && binding.representation_role === null, 'WORLD_REFERENCE');
}
function keyed(records) {
  const index = new Map();
  for (const record of records) { const key = refKey(record.ref); requireWorld(!index.has(key), 'WORLD_DUPLICATE'); index.set(key, record); }
  return index;
}
function checkReference(ref, index) {
  const target = index.get(refKey(ref));
  requireWorld(target && target.availability !== 'redacted', 'WORLD_REFERENCE');
  return target;
}
export function validateSnapshot(snapshot) {
  assertJson(snapshot);
  fields(snapshot, ['schema_version', 'mode', 'snapshot_id', 'as_of', 'visibility_scope_ref', 'completeness', 'source_revisions', 'entities', 'edges', 'asset_bindings', 'capabilities']);
  requireWorld(snapshot.schema_version === SNAPSHOT_VERSION, 'WORLD_SCHEMA');
  text(snapshot.snapshot_id); timestamp(snapshot.as_of); scopeKey(snapshot.visibility_scope_ref); choice(snapshot.completeness, COMPLETENESS);
  array(snapshot.source_revisions, LIMITS.sources); requireWorld(snapshot.source_revisions.length > 0, 'WORLD_SOURCE');
  const sources = new Map();
  for (const source of snapshot.source_revisions) {
    fields(source, ['source_id', 'revision', 'cursor', 'evidence_class', 'availability', 'freshness']); text(source.source_id); text(source.revision);
    fields(source.cursor, ['sequence', 'token']); integer(source.cursor.sequence); text(source.cursor.token);
    choice(source.evidence_class, ['illustrative', 'synthetic', 'source_observed']); choice(source.availability, AVAILABILITY); choice(source.freshness, FRESHNESS);
    requireWorld(!sources.has(source.source_id), 'WORLD_DUPLICATE'); sources.set(source.source_id, source);
  }
  const cohorts = [...new Set(snapshot.source_revisions.map(source => source.evidence_class))];
  const mode = cohorts.length > 1 ? 'mixed' : ({ illustrative: 'illustrative', synthetic: 'fixture', source_observed: 'observed' })[cohorts[0]];
  requireWorld(snapshot.mode === mode, 'WORLD_EVIDENCE');
  array(snapshot.entities, LIMITS.entities); array(snapshot.edges, LIMITS.edges); array(snapshot.asset_bindings, LIMITS.edges); array(snapshot.capabilities, 1024);
  snapshot.entities.forEach(entity => validateEntity(entity, sources));
  snapshot.edges.forEach(edge => validateEdge(edge, sources));
  snapshot.asset_bindings.forEach(binding => validateBinding(binding, sources));
  const entities = keyed(snapshot.entities); keyed(snapshot.edges); keyed(snapshot.asset_bindings);
  for (const entity of snapshot.entities) for (const link of entity.links) {
    const target = checkReference(link.target, entities);
    requireWorld(sources.get(entity.ref.source_id).evidence_class === sources.get(target.ref.source_id).evidence_class, 'WORLD_EVIDENCE');
  }
  for (const edge of snapshot.edges) {
    const origin = checkReference(edge.source, entities); const target = checkReference(edge.target, entities);
    requireWorld([origin, target].every(endpoint => sources.get(endpoint.ref.source_id).evidence_class === sources.get(edge.ref.source_id).evidence_class), 'WORLD_EVIDENCE');
    if (edge.ref.kind === 'capability_offer') requireWorld(edge.semantics.service_revision === target.identity.service_revision, 'WORLD_REVISION');
  }
  for (const binding of snapshot.asset_bindings) {
    const asset = checkReference(binding.visual_asset, entities);
    requireWorld(['illustrative', sources.get(binding.ref.source_id).evidence_class].includes(sources.get(asset.ref.source_id).evidence_class), 'WORLD_EVIDENCE');
    if (binding.subject !== null) {
      const subject = checkReference(binding.subject, entities);
      requireWorld(sources.get(subject.ref.source_id).evidence_class === sources.get(binding.ref.source_id).evidence_class, 'WORLD_EVIDENCE');
    }
  }
  const capabilities = new Set();
  for (const capability of snapshot.capabilities) {
    fields(capability, ['key', 'source_id', 'availability', 'reason']);
    choice(capability.key, ['inspect', 'replay', 'export', 'review_handoff']); text(capability.source_id); text(capability.reason);
    choice(capability.availability, ['available', 'unavailable']); requireWorld(sources.has(capability.source_id), 'WORLD_SOURCE');
    const key = JSON.stringify([capability.source_id, capability.key]); requireWorld(!capabilities.has(key), 'WORLD_DUPLICATE'); capabilities.add(key);
    if (capability.key === 'review_handoff' && capability.availability === 'available') {
      requireWorld(sources.get(capability.source_id).evidence_class === 'source_observed' && sources.get(capability.source_id).availability === 'available', 'WORLD_CAPABILITY');
    }
  }
  return snapshot;
}
export function validateEvent(event) {
  assertJson(event);
  fields(event, ['schema_version', 'event_id', 'source_id', 'source_revision', 'next_source_revision', 'base_snapshot_id', 'visibility_scope_ref', 'sequence', 'cursor', 'occurred_at', 'recorded_at', 'changes']);
  requireWorld(event.schema_version === EVENT_VERSION, 'WORLD_SCHEMA');
  for (const key of ['event_id', 'source_id', 'source_revision', 'next_source_revision', 'base_snapshot_id', 'cursor']) text(event[key]);
  scopeKey(event.visibility_scope_ref); integer(event.sequence); timestamp(event.occurred_at); timestamp(event.recorded_at);
  requireWorld(event.next_source_revision !== event.source_revision, 'WORLD_REVISION');
  array(event.changes, LIMITS.changes);
  const changed = new Set();
  for (const change of event.changes) {
    object(change);
    choice(change.op, ['put_entity', 'delete_entity', 'put_edge', 'delete_edge', 'put_binding', 'delete_binding']);
    const put = change.op.startsWith('put_'); const kind = change.op.split('_')[1];
    fields(change, ['op', put ? kind : 'ref', 'expected_revision']);
    requireWorld(change.expected_revision === null || typeof change.expected_revision === 'string' && change.expected_revision.length > 0);
    if (put) object(change[kind]);
    const ref = put ? change[kind].ref : change.ref;
    validateRef(ref, kind === 'entity' ? ENTITY_KINDS : kind === 'edge' ? EDGE_KINDS : ['asset_binding']);
    const key = refKey(ref); requireWorld(!changed.has(key), 'WORLD_DUPLICATE'); changed.add(key);
    requireWorld(ref.source_id === event.source_id, 'WORLD_SOURCE');
    if (!put) requireWorld(change.expected_revision !== null, 'WORLD_REVISION');
  }
  return event;
}
/** Fixture authoring helpers. Source ownership is still checked on full validation. */
export function makeEvidence(source_id, record_id, revision, evidenceClass = 'synthetic') {
  return { class: evidenceClass, verification: 'source_asserted', records: [{ source_id, record_id, revision }] };
}
export function makeEntity({ ref, label = null, revision = '1', identity = {}, links = [], payload = {}, evidence: suppliedEvidence, availability = 'available', freshness = 'current', completeness = 'complete', axes = {} }) {
  const identities = Object.fromEntries(IDENTITY_FIELDS.map(field => [field, null]));
  if (CANONICAL_ID[ref.kind]) identities[CANONICAL_ID[ref.kind]] = ref.id;
  return { ref, revision, label, identity: { ...identities, ...identity }, links, evidence: suppliedEvidence || makeEvidence(ref.source_id, ref.id, revision),
    availability, freshness, completeness, axes: { ownership: 'unknown', visibility: 'scoped', lifecycle: 'unknown', connectivity: 'unknown', action_authority: 'unavailable', ...axes }, payload };
}
