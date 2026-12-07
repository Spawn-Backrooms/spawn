// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { loadFixture, createFixtureSession, selectRoomDetail } from './fixture.js';
import { loadArtifactPreview } from './media.js';
import { loadAtlas, selectBlueprint } from './atlas.js';

const $ = id => document.getElementById(id);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const ROOM_COPY = Object.freeze([
  ['commissioner', 'Commissioner', 'Brief & final review'], ['splice', 'SPLICE-01', 'Planning & integration'],
  ['grain', 'GRAIN-02', 'Restoration & correction'], ['clips', 'CLIPS-00', 'Scoped video output'],
  ['method-destination', 'Method workspace', 'Frozen reuse & evaluation'],
]);
const ZONES = Object.freeze([['work', 'Work', 'Domain work area'], ['memory', 'Memory', 'Memory spine'], ['stewardship', 'Review', 'Stewardship station'], ['exchange', 'Exchange', 'Exchange frame'], ['resources', 'Resources', 'Resource foundation']]);
const SCENARIOS = Object.freeze({ success: 'Complete creative journey', 'receiver-offline': 'Receiver offline', 'use-time-refusal': 'Refused at use time', 'cancelled-obligation': 'Cancelled · obligation retained', 'corrupted-return': 'Corrupted return', 'lost-response': 'Lost response · recovered', 'unknown-reconciliation': 'Reconciliation remains unknown', 'method-import-severed': 'Frozen method · source severed' });
const INITIAL_ROOM = 'creative:room:commissioner';
const state = { scenario: 'success', cursor: 0, selectedRoom: INITIAL_ROOM, selectedZone: 'work', selectedPort: 'IN', selectedJob: null, selectedArtifact: null, comparison: false, interior: false, renderer: 'loading', diagramRequested: false };
let bundle, session, scene, atlas, atlasId = 'GRAIN-02', routeRestoring = false;
let previewController, previewEpoch = 0, bootEpoch = 0, sceneEpoch = 0, announceTimer;
let objectURLs = [], labels = new Map(), returnFocus;
const NS = 'http://www.w3.org/2000/svg';

function el(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
function button(text, handler, className = 'record-button') { const node = el('button', text, className); node.type = 'button'; node.addEventListener('click', handler); return node; }
function section(title, description) { const node = el('section', undefined, 'detail-section'); node.append(el('h3', title)); if (description) node.append(el('p', description)); return node; }
function announce(message) { clearTimeout(announceTimer); announceTimer = setTimeout(() => { $('journey-announcement').textContent = message; }, 100); }
function human(value) { return value == null ? 'Unavailable' : String(value).replaceAll('_', ' '); }
function titleFor(id) { return ROOM_COPY.find(row => `creative:room:${row[0]}` === id)?.[1] ?? id; }
function entity(kind, id) { return session?.view.entities.find(item => item.ref.source_id === 'creative-fixture-v1' && item.ref.kind === kind && item.ref.id === id) ?? null; }
function available(kind) { return (session?.view.entities ?? []).filter(item => item.ref.kind === kind && item.availability === 'available'); }
function facts(parent, pairs) {
  const list = el('dl', undefined, 'facts');
  for (const [label, value, mono] of pairs) { if (value == null) continue; const row = el('div'); row.append(el('dt', label), el('dd', String(value), mono ? 'mono' : undefined)); list.append(row); }
  parent.append(list); return list;
}
function chip(value) { const node = el('span', human(value), 'state-chip'); node.dataset.state = String(value); return node; }
function roomDetail() { return selectRoomDetail(session, state.selectedRoom); }
function currentJob() { const jobs = roomDetail()?.jobs ?? []; return jobs.find(job => job.ref.id === state.selectedJob) ?? jobs[0] ?? null; }
function artifactName(item) { return item.ref.id.replace('creative:', '').replaceAll('-', ' '); }
// The immutable corpus describes the complete story. Previews use visual
// descriptions without future decisions or inferred source approval; exact
// retained reviews are presented separately at the selected checkpoint.
const PREVIEW_DESCRIPTIONS = Object.freeze({
  'creative:candidate-1': 'First restoration candidate removes the lower scratch and leaves a dark upper segment. Its review is shown separately for this exact revision.',
  'creative:corrected-master': 'Second restoration candidate restores the masked patch. Pixels outside the mask match the source exactly. Its review is shown separately for this exact revision.',
  'creative:teaser': 'Lossless VP9 teaser derived by decoding and trimming the exact selected animatic at 2000–5000 ms. No audio.',
});
function artifactDescription(item) { return PREVIEW_DESCRIPTIONS[item.ref.id] ?? item.payload.description; }
function artifactButton(item, description) {
  const node = button('', () => openArtifact(item.ref.id)); node.dataset.artifact = item.ref.id;
  node.append(el('strong', artifactName(item)), el('small', description ?? `${item.payload.media_type} · revision ${item.payload.revision} · ${item.payload.bytes} bytes`)); return node;
}
function listArtifacts(parent, records, empty = 'No artifact is available at this checkpoint.') {
  if (!records.length) { parent.append(el('p', empty, 'quiet')); return; }
  const list = el('div', undefined, 'record-list'); records.forEach(record => list.append(artifactButton(record))); parent.append(list);
}

function persistRoute(push = false) {
  if (!session || routeRestoring) return;
  const url = new URL(location.href);
  for (const [key, value] of Object.entries({ scenario: state.scenario, cursor: state.cursor, room: state.selectedRoom, zone: state.selectedZone, port: state.selectedPort, task: state.selectedJob, artifact: state.selectedArtifact, compare: state.comparison ? 'restoration' : null, interior: state.interior ? '1' : null, renderer: state.diagramRequested ? 'diagram' : null })) {
    if (value == null) url.searchParams.delete(key); else url.searchParams.set(key, String(value));
  }
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url);
}
function restoreRoute() {
  const params = new URLSearchParams(location.search); routeRestoring = true;
  const returnId = returnFocus?.id, returnArtifact = returnFocus?.dataset?.artifact;
  closeArtifact(false);
  state.scenario = Object.hasOwn(SCENARIOS, params.get('scenario')) ? params.get('scenario') : 'success';
  const scenario = bundle.scenarios.find(item => item.variant === state.scenario);
  const cursor = params.get('cursor'); state.cursor = cursor && /^\d{1,4}$/.test(cursor) ? Math.min(scenario.events.length, Number(cursor)) : 0;
  state.selectedRoom = ROOM_COPY.some(row => `creative:room:${row[0]}` === params.get('room')) ? params.get('room') : INITIAL_ROOM;
  state.selectedZone = ZONES.some(row => row[0] === params.get('zone')) ? params.get('zone') : 'work';
  state.selectedPort = ['IN', 'OUT', 'ECON', 'GOV'].includes(params.get('port')) ? params.get('port') : 'IN';
  state.selectedJob = params.get('task'); state.interior = params.get('interior') === '1'; state.diagramRequested = params.get('renderer') === 'diagram';
  session = createFixtureSession(bundle, state.scenario, state.cursor); reconcileSelection(); renderAll();
  if (state.interior) scene?.enterRoom(state.selectedRoom, { instant: true }); else scene?.leaveRoom({ instant: true });
  const artifact = params.get('artifact');
  if (artifact && entity('artifact', artifact)?.availability === 'available') {
    if (params.get('compare') === 'restoration' && canCompare() && artifact === currentJob().payload.candidate_id) openComparison(false); else openArtifact(artifact, false);
  } else if (artifact) announce('The requested artifact is unavailable at this checkpoint.');
  if ($('artifact-dialog').open) {
    // renderAll reconstructs the inspector controls. Resolve a current return
    // target for route restoration, including pageshow followed by popstate.
    const previous = returnId ? $(returnId) : returnArtifact ? $('journey-detail').querySelector(`[data-artifact="${CSS.escape(returnArtifact)}"]`) : null;
    const selected = state.comparison ? $('journey-detail').querySelector('#compare-restoration') : $('journey-detail').querySelector(`[data-artifact="${CSS.escape(state.selectedArtifact)}"]`);
    returnFocus = previous && !$('artifact-dialog').contains(previous) ? previous : selected || $('journey-detail');
  }
  routeRestoring = false; persistRoute();
}
function reconcileSelection() {
  const jobs = roomDetail()?.jobs ?? [];
  if (!jobs.some(job => job.ref.id === state.selectedJob)) state.selectedJob = jobs[0]?.ref.id ?? null;
}
function chooseRoom(id, { push = true, focus = false } = {}) {
  if (!entity('room', id) || entity('room', id).availability !== 'available') return;
  closeArtifact(false); state.selectedRoom = id; state.selectedJob = null; reconcileSelection();
  if (state.interior) scene?.enterRoom(id, { instant: motion.matches || document.documentElement.dataset.input === 'keyboard' });
  renderAll(); persistRoute(push); announce(`${titleFor(id)}. ${currentJob() ? human(currentJob().payload.status) : 'No retained task at this checkpoint'}.`);
  if (focus) $('journey-detail').focus({ preventScroll: true });
}
function chooseZone(zone, { push = true } = {}) {
  if (!ZONES.some(row => row[0] === zone)) return;
  closeArtifact(false); state.selectedZone = zone; renderInspector(); updateScene(); persistRoute(push);
}
function setCursor(cursor, push = false) {
  if (!session || !Number.isInteger(cursor)) return;
  closeArtifact(false); state.cursor = Math.max(0, Math.min(session.eventCount, cursor));
  session = createFixtureSession(bundle, state.scenario, state.cursor); reconcileSelection(); renderAll(); persistRoute(push);
  announce(`Observation ${state.cursor} of ${session.eventCount}. ${$('journey-observation').textContent}`);
}

