// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Fixture authoring only. Runtime state is owned by the shared world reducer.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SOURCE = 'creative-fixture-v1';
const ATLAS = 'creative-atlas-v1';
export const VARIANTS = Object.freeze(['success', 'receiver-offline', 'use-time-refusal', 'cancelled-obligation', 'corrupted-return', 'lost-response', 'unknown-reconciliation', 'method-import-severed']);
const scope = Object.freeze({ id: 'creative:scope:viewer', revision: '1' });
export const ref = (kind, id, source_id = SOURCE) => ({ source_id, kind, id });
const key = r => JSON.stringify([r.source_id, r.kind, r.id]);
const digest = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const iso = seconds => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();

function evidence(record_id, source_id = SOURCE, revision = '1') {
  return { class: 'synthetic', verification: 'source_asserted', records: [{ source_id, record_id, revision }] };
}
function entity(kind, id, label, payload = {}, links = [], identity = {}, source_id = SOURCE) {
  return {
    ref: ref(kind, id, source_id), revision: '1', label,
    identity: { visual_asset_id: null, blueprint_id: null, room_id: null, project_ref: null, installation_ref: null, service_id: null, service_revision: null, ...identity },
    links, evidence: evidence(id, source_id), availability: 'available', freshness: 'current', completeness: 'complete',
    axes: { ownership: 'not_applicable', visibility: 'scoped', lifecycle: 'not_applicable', connectivity: 'not_applicable', action_authority: 'unavailable' },
    payload: { mode: 'fixture', ...payload }
  };
}

export function buildScenario(variant = 'success', { root = ROOT } = {}) {
  if (!VARIANTS.includes(variant)) throw new Error('FIXTURE_VARIANT_UNKNOWN');
  const corpus = JSON.parse(readFileSync(resolve(root, 'corpus.json'), 'utf8'));
  const media = new Map(corpus.artifacts.map(a => [a.artifact_id.replace(/^creative:/, ''), a]));
  const atlasBytes = readFileSync(resolve(root, '../../../../backrooms/catalogue/bull-atlas.v1.json'));
  const atlas = JSON.parse(atlasBytes);
  const current = new Map(); const events = []; const trace = []; let sequence = 0;
  const room = id => ref('room', `creative:room:${id}`);
  const job = id => ref('job', `creative:original:${id}`);
  const art = id => ref('artifact', `creative:${id}`);
  const owner = id => ref('owner', `creative:owner:${id}`);
  const link = (role, target) => ({ role, target });
  function add(e) { current.set(key(e.ref), structuredClone(e)); return e; }
  function artifact(id) {
    const m = media.get(id); if (!m) throw new Error(`FIXTURE_ARTIFACT_UNKNOWN:${id}`);
    return entity('artifact', m.artifact_id, m.description, { ...m }, m.causal_inputs.map(i => link('derived_from', ref('artifact', i.artifact_id))));
  }
  function read(id) { return JSON.parse(readFileSync(resolve(root, media.get(id).path), 'utf8')); }
  function task(id, place, status = 'queued', extra = {}) {
    return entity('job', job(id).id, `Synthetic ${id} task`, {
      original_id: job(id).id, status, receipt_status: 'received', queue_status: 'queued', handling_status: 'not_started', contribution_status: 'none', human_review: 'pending', payment_status: 'none',
      attempt: 0, max_attempts: 2, review_cycle: 0, max_review_cycles: 2, deadline: iso(600), budget_atomic: '30', unit: 'fixture-credit', scale: 0, ...extra
    }, [link('room', room(place)), link('artifact', art('brief')), ...(['grain','splice'].includes(place) ? [link('workflow',ref('workflow',`creative:workflow:${place==='grain'?'GRAIN-02':'SPLICE-01'}`))] : [])]);
  }
  function updated(target, patch, moreLinks = []) {
    const before = current.get(key(target)); if (!before) throw new Error('FIXTURE_UPDATE_MISSING');
    const candidate=patch.candidate_id?media.get(patch.candidate_id.replace(/^creative:/,'')):null;
    return { ...structuredClone(before), payload: { ...before.payload, ...patch, ...(candidate?{candidate_revision:candidate.revision}:{}) }, links: [...before.links, ...moreLinks] };
  }
  function relation(kind, id, source, target, semantics) {
    return { ref: ref(kind, `creative:edge:${id}`), revision: '1', source, target, evidence: evidence(`creative:edge:${id}`), availability: 'available', freshness: 'current', completeness: 'complete', attachment: { source: kind === 'observed_exchange' ? 'OUT' : null, target: kind === 'observed_exchange' ? 'IN' : null }, semantics };
  }
  const exchange = (id, from, to, original, state) => relation('observed_exchange', id, room(from), room(to), { message_class: 'fixture-work-record', execution_original: { status: 'known', id: job(original).id }, authority_interval: { status: 'not_applicable' }, state });
  function emit(meaning, records = [], relations = [], occurredSeconds = (sequence + 1) * 4) {
    const changes = [];
    for (const record of [...records, ...relations]) {
      const k = key(record.ref); const previous = current.get(k); const revision = String(Number(previous?.revision || 0) + 1);
      const next = { ...structuredClone(record), revision, evidence: evidence(`creative:event:${variant}:${sequence + 1}`, SOURCE, `r${sequence + 1}`) };
      changes.push({ op: relations.includes(record) ? 'put_edge' : 'put_entity', [relations.includes(record) ? 'edge' : 'entity']: next, expected_revision: previous?.revision ?? null });
      current.set(k, next);
    }
    sequence++;
    events.push({ schema_version: 'spawn-observatory.event/v1', event_id: `creative:event:${variant}:${sequence}`, source_id: SOURCE, source_revision: `r${sequence - 1}`, next_source_revision: `r${sequence}`, base_snapshot_id: `creative:snapshot:${variant}:0`, visibility_scope_ref: scope, sequence, cursor: `creative:${variant}:${sequence}`, occurred_at: iso(occurredSeconds), recorded_at: iso(sequence * 4 + 1), changes });
    trace.push({ sequence, meaning, occurred_at: iso(occurredSeconds), recorded_at: iso(sequence * 4 + 1), quiet_until: iso((sequence + 1) * 4), event_id: events.at(-1).event_id });
  }
  for (const id of ['studio', 'craft', 'delivery']) add(entity('owner', owner(id).id, `Synthetic ${id} owner`, { controlling_identity: `creative:principal:${id}` }));
  for (const [id, label, accountOwner, blueprint] of [
    ['commissioner', 'Commissioning workroom', 'studio', null],
    ['splice', 'SPLICE-01 · fixture shot planner', 'studio', 'SPLICE-01'],
    ['grain', 'GRAIN-02 · fixture restoration workshop', 'craft', 'GRAIN-02'],
    ['clips', 'CLIPS-00 · fixture output room', 'delivery', null],
    ['method-destination', 'Method destination · inactive fixture workspace', 'studio', null]
  ]) {
    const e = entity('room', room(id).id, label, { purpose: id, installed: false, live_registration: false, method_import_status: id === 'method-destination' ? 'not_imported' : 'not_applicable', source_access: 'fixture_only', inherited_authority: [] }, [link('owner', owner(accountOwner)), ...(blueprint ? [link('blueprint', ref('room_blueprint', blueprint, ATLAS))] : [])], { room_id: room(id).id, blueprint_id: blueprint });
    e.axes.ownership = 'known'; e.axes.lifecycle = id === 'method-destination' ? 'inactive' : 'active'; e.axes.connectivity = id === 'grain' && variant === 'receiver-offline' ? 'disconnected' : 'connected'; add(e);
  }
  for (const id of ['SPLICE-01', 'GRAIN-02']) {
    const definition = atlas.rooms.find(r => r.id === id);
    add(entity('room_blueprint', id, id, { definition_hash: definition.definition_hash, input: definition.input, deliverable: definition.deliverable, acceptance: definition.acceptance, stages: definition.stages }, [], { blueprint_id: id }, ATLAS));
    const workflowRef = ref('workflow', `creative:workflow:${id}`);
    add(entity('workflow', workflowRef.id, `${id} ordered workflow`, { ordered_stage_ids: definition.stages.map(s => `${workflowRef.id}:${s.id}`), source_definition_hash: definition.definition_hash }, [link('blueprint', ref('room_blueprint', id, ATLAS))]));
    for (const [index, stage] of definition.stages.entries()) add(entity('workflow_stage', `${workflowRef.id}:${stage.id}`, `${id} ${stage.id}`, { ...stage, position: index, definition_hash: definition.definition_hash }, [link('workflow', workflowRef)]));
  }
  for (const [id, kind, role] of [['commissioner', 'human', 'commissioner'], ['director', 'human', 'reviewer'], ['restorer', 'software_agent', 'restoration'], ['planner', 'software_agent', 'shot_planning'], ['auditor', 'software_agent', 'coverage_review'], ['clipper', 'software_agent', 'video_clipping']]) add(entity('participant', `creative:${kind === 'human' ? 'human' : 'agent'}:${id}`, `Synthetic ${id}`, { participant_kind: kind, assigned_role: role, real_person: false }));
  add(entity('account', 'creative:account:cost', 'Synthetic cost account', { unit: 'fixture-credit', scale: 0, production_value: false, budget_atomic: '30' }));
  for (const id of ['source-frame', 'edit-mask', 'brief', 'source-footage']) add(artifact(id));
  const snapshot = {
    schema_version: 'spawn-observatory.world/v1', mode: 'fixture', snapshot_id: `creative:snapshot:${variant}:0`, as_of: iso(0), visibility_scope_ref: scope, completeness: 'complete',
    source_revisions: [
      { source_id: SOURCE, revision: 'r0', cursor: { sequence: 0, token: `creative:${variant}:0` }, evidence_class: 'synthetic', availability: 'available', freshness: 'current' },
      { source_id: ATLAS, revision: 'atlas-pinned-1', cursor: { sequence: 0, token: 'atlas:0' }, evidence_class: 'synthetic', availability: 'available', freshness: 'current' }
    ], entities: [...current.values()].map(e => structuredClone(e)), edges: [], asset_bindings: [], capabilities: []
  };
  const finish = () => ({ schema_version: 'creative-scenario/1', mode: 'fixture', variant, source_atlas: { path: 'backrooms/catalogue/bull-atlas.v1.json', sha256: digest(atlasBytes), blueprint_definition_hashes: Object.fromEntries(atlas.rooms.filter(r => ['GRAIN-02', 'SPLICE-01'].includes(r.id)).map(r => [r.id, r.definition_hash])) }, corpus_sha256: digest(readFileSync(resolve(root, 'corpus.json'))), snapshot, events, trace, expected: expectedFor(variant), place_requirements: placeRequirements() });
  emit('Commissioning brief is received by SPLICE; receipt does not establish completion.', [task('commission', 'splice')], [exchange('commission', 'commissioner', 'splice', 'commission', 'accepted')]);
  emit('SPLICE begins shot planning and issues independent restoration and coverage-audit tasks.', [updated(job('commission'), { status: 'handling', queue_status: 'dequeued', handling_status: 'running', attempt: 1 }), task('restoration', 'grain'), task('coverage-audit', 'splice')], [exchange('restoration-request', 'splice', 'grain', 'restoration', 'queued'), relation('work_dependency', 'restoration-dependency', job('commission'), job('restoration'), { state: 'pending', dependency_kind: 'accepted_specialist_contribution' }), relation('work_dependency', 'coverage-dependency', job('commission'), job('coverage-audit'), { state: 'pending', dependency_kind: 'shot_coverage_audit' })]);
  if (variant === 'receiver-offline') { emit('GRAIN remains disconnected. Queue is visible; no handling or return is fabricated.', [updated(job('restoration'), { waiting_reason: 'receiver_offline' })]); return finish(); }
  if (variant === 'use-time-refusal') { emit('Use-time permission is refused before GRAIN starts work.', [updated(job('restoration'), { status: 'refused', queue_status: 'none', waiting_reason: 'permission_refused', handling_status: 'not_started' })], [exchange('restoration-request', 'splice', 'grain', 'restoration', 'refused')]); return finish(); }
  emit('GRAIN and the coverage auditor begin distinct work in parallel.', [updated(job('restoration'), { status: 'handling', queue_status: 'dequeued', handling_status: 'running', attempt: 1 }), updated(job('coverage-audit'), { status: 'handling', queue_status: 'dequeued', handling_status: 'running', attempt: 1 })], [exchange('restoration-request', 'splice', 'grain', 'restoration', 'accepted')]);
  if (variant === 'cancelled-obligation') {
    emit('A retained cost observation records work already accrued.', [entity('obligation', 'creative:obligation:restoration', 'Accrued restoration obligation', { original_id: job('restoration').id, atomic: '3', unit: 'fixture-credit', scale: 0, settlement: 'unsettled', custody: 'not_applicable' }, [link('account', ref('account', 'creative:account:cost')), link('dependency', job('restoration'))]), updated(job('restoration'), { payment_status: 'obligation_accrued' })]);
    emit('Explicit cancellation stops the original task; the accrued obligation remains.', [updated(job('restoration'), { status: 'cancelled', handling_status: 'stopped', payment_status: 'unsettled', cancellation: 'explicit' })], [exchange('restoration-request', 'splice', 'grain', 'restoration', 'cancelled')]); return finish();
  }
  if (variant === 'corrupted-return') {
    emit('A returned packet fails the byte digest check; no artifact or review is accepted.', [updated(job('restoration'), { status: 'failed', handling_status: 'stopped', contribution_status: 'corrupt', expected_digest: media.get('candidate-1').sha256, received_digest: `sha256:${'0'.repeat(64)}` })], [exchange('restoration-return', 'grain', 'splice', 'restoration', 'failed')]); return finish();
  }
  if (['lost-response', 'unknown-reconciliation'].includes(variant)) {
    emit('The handling response is lost. The original stays unknown and is not relaunched.', [updated(job('restoration'), { status: 'unknown', handling_status: 'unknown', recovery_original_id: job('restoration').id, retry_kind: 'lookup_original', recovery_launches: 0 })]);
    if (variant === 'unknown-reconciliation') { emit('The source still cannot reconcile the original. No output, child or successful packet is invented.', [updated(job('restoration'), { reconciliation: 'unknown', recovery_original_id: job('restoration').id, retry_kind: 'lookup_original', recovery_launches: 0 })]); return finish(); }
    emit('A later retained observation recovers the same execution original.', [updated(job('restoration'), { status: 'handling', handling_status: 'running', reconciliation: 'recovered', recovery_original_id: job('restoration').id, retry_kind: 'lookup_original', recovery_launches: 0 })], [], 13);
  }
  emit('The parallel coverage audit returns independently.', [artifact('coverage-audit'), updated(job('coverage-audit'), { status: 'accepted', handling_status: 'complete', contribution_status: 'accepted', human_review: 'not_required', artifact_id: art('coverage-audit').id })], [relation('work_dependency', 'coverage-dependency', job('commission'), job('coverage-audit'), { state: 'satisfied', dependency_kind: 'shot_coverage_audit' })]);
  emit('GRAIN returns candidate revision 1; receipt does not mean human acceptance.', [artifact('candidate-1'), updated(job('restoration'), { status: 'returned', handling_status: 'complete', contribution_status: 'returned', candidate_id: art('candidate-1').id, candidate_digest: media.get('candidate-1').sha256, human_review: 'pending' })], [exchange('restoration-return', 'grain', 'splice', 'restoration', 'accepted')]);
  const reviewEntity = id => { const d = read(id); return entity('review', d.decision_id, `Synthetic ${d.decision}`, d, [link('artifact', ref('artifact', d.candidate.artifact_id)), link('participant', ref('participant', d.actor_id))]); };
  emit('The director requests correction of exact candidate revision 1.', [artifact('review-1'), reviewEntity('review-1'), updated(job('restoration'), { status: 'handling', handling_status: 'running', human_review: 'correction_requested', review_cycle: 1, attempt: 2, selected_review_id: 'creative:review:restore:1' })]);
  emit('GRAIN returns a distinct candidate revision 2, still awaiting its own review.', [artifact('corrected-master'), updated(job('restoration'), { status: 'returned', handling_status: 'complete', human_review: 'pending', candidate_id: art('corrected-master').id, candidate_digest: media.get('corrected-master').sha256, selected_review_id: null })]);
  emit('The director accepts exact revision 2 and its mask-bound patch; the earlier approval is not reused.', [artifact('review-2'), reviewEntity('review-2'), artifact('restoration-contribution'), updated(job('restoration'), { status: 'accepted', contribution_status: 'accepted', human_review: 'accepted', review_cycle: 2, selected_review_id: 'creative:review:restore:2', contribution_id: art('restoration-contribution').id, accepted_digest: media.get('corrected-master').sha256, payment_status: 'unsettled' })], [relation('work_dependency', 'restoration-dependency', job('commission'), job('restoration'), { state: 'satisfied', dependency_kind: 'accepted_specialist_contribution' })]);
  emit('SPLICE integrates both contributions into a distinct shot board and animatic.', [artifact('shot-board'), artifact('animatic'), updated(job('commission'), { integrated_artifact_id: art('animatic').id, board_artifact_id: art('shot-board').id, contribution_ids: [art('restoration-contribution').id, art('coverage-audit').id] })]);
  emit('The planner selects exact footage and permitted ranges for CLIPS.', [artifact('footage-selection'), task('clips', 'clips', 'queued', { source_artifact_id: art('animatic').id, selected_range: { start_ms: 2000, end_ms: 5000 }, permitted_ranges: [{ start_ms: 1000, end_ms: 5000 }] })], [exchange('clips-offer', 'splice', 'clips', 'clips', 'accepted')]);
  emit('CLIPS begins the admitted synthetic output task.', [updated(job('clips'), { status: 'handling', handling_status: 'running', queue_status: 'dequeued', attempt: 1 })]);
  emit('CLIPS returns a playable teaser and descriptive captions; human review remains pending.', [artifact('teaser'), artifact('teaser-captions'), updated(job('clips'), { status: 'returned', handling_status: 'complete', contribution_status: 'returned', candidate_id: art('teaser').id, candidate_digest: media.get('teaser').sha256 })]);
  emit('The commissioner accepts the exact teaser. Payment remains unsettled.', [artifact('final-review'), reviewEntity('final-review'), updated(job('clips'), { status: 'accepted', contribution_status: 'accepted', human_review: 'accepted', selected_review_id: 'creative:review:final', accepted_digest: media.get('teaser').sha256, review_cycle: 1, payment_status: 'unsettled' }), updated(job('commission'), { status: 'accepted', handling_status: 'complete', human_review: 'accepted', final_artifact_id: art('teaser').id, candidate_id: art('teaser').id, candidate_digest: media.get('teaser').sha256, accepted_digest: media.get('teaser').sha256, selected_review_id: 'creative:review:final', review_cycle: 1, payment_status: 'unsettled' })]);
  emit('Independent fixture cost observations reconcile accrued obligations and remaining budget without claiming settlement.', [artifact('accounting'), ...read('accounting').obligations.map(o => entity('obligation', `creative:obligation:${o.original_id.split(':').at(-1)}`, `Synthetic ${o.original_id} obligation`, { ...o, atomic: o.accrued_atomic, unit: 'fixture-credit', scale: 0, settlement: 'unsettled', custody: 'not_applicable' }, [link('account', ref('account', 'creative:account:cost')), link('dependency', ref('job', o.original_id))]))]);
  emit('The accepted restoration becomes a frozen method release with explicit rights and no inherited authority.', [artifact('method-release'), entity('method_release', 'creative:method:restoration:v1', 'Frozen synthetic patch method', read('method-release'), [link('artifact', art('method-release')), link('derived_from', art('restoration-contribution'))])], [relation('method_lineage', 'method-release', art('restoration-contribution'), ref('method_release', 'creative:method:restoration:v1'), { relation: 'release', rights: 'available' })]);
  emit('The source live-access channel is severed; the frozen local bundle remains available.', [updated(room('grain'), { source_access: 'severed' })]);
  emit('The inactive destination imports the frozen recipe and evaluates it on a new original without inherited authority.', [artifact('evaluation'), updated(room('method-destination'), { method_import_status: 'imported', method_release_id: 'creative:method:restoration:v1', evaluation_original_id: 'creative:original:import-evaluation', evaluation_id: 'creative:evaluation:import', inherited_authority: [], source_live_access: 'severed' })], [relation('method_lineage', 'method-import', ref('method_release', 'creative:method:restoration:v1'), room('method-destination'), { relation: 'fork', rights: 'available' })]);
  return finish();
}