function buildNavigation() {
  const list = $('journey-rooms'); list.replaceChildren();
  ROOM_COPY.forEach(([id, title, purpose], index) => {
    const ref = `creative:room:${id}`; const node = button('', () => chooseRoom(ref), 'room-choice'); node.dataset.room = ref;
    const text = el('span'); text.append(el('strong', title), el('small', purpose)); node.append(el('span', String(index + 1).padStart(2, '0'), 'room-number'), text); list.append(node);
  });
  $('journey-zones').replaceChildren(...ZONES.map(([id, title, description]) => { const node = button(title, () => chooseZone(id), ''); node.dataset.zone = id; node.title = description; return node; }));
  $('journey-scenario').replaceChildren(...Object.entries(SCENARIOS).map(([id, label]) => { const option = el('option', label); option.value = id; return option; }));
}
function renderAll() {
  if (!session) return;
  document.querySelectorAll('[data-room]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.room === state.selectedRoom)));
  $('journey-scenario').value = state.scenario;
  $('journey-cursor').max = String(session.eventCount); $('journey-cursor').value = String(state.cursor);
  $('journey-count').textContent = `${state.cursor} / ${session.eventCount}`;
  const observation = state.cursor === 0 ? 'Initial inputs; no task has started.' : session.scenario.trace[state.cursor - 1].meaning;
  $('journey-observation').textContent = observation;
  $('journey-cursor').setAttribute('aria-valuetext', `Observation ${state.cursor} of ${session.eventCount}. ${observation}`);
  $('journey-previous').disabled = state.cursor === 0; $('journey-next').disabled = state.cursor === session.eventCount;
  for (const id of ['journey-scenario', 'journey-cursor', 'open-events', 'export-journey']) $(id).disabled = false;
  $('stage-context').textContent = state.interior ? `${titleFor(state.selectedRoom)} / ${ZONES.find(row => row[0] === state.selectedZone)[2]}` : 'A brief, a correction, a decision, a new method.';
  renderInspector(); renderDiagram(); updateScene();
}
function renderInspector() {
  const detail = roomDetail(); if (!detail?.room) return;
  const copy = ROOM_COPY.find(row => `creative:room:${row[0]}` === state.selectedRoom);
  $('journey-room-title').textContent = copy[1]; $('journey-room-purpose').textContent = copy[2];
  $('enter-room').textContent = state.interior ? 'Leave workspace ↙' : 'Enter workspace ↗'; $('enter-room').setAttribute('aria-pressed', String(state.interior));
  document.querySelectorAll('[data-zone]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.zone === state.selectedZone)));
  const content = $('journey-detail'); const focusedId = document.activeElement?.dataset?.job; content.replaceChildren();
  const intro = section(ZONES.find(row => row[0] === state.selectedZone)[2]);
  const status = el('div', undefined, 'state-line'); status.append(chip('fixture'), chip(detail.room.axes.lifecycle)); if (detail.room.axes.connectivity === 'disconnected') status.append(chip('disconnected')); intro.append(status);
  intro.append(el('p', state.selectedRoom === 'creative:room:method-destination' ? `Method import: ${human(detail.room.payload.method_import_status)}. The destination remains inactive.` : `${detail.jobs.length} retained task${detail.jobs.length === 1 ? '' : 's'} at this checkpoint.`, 'quiet'));
  facts(intro, [['Surface', 'Available for read-only inspection'], ['Station assignment', 'No workstation assignment record'], ['Source channel', human(detail.room.payload.source_live_access ?? detail.room.payload.source_access)]]);
  content.append(intro);
  if (state.selectedZone === 'work') renderWork(content, detail);
  if (state.selectedZone === 'memory') renderMemory(content, detail);
  if (state.selectedZone === 'stewardship') renderReviews(content, detail);
  if (state.selectedZone === 'exchange') renderExchange(content, detail);
  if (state.selectedZone === 'resources') renderResources(content, detail);
  const identity = section('Place identity'); identity.append(el('p', detail.room.ref.id, 'identity'));
  facts(identity, [['Evidence', 'Synthetic fixture'], ['Blueprint', detail.room.identity.blueprint_id ?? 'Unassigned'], ['Campus', 'Unassigned · authoritative roster pending'], ['Action authority', human(detail.room.axes.action_authority)]]); content.append(identity);
  $('journey-inspector').setAttribute('aria-busy', 'false');
  if (focusedId) content.querySelector(`[data-job="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
}
function renderWork(content, detail) {
  const tasks = section('Tasks at this checkpoint');
  if (!detail.jobs.length) tasks.append(el('p', 'No task is retained for this room at this checkpoint. The workspace itself does not establish execution.', 'quiet'));
  const list = el('div', undefined, 'record-list');
  detail.jobs.forEach(job => { const node = button('', () => { state.selectedJob = job.ref.id; renderInspector(); persistRoute(true); }); node.dataset.job = job.ref.id; node.setAttribute('aria-pressed', String(job.ref.id === state.selectedJob)); node.append(el('strong', job.ref.id.replace('creative:original:', '').replaceAll('-', ' ')), el('small', `${human(job.payload.status)} · attempt ${job.payload.attempt} of ${job.payload.max_attempts}`)); list.append(node); });
  tasks.append(list); content.append(tasks);
  const job = currentJob();
  if (job) {
    const evidence = section('Current task record'); evidence.append(chip(job.payload.status));
    facts(evidence, [['Original', job.ref.id, true], ['Receipt', human(job.payload.receipt_status)], ['Queue', human(job.payload.queue_status)], ['Handling', human(job.payload.handling_status)], ['Contribution', human(job.payload.contribution_status)], ['Human review', human(job.payload.human_review)], ['Payment', human(job.payload.payment_status)], ['Attempts', `${job.payload.attempt} / ${job.payload.max_attempts}`], ['Review cycles', `${job.payload.review_cycle} / ${job.payload.max_review_cycles}`]]);
    if (job.payload.selected_range) {
      facts(evidence, [['Selected footage', `${job.payload.selected_range.start_ms}–${job.payload.selected_range.end_ms} ms`], ['Permitted ranges', (job.payload.permitted_ranges ?? []).map(range => `${range.start_ms}–${range.end_ms} ms`).join('; ')], ['Source artifact', job.payload.source_artifact_id, true]]);
      const source = entity('artifact', job.payload.source_artifact_id); if (source) evidence.append(artifactButton(source, 'Inspect the exact selected source revision'));
    }
    if (job.payload.candidate_id) {
      evidence.append(el('h4', 'Current candidate'));
      const candidate = entity('artifact', job.payload.candidate_id); if (candidate) evidence.append(artifactButton(candidate, `Revision ${job.payload.candidate_revision ?? candidate.payload.revision} · review ${human(job.payload.human_review)}`));
    }
    if (canCompare()) { const compare = button('Compare source, mask & current candidate ↗', () => openComparison(), 'button button-primary'); compare.id = 'compare-restoration'; compare.style.marginTop = '14px'; evidence.append(compare); }
    const linked = [job.payload.artifact_id, job.payload.contribution_id, ...(job.payload.contribution_ids ?? []), job.payload.board_artifact_id, job.payload.integrated_artifact_id, job.payload.final_artifact_id].filter(Boolean);
    if (linked.length) { evidence.append(el('h4', 'Contributions & integrated outputs')); listArtifacts(evidence, [...new Set(linked)].map(id => entity('artifact', id)).filter(Boolean)); }
    content.append(evidence);
  }
  const workflows = detail.workflows ?? [];
  for (const workflow of workflows) {
    const stages = (detail.stages ?? []).filter(stage => stage.links.some(link => link.role === 'workflow' && link.target.id === workflow.ref.id));
    const ordered = workflow.payload.ordered_stage_ids.map(id => stages.find(stage => stage.ref.id === id)).filter(Boolean);
    const work = section('Ordered blueprint workflow', 'Source stage definitions. Execution progress is established by task records, not by this list.');
    appendStages(work, ordered.map(stage => ({ id: stage.payload.id ?? stage.ref.id.split(':').at(-1), contributor: stage.payload.contributor, evidence: stage.payload.evidence })), workflow.ref.id);
    work.append(button('Inspect the exact blueprint ↗', () => openAtlas(workflow.links.find(link => link.role === 'blueprint')?.target.id), 'text-button')); content.append(work);
  }
  const artifacts = section('Shared fixture archive', 'Permitted artifacts across this journey at the exact checkpoint. This archive does not assign every artifact to this room.'); listArtifacts(artifacts, available('artifact')); content.append(artifacts);
}
function renderMemory(content, detail) {
  const memory = section('Related retained artifacts', 'Inputs, contributions and integrated outputs linked to this room keep their own identities and revisions.'); listArtifacts(memory, detail.artifacts); content.append(memory);
  const methods = section('Journey methods & lineage', 'Fixture-wide method records. The source and destination identities below establish each relationship.'); const releases = available('method_release');
  if (!releases.length) methods.append(el('p', 'No frozen method release is retained at this checkpoint.', 'quiet'));
  for (const release of releases) { methods.append(el('h4', release.label)); facts(methods, [['Method', release.ref.id, true], ['Live source required', human(release.payload.live_source_access_required)], ['Inherited authority', Array.isArray(release.payload.inherited_authority) && release.payload.inherited_authority.length === 0 ? 'None' : 'Unavailable']]); const linked = release.links.filter(link => link.target.kind === 'artifact').map(link => entity('artifact', link.target.id)).filter(Boolean); listArtifacts(methods, linked); }
  for (const edge of session.view.edges.filter(item => item.ref.kind === 'method_lineage')) { methods.append(el('p', `${edge.source.id} → ${edge.target.id}`, 'identity')); methods.append(el('p', `${human(edge.semantics.relation)} · ${human(edge.semantics.rights)} rights`, 'quiet')); }
  methods.append(el('p', 'Frozen patch evaluation demonstrates reuse of this specific local bundle. It does not qualify a general restoration service.', 'quiet')); content.append(methods);
}
function renderReviews(content, detail) {
  const reviews = section('Room-related decisions', 'These decisions relate to artifacts used by this room. Each names an exact candidate revision and digest; they do not automatically apply to every task.');
  const job = currentJob(); if (job) facts(reviews, [['Selected task', job.ref.id, true], ['Task review status', human(job.payload.human_review)]]);
  const records = detail.reviews.filter(record => record.availability === 'available');
  if (!records.length) reviews.append(el('p', 'No human decision is retained at this checkpoint.', 'quiet'));
  for (const review of records) {
    reviews.append(el('h4', human(review.payload.decision)), el('p', review.payload.reason));
    facts(reviews, [['Decision', review.ref.id, true], ['Reviewer', review.payload.actor_id, true], ['Candidate', review.payload.candidate?.artifact_id, true], ['Revision', review.payload.candidate?.revision], ['Digest', review.payload.candidate?.sha256, true]]);
    const candidate = entity('artifact', review.payload.candidate?.artifact_id); if (candidate) reviews.append(artifactButton(candidate, 'Inspect this exact reviewed candidate'));
  }
  content.append(reviews);
  const people = section('Fixture participants', 'These are synthetic people and agents with declared roles. Their presence does not establish a task assignment or execution.');
  for (const participant of available('participant')) facts(people, [[participant.label, `${human(participant.payload.participant_kind)} · ${human(participant.payload.assigned_role)}`]]);
  content.append(people);
}
function renderExchange(content, detail) {
  const exchange = section('Record-backed ports'); const tabs = el('div', undefined, 'port-choices');
  for (const port of ['IN', 'OUT', 'ECON', 'GOV']) { const node = button(port, () => { state.selectedPort = port; renderInspector(); updateScene(); persistRoute(true); }, ''); node.dataset.port = port; node.setAttribute('aria-pressed', String(state.selectedPort === port)); tabs.append(node); }
  exchange.append(tabs);
  const edges = session.view.edges.filter(edge => edge.ref.kind === 'observed_exchange' && (state.selectedPort === 'IN' ? edge.target.id === detail.room.ref.id : state.selectedPort === 'OUT' && edge.source.id === detail.room.ref.id));
  if (state.selectedPort === 'GOV') exchange.append(el('p', 'No action authority is available in this fixture. Inspecting a port or a review grants no permission.'));
  else if (state.selectedPort === 'ECON') { exchange.append(el('p', 'Obligations are separate retained records. No payment movement is inferred from a connection.')); exchange.append(button('Inspect resource records →', () => chooseZone('resources'), 'text-button')); }
  else if (!edges.length) exchange.append(el('p', 'No exchange record is retained at this port at this checkpoint.', 'quiet'));
  for (const edge of edges) {
    const other = state.selectedPort === 'IN' ? edge.source.id : edge.target.id;
    const node = button('', () => chooseRoom(other)); node.append(el('strong', `${titleFor(edge.source.id)} → ${titleFor(edge.target.id)}`), el('small', `${human(edge.semantics.state)} · ${edge.semantics.execution_original?.id ?? 'Original unavailable'}`)); exchange.append(node);
  }
  content.append(exchange);
  const deps = section('Journey work dependencies', 'Retained dependencies across the fixture; exact original task identities remain visible.'); const dependencies = session.view.edges.filter(edge => edge.ref.kind === 'work_dependency');
  if (!dependencies.length) deps.append(el('p', 'No dependency record is retained at this checkpoint.', 'quiet'));
  for (const edge of dependencies) { deps.append(el('p', `${edge.source.id} → ${edge.target.id}`, 'identity'), el('p', `${human(edge.semantics.state)} · ${human(edge.semantics.dependency_kind)}`)); }
  content.append(deps);
}
function renderResources(content, detail) {
  const resources = section('Recorded obligations', 'Accepted work, accrued cost and settlement are separate. Fixture credits have no production value.');
  const obligations = detail.obligations.filter(record => record.availability === 'available');
  if (!obligations.length) resources.append(el('p', 'No obligation record is retained at this checkpoint. This is not a claim of zero actual cost.', 'quiet'));
  for (const record of obligations) { resources.append(el('h4', record.ref.id.replace('creative:obligation:', ''))); facts(resources, [['Original', record.payload.original_id, true], ['Accrued', `${record.payload.atomic ?? record.payload.accrued_atomic} ${record.payload.unit} (scale ${record.payload.scale})`], ['Settlement', human(record.payload.settlement)], ['Custody', human(record.payload.custody)]]); }
  const account = available('account')[0]; if (account) facts(resources, [['Declared journey budget', `${account.payload.budget_atomic} ${account.payload.unit}`], ['Unit scale', account.payload.scale]]);
  const accounting = entity('artifact', 'creative:accounting'); if (accounting) resources.append(artifactButton(accounting, 'Inspect fixture-wide accounting')); content.append(resources);
}
function appendStages(parent, stages, owner) {
  const list = el('ol', undefined, 'workflow-list'); list.setAttribute('aria-label', `${owner} complete ordered stages`);
  stages.forEach((stage, index) => { const row = el('li'); row.dataset.stage = stage.id; const copy = el('div'); copy.append(el('strong', stage.id), el('small', `${human(stage.contributor)} · ${human(stage.evidence)} evidence`)); row.append(el('span', String(index + 1).padStart(2, '0'), 'step-number'), copy); list.append(row); }); parent.append(list);
}

function svg(tag, attributes = {}) { const node = document.createElementNS(NS, tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value)); return node; }
function renderDiagram() {
  const focusedRoom = document.activeElement?.dataset?.diagramRoom;
  const positions = { commissioner: [120, 115], splice: [300, 220], grain: [120, 330], clips: [480, 115], 'method-destination': [480, 330] };
  const drawing = svg('svg', { viewBox: '0 0 600 450', role: 'group', 'aria-label': 'Five synthetic places and current directed exchange records' });
  const defs = svg('defs'); const marker = svg('marker', { id: 'journey-arrow', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: 'userSpaceOnUse', orient: 'auto' }); marker.append(svg('path', { d: 'M0 0 L10 5 L0 10 z', fill: '#4cffa9' })); defs.append(marker); drawing.append(defs);
  const pairs = new Map();
  for (const edge of session.view.edges.filter(item => item.ref.kind === 'observed_exchange' && item.ref.source_id === 'creative-fixture-v1')) {
    if (edge.source.kind !== 'room' || edge.target.kind !== 'room' || edge.source.source_id !== 'creative-fixture-v1' || edge.target.source_id !== 'creative-fixture-v1') continue;
    const source = edge.source.id.replace('creative:room:', ''), target = edge.target.id.replace('creative:room:', '');
    if (!positions[source] || !positions[target] || source === target) continue;
    const pair = [source, target].sort(), key = pair.join('|');
    if (!pairs.has(key)) pairs.set(key, { pair, records: [] });
    pairs.get(key).records.push({ edge, source, target });
  }
  // End each path outside the actual 138×82 node bounds so its arrowhead
  // remains visible. A canonical pair normal gives reciprocal records their
  // own stable lanes rather than tracing the same segment in both directions.
  const outside = (center, toward) => {
    const dx = toward[0] - center[0], dy = toward[1] - center[1], distance = Math.hypot(dx, dy);
    const scale = Math.min(dx ? 69 / Math.abs(dx) : Infinity, dy ? 41 / Math.abs(dy) : Infinity) + 8 / distance;
    return [center[0] + dx * scale, center[1] + dy * scale];
  };
  for (const { pair, records } of pairs.values()) {
    const a = positions[pair[0]], b = positions[pair[1]], dx = b[0] - a[0], dy = b[1] - a[1], distance = Math.hypot(dx, dy);
    records.sort((left, right) => left.edge.ref.id < right.edge.ref.id ? -1 : left.edge.ref.id > right.edge.ref.id ? 1 : 0);
    records.forEach(({ edge, source, target }, index) => {
      const lane = (index - (records.length - 1) / 2) * 48;
      const control = [(a[0] + b[0]) / 2 - dy / distance * lane, (a[1] + b[1]) / 2 + dx / distance * lane];
      const start = outside(positions[source], control), end = outside(positions[target], control);
      const line = svg('path', { d: `M${start[0]},${start[1]} Q${control[0]},${control[1]} ${end[0]},${end[1]}`, class: 'diagram-edge', 'marker-end': 'url(#journey-arrow)', 'data-edge': edge.ref.id, 'data-source': edge.source.id, 'data-target': edge.target.id });
      const title = svg('title'); title.textContent = `${titleFor(edge.source.id)} to ${titleFor(edge.target.id)}: ${human(edge.semantics.state)}`; line.append(title); drawing.append(line);
    });
  }
  for (const [id, title, purpose] of ROOM_COPY) {
    const [x, y] = positions[id], ref = `creative:room:${id}`; const group = svg('g');
    const rect = svg('rect', { x: x - 69, y: y - 41, width: 138, height: 82, rx: 5, class: 'diagram-room', role: 'button', tabindex: 0, 'aria-label': `Select ${title}`, 'aria-pressed': ref === state.selectedRoom, 'data-diagram-room': ref });
    rect.addEventListener('click', () => chooseRoom(ref)); rect.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseRoom(ref); } });
    const name = svg('text', { x, y: y - 3, 'text-anchor': 'middle' }); name.textContent = title;
    const sub = svg('text', { x, y: y + 16, 'text-anchor': 'middle', class: 'diagram-subtitle' }); sub.textContent = purpose;
    group.append(rect, name, sub); drawing.append(group);
  }
  $('journey-diagram').replaceChildren(drawing);
  if (focusedRoom) drawing.querySelector(`[data-diagram-room="${CSS.escape(focusedRoom)}"]`)?.focus({ preventScroll: true });
}
function updateScene() {
  if (!session) return;
  const useDiagram = state.diagramRequested || !scene;
  state.renderer = useDiagram ? 'diagram' : '3d';
  $('journey-diagram').hidden = !useDiagram; $('journey-world').hidden = useDiagram; $('journey-labels').hidden = useDiagram;
  $('render-mode').textContent = useDiagram ? 'Abstract diagram' : '3D workrooms'; $('toggle-diagram').setAttribute('aria-pressed', String(useDiagram));
  $('toggle-diagram').textContent = useDiagram ? (scene ? 'Use 3D' : 'Try 3D') : 'Diagram';
  for (const id of ['view-top', 'zoom-in-journey', 'zoom-out-journey']) $(id).disabled = useDiagram;
  scene?.update({ rooms: available('room'), edges: session.view.edges, selectedRoom: state.selectedRoom, selectedZone: state.selectedZone, selectedPort: state.selectedPort });
  updateLabels();
}
function updateLabels() {
  if (!scene) return;
  const positions = scene.getScreenPositions(), layer = $('journey-labels');
  const inset = (value, size, extent) => Math.max(size / 2 + 8, Math.min(extent - size / 2 - 8, value));
  for (const [id, label] of labels) {
    const p = positions[id]; label.hidden = state.interior || !p?.visible;
    if (p && !label.hidden && layer.clientWidth && layer.clientHeight) {
      label.style.left = `${inset(p.x, label.offsetWidth, layer.clientWidth)}px`;
      label.style.top = `${inset(p.y, label.offsetHeight, layer.clientHeight)}px`;
    }
    label.setAttribute('aria-pressed', String(id === state.selectedRoom));
  }
}
async function initializeScene() {
  const attempt = ++sceneEpoch;
  try {
    const { createJourneyScene } = await import('./scene.js');
    if (attempt !== sceneEpoch || !session) return;
    const next = await createJourneyScene({ container: $('journey-world'), onSelectRoom: id => chooseRoom(id), onSelectZone: (id, zone) => { chooseRoom(id, { push: false }); chooseZone(zone); }, onSelectPort: (id, port) => { chooseRoom(id, { push: false }); state.selectedPort = port; chooseZone('exchange'); }, onCameraChange: updateLabels, onError: () => { if (attempt !== sceneEpoch) return; scene?.dispose(); scene = undefined; updateScene(); announce('The abstract diagram is available. All room and artifact controls remain usable.'); } });
    if (attempt !== sceneEpoch) { next.dispose(); return; }
    scene?.dispose();
    scene = next; labels.clear(); $('journey-labels').replaceChildren();
    for (const [id, title] of ROOM_COPY) { const ref = `creative:room:${id}`; const label = button(title, () => chooseRoom(ref), 'journey-label'); label.setAttribute('aria-label', `Select ${title}`); labels.set(ref, label); $('journey-labels').append(label); }
    updateScene(); if (state.interior) scene.enterRoom(state.selectedRoom, { instant: true });
  } catch { if (attempt === sceneEpoch) { scene?.dispose(); scene = undefined; updateScene(); } }
}

function clearPreview() {
  previewEpoch++; previewController?.abort(); previewController = undefined;
  for (const media of $('artifact-preview').querySelectorAll('video,audio')) { media.pause(); media.removeAttribute('src'); media.load(); }
  $('artifact-preview').replaceChildren(); $('artifact-related').replaceChildren();
  objectURLs.forEach(url => URL.revokeObjectURL(url)); objectURLs = [];
}
function restoreArtifactFocus() {
  const dialog = $('artifact-dialog');
  if (dialog.open) return;
  const focus = returnFocus?.isConnected && !dialog.contains(returnFocus) ? returnFocus : $('journey-detail');
  focus.focus({ preventScroll: true });
}
function closeArtifact(persist = true) {
  clearPreview(); const wasOpen = $('artifact-dialog').open; if (wasOpen) $('artifact-dialog').close();
  state.selectedArtifact = null; state.comparison = false; if (persist) persistRoute();
  // Native close queues its event. Restore the current external control now,
  // before that event, because route recovery replaces the original opener.
  if (wasOpen && !routeRestoring) restoreArtifactFocus();
}
function makeURL(bytes, type) { const url = URL.createObjectURL(new Blob([bytes], { type })); objectURLs.push(url); return url; }
function canCompare() {
  const job = currentJob(); return state.selectedRoom === 'creative:room:grain' && job?.payload.candidate_id && ['creative:source-frame', 'creative:edit-mask', job.payload.candidate_id].every(id => entity('artifact', id)?.availability === 'available');
}
function metadata(parent, artifact) {
  const p = artifact.payload; facts(parent, [['Artifact', artifact.ref.id, true], ['Revision', p.revision], ['Digest', p.sha256, true], ['Media', p.media_type], ['Size', `${p.bytes} bytes`], ['Evidence', 'Synthetic fixture'], ['Attribution', p.attribution], ['Rights', p.license]]);
}
async function openArtifact(id, push = true) {
  const artifact = entity('artifact', id); if (!artifact || artifact.availability !== 'available') { announce('This artifact is unavailable at the current checkpoint.'); return; }
  const wasOpen = $('artifact-dialog').open; if (!wasOpen) returnFocus = document.activeElement;
  clearPreview(); state.selectedArtifact = id; state.comparison = false; const epoch = previewEpoch; previewController = new AbortController(); const signal = previewController.signal;
  $('artifact-title').textContent = artifactName(artifact); $('artifact-metadata').replaceChildren(); metadata($('artifact-metadata'), artifact);
  $('artifact-preview').append(el('p', 'Verifying the permitted artifact…')); if (!wasOpen) $('artifact-dialog').showModal(); persistRoute(push);
  try {
    const preview = await loadArtifactPreview(session, id, { signal }); if (epoch !== previewEpoch || signal.aborted) return;
    $('artifact-preview').replaceChildren();
    if (preview.kind === 'image') {
      const figure = el('figure'), img = el('img'); img.alt = artifactDescription(artifact); img.src = makeURL(preview.bytes, preview.mediaType); img.width = preview.metadata.width; img.height = preview.metadata.height;
      img.addEventListener('error', () => { if (epoch === previewEpoch) { figure.replaceChildren(el('p', 'Image decoding failed. The verified artifact metadata remains available.')); } }, { once: true });
      figure.append(img, el('figcaption', artifactDescription(artifact))); $('artifact-preview').append(figure);
    } else if (preview.kind === 'video') {
      const figure = el('figure'), video = el('video'); video.controls = true; video.playsInline = true; video.preload = 'metadata'; video.setAttribute('aria-label', artifactDescription(artifact)); video.src = makeURL(preview.bytes, preview.mediaType);
      figure.append(video, el('figcaption', `${artifactDescription(artifact)} Silent synthetic video · ${preview.metadata.durationMs ?? artifact.payload.duration_ms} ms.`)); $('artifact-preview').append(figure);
      video.addEventListener('error', () => { if (epoch === previewEpoch) figure.append(el('p', 'Video playback is unavailable in this browser. Exact metadata and captions remain available.')); }, { once: true });
      if (id === 'creative:teaser' && entity('artifact', 'creative:teaser-captions')?.availability === 'available') {
        try {
          const captions = await loadArtifactPreview(session, 'creative:teaser-captions', { signal }); if (epoch !== previewEpoch || signal.aborted) return;
          const track = el('track'); track.kind = 'captions'; track.label = 'English descriptions'; track.srclang = 'en'; track.default = true; track.src = makeURL(captions.bytes, captions.mediaType); video.append(track);
          const transcript = el('details'); transcript.append(el('summary', 'Caption transcript'), el('pre', captions.text)); $('artifact-preview').append(transcript);
        } catch { if (epoch === previewEpoch) $('artifact-preview').append(el('p', 'Caption preview is unavailable. The caption artifact can still be inspected separately.')); }
      }
    } else { const text = preview.mediaType === 'application/json' ? JSON.stringify(JSON.parse(preview.text), null, 2) : preview.text; const pre = el('pre', text); pre.tabIndex = 0; pre.setAttribute('aria-label', 'Escaped read-only artifact content'); $('artifact-preview').append(pre); }
    if (epoch !== previewEpoch) return;
    renderArtifactLinks(artifact);
  } catch { if (epoch === previewEpoch && !signal.aborted) $('artifact-preview').replaceChildren(el('p', 'Preview unavailable: its type, bytes or current permission could not be verified. Permitted metadata remains above.')); }
}
function renderArtifactLinks(artifact) {
  const parent = $('artifact-related'); parent.replaceChildren();
  const inputs = (artifact.payload.causal_inputs ?? []).map(input => { const source = entity('artifact', input.artifact_id); return source?.availability === 'available' && source.payload.revision === input.revision && source.payload.sha256 === input.sha256 ? source : null; }).filter(Boolean);
  const derived = available('artifact').filter(item => item.payload.causal_inputs?.some(input => input.artifact_id === artifact.ref.id && input.revision === artifact.payload.revision && input.sha256 === artifact.payload.sha256));
  if (inputs.length) { parent.append(el('h3', 'Exact source artifacts')); listArtifacts(parent, inputs); }
  if (derived.length) { parent.append(el('h3', 'Retained derived artifacts')); listArtifacts(parent, derived); }
  const reviews = available('review').filter(review => review.payload.candidate?.artifact_id === artifact.ref.id && review.payload.candidate.revision === artifact.payload.revision && review.payload.candidate.sha256 === artifact.payload.sha256);
  if (reviews.length) { parent.append(el('h3', 'Decisions for this exact revision')); for (const review of reviews) parent.append(el('p', `${human(review.payload.decision)} — ${review.payload.reason}`)); }
  else parent.append(el('p', 'No human decision for this exact artifact revision is retained at this checkpoint.'));
}
async function openComparison(push = true) {
  if (!canCompare()) return;
  const job = currentJob(); const ids = ['creative:source-frame', 'creative:edit-mask', job.payload.candidate_id];
  const wasOpen = $('artifact-dialog').open; if (!wasOpen) returnFocus = document.activeElement;
  clearPreview(); state.selectedArtifact = job.payload.candidate_id; state.comparison = true;
  const epoch = previewEpoch; previewController = new AbortController(); const signal = previewController.signal;
  $('artifact-title').textContent = 'Source, mask & current candidate'; $('artifact-metadata').replaceChildren();
  facts($('artifact-metadata'), [['Task', job.ref.id, true], ['Candidate review', human(job.payload.human_review)], ['Candidate revision', job.payload.candidate_revision], ['Candidate digest', job.payload.candidate_digest, true]]);
  const grid = el('div', undefined, 'comparison-grid'); $('artifact-preview').append(grid);
  const cards = ids.map((id, index) => { const record = entity('artifact', id), card = el('figure'); card.append(el('h3', ['Source image', 'Approved edit mask', 'Current candidate'][index]), el('p', 'Verifying image…')); grid.append(card); return { id, card, record }; });
  if (!wasOpen) $('artifact-dialog').showModal(); persistRoute(push);
  await Promise.allSettled(cards.map(async ({ id, card, record }) => {
    try {
      const preview = await loadArtifactPreview(session, id, { signal }); if (epoch !== previewEpoch || signal.aborted) return;
      const img = el('img'); img.alt = artifactDescription(record); img.src = makeURL(preview.bytes, preview.mediaType); img.width = preview.metadata.width; img.height = preview.metadata.height;
      card.querySelector('p')?.remove(); card.append(img, el('figcaption', artifactDescription(record)), el('p', `${id} · revision ${record.payload.revision}\n${record.payload.sha256}`, 'identity'));
      img.addEventListener('error', () => { if (epoch === previewEpoch) { img.remove(); card.append(el('p', 'Image decoding unavailable; exact metadata is retained.')); } }, { once: true });
    } catch { if (epoch === previewEpoch && !signal.aborted) card.querySelector('p').textContent = 'Preview could not be verified. No unverified image is displayed.'; }
  }));
  if (epoch === previewEpoch) renderArtifactLinks(entity('artifact', job.payload.candidate_id));
}

async function openAtlas(id) {
  if (id) atlasId = id;
  if (!$('atlas-dialog').open) $('atlas-dialog').showModal();
  try { atlas ??= await loadAtlas(); renderAtlas(); }
  catch { $('atlas-detail').replaceChildren(el('p', 'The pinned atlas could not be verified. No replacement definitions are displayed.')); }
}
function renderAtlas() {
  if (!atlas) return; const query = $('atlas-search').value.trim().toLowerCase(), length = $('atlas-length').value;
  const matches = atlas.rooms.filter(room => (length === 'all' || room.stages.length === Number(length)) && `${room.id} ${room.input} ${room.deliverable}`.toLowerCase().includes(query));
  const nav = $('atlas-list'); nav.replaceChildren();
  if (!matches.some(room => room.id === atlasId)) atlasId = matches[0]?.id ?? null;
  for (const room of matches) { const node = button('', () => { atlasId = room.id; renderAtlas(); $('atlas-detail').focus({ preventScroll: true }); }, ''); node.dataset.blueprint = room.id; node.setAttribute('aria-pressed', String(room.id === atlasId)); node.append(el('span', room.id), el('small', `${room.stages.length} stages · ${room.exchanges.length} requests`)); nav.append(node); }
  const detail = $('atlas-detail'); detail.replaceChildren(); const room = selectBlueprint(atlas, atlasId);
  if (!room) { detail.append(el('p', 'No blueprint matches this filter.')); return; }
  detail.append(el('h3', room.id), el('p', 'Blueprint definition · installed room and campus unassigned'));
  for (const [label, value] of [['Input', room.input], ['Deliverable', room.deliverable], ['Acceptance', room.acceptance]]) detail.append(el('h4', label), el('p', value));
  detail.append(el('h4', `All ${room.stages.length} ordered stages`)); appendStages(detail, room.stages, room.id);
  detail.append(el('h4', 'Directed request definitions'));
  for (const exchange of room.exchanges) {
    const node = button('', () => { if (selectBlueprint(atlas, exchange.target)) { $('atlas-search').value = ''; $('atlas-length').value = 'all'; atlasId = exchange.target; renderAtlas(); } else announce(`${exchange.target} is a native reference. Current installation and service availability are unverified.`); });
    node.append(el('strong', `${room.id} → ${exchange.target}`), el('small', exchange.request)); detail.append(node);
  }
  detail.append(el('p', room.definition_hash, 'identity'));
}
function openEvents() {
  if (!session) return; const list = $('event-list'); list.replaceChildren();
  const rows = [{ sequence: 0, meaning: 'Initial inputs; no task has started.', occurred_at: session.scenario.snapshot.as_of, recorded_at: session.scenario.snapshot.as_of }, ...session.scenario.trace];
  for (const record of rows) {
    const item = el('li'), node = button('', () => { $('events-dialog').close(); setCursor(record.sequence, true); }); node.dataset.cursor = String(record.sequence); node.setAttribute('aria-pressed', String(record.sequence === state.cursor));
    const text = el('span'); text.append(el('strong', record.meaning), el('small', `Occurred ${record.occurred_at}\nRecorded ${record.recorded_at}`)); node.append(el('span', String(record.sequence).padStart(2, '0'), 'event-index'), text); item.append(node); list.append(item);
  }
  $('events-dialog').showModal();
}
function exportState() {
  if (!session) return;
  const value = { format: 'spawn-observatory.fixture-view/v1', mode: 'fixture', scenario: state.scenario, cursor: state.cursor, selection: { room: state.selectedRoom, zone: state.selectedZone, port: state.selectedPort, task: state.selectedJob, artifact: state.selectedArtifact }, representation: 'proposed-fixture-architecture', world: session.view };
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })); const anchor = el('a'); anchor.href = url; anchor.download = `spawn-fixture-${state.scenario}-${state.cursor}.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wire() {
  $('journey-scenario').addEventListener('change', () => { closeArtifact(false); state.scenario = $('journey-scenario').value; state.cursor = 0; session = createFixtureSession(bundle, state.scenario, 0); reconcileSelection(); renderAll(); persistRoute(true); announce(`${SCENARIOS[state.scenario]}. Initial inputs.`); });
  $('journey-cursor').addEventListener('input', () => setCursor(Number($('journey-cursor').value)));
  $('journey-cursor').addEventListener('change', () => setCursor(Number($('journey-cursor').value)));
  $('journey-previous').addEventListener('click', () => setCursor(state.cursor - 1, true)); $('journey-next').addEventListener('click', () => setCursor(state.cursor + 1, true));
  $('enter-room').addEventListener('click', () => { state.interior = !state.interior; const instant = motion.matches || document.documentElement.dataset.input === 'keyboard'; if (state.interior) scene?.enterRoom(state.selectedRoom, { instant }); else scene?.leaveRoom({ instant }); renderAll(); persistRoute(true); });
  $('world-overview').addEventListener('click', () => { state.interior = false; scene?.leaveRoom({ instant: motion.matches || document.documentElement.dataset.input === 'keyboard' }); renderAll(); persistRoute(true); });
  $('view-top').addEventListener('click', () => scene?.setView('top', { instant: motion.matches || document.documentElement.dataset.input === 'keyboard' }));
  $('zoom-in-journey').addEventListener('click', () => scene?.zoom(.8)); $('zoom-out-journey').addEventListener('click', () => scene?.zoom(1.25));
  $('toggle-diagram').addEventListener('click', async () => { if (!session) return; if (!scene) { state.diagramRequested = false; await initializeScene(); } else state.diagramRequested = !state.diagramRequested; updateScene(); scene?.resize(); persistRoute(true); });
  $('open-atlas').addEventListener('click', () => openAtlas()); $('atlas-search').addEventListener('input', renderAtlas); $('atlas-length').addEventListener('change', renderAtlas);
  $('open-events').addEventListener('click', openEvents); $('open-coverage').addEventListener('click', () => $('coverage-dialog').showModal()); $('export-journey').addEventListener('click', exportState);
  for (const name of ['atlas', 'events', 'coverage']) $(`close-${name}`).addEventListener('click', () => $(`${name}-dialog`).close());
  $('close-artifact').addEventListener('click', () => closeArtifact());
  $('artifact-dialog').addEventListener('cancel', event => { event.preventDefault(); closeArtifact(); });
  $('artifact-dialog').addEventListener('close', () => {
    if ($('artifact-dialog').open) return;
    clearPreview(); state.selectedArtifact = null; state.comparison = false;
    if (!routeRestoring) { persistRoute(); restoreArtifactFocus(); }
  });
  $('retry-journey').addEventListener('click', boot);
  document.addEventListener('keydown', () => { document.documentElement.dataset.input = 'keyboard'; }, true);
  document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, true);
  document.addEventListener('keydown', event => {
    if (!session || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
    if (event.key === 'Escape' && state.interior) { state.interior = false; scene?.leaveRoom({ instant: true }); renderAll(); persistRoute(true); $('enter-room').focus(); }
  });
  window.addEventListener('popstate', () => { if (bundle) restoreRoute(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) $('artifact-preview').querySelectorAll('video').forEach(video => video.pause()); });
  window.addEventListener('pagehide', () => { sceneEpoch++; clearPreview(); scene?.dispose(); scene = undefined; });
  window.addEventListener('pageshow', event => {
    if (!event.persisted || !session) return;
    // pagehide releases media URLs and graphics, but the URL retains the exact
    // selected artifact/revision. Revalidate that route before reopening media.
    // Closing it first with persistence would erase the requested comparison.
    restoreRoute();
    if (state.diagramRequested) updateScene(); else initializeScene();
  });
  motion.addEventListener('change', () => { if (state.interior) scene?.enterRoom(state.selectedRoom, { instant: true }); });
}
async function boot() {
  const epoch = ++bootEpoch; sceneEpoch++; scene?.dispose(); scene = undefined; $('journey-load').hidden = false; $('journey-error').hidden = true;
  try {
    const loaded = await loadFixture(); if (epoch !== bootEpoch) return; bundle = loaded;
    buildNavigation(); restoreRoute(); $('journey-load').hidden = true;
    window.spawnJourney = Object.freeze({
      getState: () => ({ mode: 'fixture', ...state, eventCount: session.eventCount, visibleArtifactIds: available('artifact').map(record => record.ref.id), selectedTaskStatus: currentJob()?.payload.status ?? null, reducedMotion: motion.matches }),
      getProjection: () => structuredClone(session.view), getStats: () => scene?.getStats() ?? null,
    });
    if (!state.diagramRequested) await initializeScene();
  } catch { if (epoch === bootEpoch) { $('journey-load').hidden = true; $('journey-error').hidden = false; $('journey-inspector').setAttribute('aria-busy', 'false'); } }
}
wire(); boot();