export function expectedFor(variant) {
  const success = ['success', 'lost-response', 'method-import-severed'].includes(variant);
  return { mode: 'fixture', places: 5, max_attempts: 2, max_review_cycles: 2, original_id: 'creative:original:restoration',
    restoration_status: success ? 'accepted' : ({ 'receiver-offline': 'queued', 'use-time-refusal': 'refused', 'cancelled-obligation': 'cancelled', 'corrupted-return': 'failed', 'unknown-reconciliation': 'unknown' })[variant],
    final_output: success ? 'creative:teaser' : null, method_imported: success, payment_settled: false,
    retained_obligation_atomic: variant === 'cancelled-obligation' ? '3' : success ? '15' : '0',
    completed_journey: success, no_new_original_on_recovery: true };
}

export function placeRequirements() {
  return [
    { place_id: 'creative:room:commissioner', purpose: 'brief, bounded budget, source permission, final review', blueprint_id: null, asset_status: 'unmapped', owner_issue: 842 },
    { place_id: 'creative:room:grain', purpose: 'original/mask/candidate comparison and exact patch review', blueprint_id: 'GRAIN-02', asset_status: 'production_workshop_required', owner_issue: 843 },
    { place_id: 'creative:room:splice', purpose: 'parallel contribution integration, board, animatic and scoped CLIPS handoff', blueprint_id: 'SPLICE-01', asset_status: 'preserved_master_candidate_requires_explicit_binding', owner_issue: 843 },
    { place_id: 'creative:room:clips', purpose: 'selected footage ranges, playable teaser and acceptance', blueprint_id: null, directory_role: 'CLIPS-00', asset_status: 'unmapped', owner_issue: 843 },
    { place_id: 'creative:room:method-destination', purpose: 'frozen release, inactive import and isolated local evaluation', blueprint_id: null, asset_status: 'unmapped', owner_issue: 849 }
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--write')) throw new Error('Explicit --write is required to regenerate committed fixture event records.');
  const packs = VARIANTS.map(v => buildScenario(v));
  writeFileSync(resolve(ROOT, 'scenarios.json'), `${JSON.stringify({ schema_version: 'creative-pack/1', mode: 'fixture', scenarios: packs }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ mode: 'fixture', scenarios: packs.length, events: packs.reduce((n, p) => n + p.events.length, 0) })}\n`);
}
