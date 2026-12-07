// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { loadAtlas } from '../journey/atlas.js';
import { loadAtlasCatalog } from './catalog.js';
import { createAtlasProjection, filterAtlasNodes, selectAtlasNode, selectAtlasRequests } from './projection.js';
import { createAtlasDiagram } from './diagram.js';
import { loadBlueprintUse, proposedGeometry } from '../catalog/blueprint-use.js';

const $ = id => document.getElementById(id);
const element = (tag, text, className) => {
  const result = document.createElement(tag);
  if (text !== undefined && text !== null) result.textContent = String(text);
  if (className) result.className = className;
  return result;
};
const defaults = () => ({ query: '', kind: 'all', stageCount: 'all', districtId: 'all', groupId: 'all', contributor: 'all', evidence: 'all' });
const issueURL = number => `https://github.com/Spawn-Backrooms/spawn/issues/${number}`;
const ATLAS_SOURCE_URL = 'https://github.com/Spawn-Backrooms/spawn/blob/172331532817e1c0954b97fe589f0c026f03e518/backrooms/catalogue/bull-atlas.v1.json';
let projection = null, scene = null, diagram = null, loadController = null, generation = 0, rendererGeneration = 0, labelFrame = 0;
let initialized = false, disposed = false, graphicsMessage = '', renderedInspector = null;
let candidateUsage = null;
let state = { status: 'loading', selectedId: null, scale: 'world', groupId: null, renderer: 'diagram', view: 'isometric', filters: defaults(), visibleIds: [] };
let requestedRenderer = new URL(location.href).searchParams.get('renderer') === 'diagram' ? 'diagram' : '3d';
const resultButtons = new Map(), groupButtons = new Map(), labelButtons = new Map();

function announce(text) { $('atlas-announcement').textContent = text; }
function selectedNode() { return projection ? selectAtlasNode(projection, state.selectedId) : null; }
function sourceLink(text, url) {
  const a = element('a', text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
}
function section(id, title) { const node = element('section'); node.id = id; node.append(element('h3', title)); return node; }
function field(parent, title, value) { parent.append(element('h4', title), element('p', value)); }
function metadata(parent, rows) {
  const dl = element('dl', null, 'atlas-definition-meta');
  for (const [name, value, isCode] of rows) { const dd = element('dd'); dd.append(element(isCode ? 'code' : 'span', value)); dl.append(element('dt', name), dd); }
  parent.append(dl);
}

function readRoute() {
  const params = new URL(location.href).searchParams;
  if (params.has('layout') && params.get('layout') !== projection.layout.version) throw new Error('This saved view uses a different layout revision. Remove the layout parameter to open the current atlas.');
  const id = params.has('node') ? params.get('node') : 'blueprint:SPLICE-01';
  const node = selectAtlasNode(projection, id);
  const scale = ['world', 'district', 'definition'].includes(params.get('scale')) ? params.get('scale') : 'world';
  const filters = defaults(); filters.query = (params.get('q') || '').slice(0, 160);
  if (['blueprint', 'native-reference'].includes(params.get('kind'))) filters.kind = params.get('kind');
  if (['3', '4', '5'].includes(params.get('length'))) filters.stageCount = params.get('length');
  if (params.has('district') && projection.groups.some(group => group.districtId === params.get('district'))) filters.districtId = params.get('district');
  if (params.get('group') === 'native-references') filters.groupId = 'native-references';
  if (['agent', 'human'].includes(params.get('contributor'))) filters.contributor = params.get('contributor');
  if (['text', 'record', 'image', 'video'].includes(params.get('evidence'))) filters.evidence = params.get('evidence');
  const focusGroup = projection.groups.find(group => group.id === params.get('focus'))?.id ?? node?.groupId ?? null;
  state = { ...state, selectedId: node?.id ?? null, scale: node || scale !== 'definition' ? scale : 'world', groupId: focusGroup, filters, view: params.get('view') === 'top' ? 'top' : 'isometric' };
  requestedRenderer = params.get('renderer') === 'diagram' ? 'diagram' : '3d';
  if (id && !node) announce('The requested identity is absent from this pinned atlas. The complete source roster remains available.');
}
function writeRoute({ replace = false } = {}) {
  if (state.status !== 'ready') return;
  const url = new URL(location.href); url.search = ''; url.hash = '';
  url.searchParams.set('layout', projection.layout.version);
  if (state.selectedId) url.searchParams.set('node', state.selectedId);
  else url.searchParams.set('node', '');
  if (state.scale !== 'world') url.searchParams.set('scale', state.scale);
  if (state.groupId && state.scale === 'district') url.searchParams.set('focus', state.groupId);
  if (requestedRenderer === 'diagram') url.searchParams.set('renderer', 'diagram');
  if (state.view === 'top') url.searchParams.set('view', 'top');
  const params = { query: 'q', kind: 'kind', stageCount: 'length', districtId: 'district', groupId: 'group', contributor: 'contributor', evidence: 'evidence' };
  for (const [key, name] of Object.entries(params)) if (state.filters[key] && state.filters[key] !== 'all') url.searchParams.set(name, state.filters[key]);
  if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null, '', url);
}
function synchronizeInputs() {
  $('atlas-query').value = state.filters.query;
  $('atlas-kind').value = state.filters.kind;
  $('atlas-stage-count').value = state.filters.stageCount;
  $('atlas-contributor').value = state.filters.contributor;
  $('atlas-evidence').value = state.filters.evidence;
}
function select(id, { focus = true, history = true, inspectorFocus = false } = {}) {
  if (state.status !== 'ready' || !projection) return;
  const node = selectAtlasNode(projection, id); if (!node) return;
  state.selectedId = node.id; state.groupId = node.groupId;
  if (focus) state.scale = 'definition';
  render({ focus }); if (history) writeRoute();
  announce(`${node.label}. ${node.kind === 'blueprint' ? `${node.stages.length} ordered stages.` : 'Native target reference; availability unverified.'}`);
  if (inspectorFocus) $('atlas-selected-title').focus({ preventScroll: false });
}
function focusGroup(id) {
  if (state.status !== 'ready' || !projection) return;
  const group = projection.groups.find(item => item.id === id); if (!group) return;
  state.scale = 'district'; state.groupId = group.id;
  state.filters.districtId = group.districtId || 'all';
  state.filters.groupId = group.kind === 'native-references' ? group.id : 'all';
  render({ focus: true }); writeRoute();
  announce(`${group.label}. ${group.count} ${group.kind === 'native-references' ? 'native references' : 'blueprint definitions'} in the complete source group.`);
}
function resetFilters({ focus = false } = {}) {
  state.filters = defaults(); synchronizeInputs(); render({ focus }); writeRoute();
}
function updateFilters() {
  state.filters = { ...state.filters, query: $('atlas-query').value.slice(0, 160), kind: $('atlas-kind').value, stageCount: $('atlas-stage-count').value, contributor: $('atlas-contributor').value, evidence: $('atlas-evidence').value };
  render(); writeRoute({ replace: true });
}

function buildNavigation() {
  resultButtons.clear(); groupButtons.clear(); labelButtons.clear();
  $('atlas-results').replaceChildren(); $('atlas-districts').replaceChildren(); $('atlas-labels').replaceChildren();
  for (const group of projection.groups) {
    const button = element('button'); button.type = 'button'; button.dataset.group = group.id;
    button.title = `${group.label}: ${group.count} ${group.kind === 'native-references' ? 'native references' : 'blueprints'}`;
    button.append(element('span', group.label), element('span', group.count));
    button.addEventListener('click', () => focusGroup(group.id));
    $('atlas-districts').append(button); groupButtons.set(group.id, button);
  }
  for (const node of [...projection.nodes].sort((a, b) => a.label.localeCompare(b.label, 'en'))) {
    const button = element('button', null, 'atlas-result'); button.type = 'button'; button.dataset.node = node.id; button.dataset.kind = node.kind;
    const icon = element('span', null, 'atlas-result-icon'); icon.setAttribute('aria-hidden', 'true');
    const text = element('span'); text.append(element('strong', node.label), element('small', node.kind === 'blueprint' ? `${node.capability || node.topic.label || 'Blueprint'} · ${node.stages.length} stages` : 'Native target · availability unverified'));
    button.append(icon, text); button.addEventListener('click', () => select(node.id));
    $('atlas-results').append(button); resultButtons.set(node.id, button);
  }
}
function renderInspector() {
  const node = selectedNode();
  if (renderedInspector === node?.id && $('atlas-detail').childElementCount) return;
  renderedInspector = node?.id ?? null;
  $('atlas-detail').replaceChildren();
  $('atlas-selected-kind').textContent = node?.kind === 'native-reference' ? 'Native target reference' : 'Blueprint definition';
  $('atlas-selected-title').textContent = node?.label || 'The complete atlas.';
  $('atlas-selected-topic').textContent = node ? node.kind === 'blueprint' ? [node.capability, node.topic.label].filter(Boolean).join(' · ') : 'An exact reference from the published atlas.' : 'Choose a definition to inspect its work.';
  $('atlas-focus').disabled = !node;
  $('atlas-detail-tabs').hidden = !node;
  if (!node) { const info = section('atlas-purpose', 'A source for every definition'); info.append(element('p', 'Select any blueprint to inspect its input, deliverable, acceptance criteria, complete workflow and directed requests. Native targets retain their exact reference identities.')); $('atlas-detail').append(info); return; }
  const purpose = section('atlas-purpose', node.kind === 'blueprint' ? 'The work this place proposes' : 'Native reference');
  if (node.kind === 'blueprint') {
    field(purpose, 'Bring', node.input); field(purpose, 'Produce', node.deliverable); field(purpose, 'Acceptance', node.acceptance);
    if (node.tags.length) { const tags = element('div', null, 'atlas-tags'); node.tags.forEach(tag => tags.append(element('span', tag))); purpose.append(tags); }
  } else {
    purpose.append(element('p', 'This label and room ID are declared targets in the pinned atlas. The reference does not establish current availability, a qualified offer or permission to enter.'));
    metadata(purpose, [['Exact room ID', node.nativeRoomId, true], ['Availability', 'Unverified'], ['Campus', 'Unknown']]);
  }
  $('atlas-detail').append(purpose);
  const workflow = section('atlas-workflow', node.kind === 'blueprint' ? `${node.stages.length} ordered workflow stages` : 'Workflow unavailable');
  if (node.kind === 'blueprint') {
    workflow.append(element('p', 'Definition stages retain their source order. Execution and human decisions require their own evidence.'));
    const list = element('ol', null, 'atlas-workflow-list');
    for (const [index, stage] of node.stages.entries()) {
      const declared = node.workflow.find(item => item.id === stage.id), role = node.proposedRoles.find(item => item.id === declared?.roleId);
      const li = element('li'); li.dataset.stage = stage.id;
      const text = element('div'); text.append(element('strong', `${stage.id} · ${role?.name || stage.contributor}`));
      if (declared?.action) text.append(element('p', declared.action));
      const description = element('p', `${stage.contributor === 'human' ? 'Human' : 'Agent'} contributor · ${stage.evidence} evidence`); description.dataset.contributor = stage.contributor; description.dataset.evidence = stage.evidence; text.append(description);
      li.append(element('span', String(index + 1).padStart(2, '0'), 'atlas-step-number'), text); list.append(li);
    }
    workflow.append(list);
    if (node.method) field(workflow, 'Proposed method', node.method);
    if (node.requirements) field(workflow, 'Requirements', node.requirements);
    if (node.proposedRoles.length) {
      workflow.append(element('h4', 'Proposed roles'));
      const roles = element('ul', null, 'atlas-role-list');
      for (const role of node.proposedRoles) { const li = element('li'); li.append(element('strong', `${role.name} · ${role.kind}`), element('span', ` — ${role.instruction}`)); roles.append(li); }
      workflow.append(roles, element('p', 'These are roles in the blueprint. Installed participants and specialist provenance remain unverified.'));
    }
  } else workflow.append(element('p', 'This source exports no workflow definition for the native target. Its incoming request declarations remain inspectable below.'));
  $('atlas-detail').append(workflow);
  const requests = section('atlas-requests', 'Directed request declarations');
  const related = selectAtlasRequests(projection, node.id);
  requests.append(element('p', `${node.outgoingCount} outgoing · ${node.incomingCount} incoming. Each declaration preserves its direction and exact request text.`));
  for (const request of related) {
    const source = selectAtlasNode(projection, request.sourceId), target = selectAtlasNode(projection, request.targetId);
    const outgoing = request.sourceId === node.id, other = outgoing ? target : source;
    const card = element('div', null, 'atlas-request'); card.dataset.request = request.id;
    const button = element('button', `${outgoing ? 'To' : 'From'} ${other.label} ${outgoing ? '→' : '←'}`); button.type = 'button'; button.dataset.target = other.id; button.addEventListener('click', () => select(other.id, { inspectorFocus: true }));
    card.append(button, element('small', `${source.label} → ${target.label} · ${target.kind === 'native-reference' ? 'native target' : 'blueprint target'}`), element('p', request.request)); requests.append(card);
  }
  if (!related.length) requests.append(element('p', 'No request declarations reference this identity in the pinned atlas.'));
  $('atlas-detail').append(requests);
  const candidate = proposedGeometry(candidateUsage, node);
  if (candidate) {
    const geometry = section('atlas-candidate-geometry', 'Proposed architectural model');
    geometry.append(element('p', candidate.workSurface || 'An authored art proposal is linked to this exact native source reference.'));
    if (candidate.rationale) geometry.append(element('p', candidate.rationale));
    if (candidate.requiredFeatures?.length) { const features = element('ul'); candidate.requiredFeatures.forEach(feature => features.append(element('li', feature))); geometry.append(features); }
    geometry.append(element('p', 'The model is an authored candidate. Blueprint-specific adaptation, visual acceptance and installation remain tracked work.'));
    const links = element('div', null, 'atlas-source-links'), model = element('a', 'Inspect model candidate →');
    model.href = `./catalog.html?asset=${encodeURIComponent(candidate.sourceAssetId)}&lod=0&view=iso`; model.dataset.candidateAsset = candidate.sourceAssetId; links.append(model);
    if (candidate.stageTrackSourceAssetId) { const track = element('a', `Inspect ${candidate.stageCount}-stage unit →`);
      track.href = `./catalog.html?asset=${encodeURIComponent(candidate.stageTrackSourceAssetId)}&lod=0&view=iso`; links.append(track); }
    geometry.append(links); $('atlas-detail').append(geometry);
  }
  const source = section('atlas-source', 'Source & unresolved bindings');
  metadata(source, [['Identity', node.id, true], ['District', node.district.label || 'Unassigned in this source'], ['Topic', node.topic.label || 'Unassigned in this source'], ['Campus', 'Unknown · #826'], ['Model candidate', candidate ? `catalog-v1/${candidate.sourceAssetId}` : 'Mapping unavailable · #843'], ['Production asset', 'Acceptance pending · #843'], ['Installed service', 'Unverified · #405'], ['Definition hash', node.definitionHash || 'No blueprint definition exported', true], ['Atlas digest', projection.source.sha256, true], ['Layout', `${projection.layout.version} · proposed`, true]]);
  source.append(element('p', 'The layout helps navigate the definitions. Its position, elevation and geometry confer no ownership, importance, latency or permission.'));
  const links = element('div', null, 'atlas-source-links'); links.append(sourceLink('Published atlas ↗', ATLAS_SOURCE_URL), sourceLink('Coverage register ↗', issueURL(868)), sourceLink('Asset mapping ↗', issueURL(843)));
  if (node.catalogueSource) links.append(sourceLink('Public catalog ↗', node.catalogueSource.url));
  source.append(links); $('atlas-detail').append(source);
  $('atlas-detail').scrollTop = 0;
}

function visibleContext(filtered) {
  const ids = new Set(filtered.map(node => node.id));
  const selected = selectedNode(); if (selected) ids.add(selected.id);
  const requests = selected ? selectAtlasRequests(projection, selected.id) : [];
  for (const request of requests) { ids.add(request.sourceId); ids.add(request.targetId); }
  return { visibleIds: [...ids], requestIds: requests.map(request => request.id) };
}
function render({ focus = false } = {}) {
  if (!projection || state.status !== 'ready') return;
  const filtered = filterAtlasNodes(projection, state.filters), ids = new Set(filtered.map(node => node.id));
  state.visibleIds = [...ids];
  const selected = selectedNode(), context = visibleContext(filtered);
  const activeListId = [...resultButtons].find(([, button]) => document.activeElement === button)?.[0];
  const rovingId = ids.has(activeListId) ? activeListId : ids.has(state.selectedId) ? state.selectedId : filtered[0]?.id;
  for (const [id, button] of resultButtons) { button.hidden = !ids.has(id); button.setAttribute('aria-pressed', String(id === state.selectedId)); button.tabIndex = id === rovingId ? 0 : -1; }
  for (const [id, button] of groupButtons) button.setAttribute('aria-pressed', String(state.filters.groupId === id || (id.startsWith('district:') && state.filters.districtId === id.slice(9))));
  const blueprintCount = filtered.filter(node => node.kind === 'blueprint').length, nativeCount = filtered.length - blueprintCount;
  $('atlas-result-count').textContent = `${blueprintCount} / 100 blueprints · ${nativeCount} / 8 references`;
  $('atlas-empty').hidden = filtered.length !== 0;
  $('atlas-clear-query').hidden = !state.filters.query;
  $('atlas-reset-filters').hidden = Object.entries(state.filters).every(([key, value]) => value === defaults()[key]);
  $('atlas-selection-notice').hidden = !selected || ids.has(selected.id);
  $('atlas-selection-notice-text').textContent = selected && !ids.has(selected.id) ? `${selected.label} is selected outside the current results.` : '';
  $('atlas-scale-label').textContent = state.scale === 'world' ? 'World overview' : state.scale === 'district' ? 'Catalog district' : 'Definition focus';
  const group = projection.groups.find(item => item.id === state.groupId);
  $('atlas-stage-context').textContent = graphicsMessage || (state.scale === 'world' ? '100 blueprints · 10 catalog districts · 8 native references' : state.scale === 'district' ? `${group?.label || 'Unassigned'} · ${group?.count || 0} source records` : `${selected?.label || 'Definition'} · ${selected?.kind === 'native-reference' ? 'native reference' : selected?.capability || 'blueprint'}`);
  $('atlas-request-count').textContent = `${context.requestIds.length} selected declarations shown · 101 retained in the atlas`;
  $('atlas-neighborhood').disabled = !group;
  $('atlas-neighborhood').textContent = group?.kind === 'native-references' ? 'References' : 'District';
  $('atlas-top').setAttribute('aria-pressed', String(state.view === 'top')); $('atlas-top').disabled = state.renderer !== '3d';
  $('atlas-toggle-diagram').setAttribute('aria-pressed', String(state.renderer === 'diagram'));
  $('atlas-toggle-diagram').textContent = state.renderer === 'diagram' ? 'Try 3D' : 'Diagram';
  $('atlas-render-mode').textContent = state.renderer === '3d' ? '3D envelopes' : 'Diagram';
  renderInspector();
  const selection = { ...context, selectedId: state.selectedId, scale: state.scale, groupId: state.groupId };
  diagram?.update(selection); scene?.update(contextWithSelection(selection));
  if (focus && scene) {
    if (state.scale === 'definition' && selected) scene.focusNode(selected.id);
    else if (state.scale === 'district' && group) scene.focusGroup(group.id);
    else scene.overview();
    scene.setView(state.view);
  }
  scheduleLabels();
}
function contextWithSelection(value) { return { selectedId: value.selectedId, visibleIds: value.visibleIds, requestIds: value.requestIds }; }

function scheduleLabels() { if (!labelFrame && !disposed) labelFrame = requestAnimationFrame(() => { labelFrame = 0; renderLabels(); }); }
function renderLabels() {
  if (!projection || state.status !== 'ready') return;
  const renderer = state.renderer === '3d' ? scene : diagram; if (!renderer) return;
  const positions = new Map(renderer.getScreenPositions().map(point => [point.id, point]));
  const groupPositions = new Map((renderer.getGroupScreenPositions?.() || []).map(point => [point.id, point]));
  const width = $('atlas-labels').clientWidth, height = $('atlas-labels').clientHeight;
  if (width < 30 || height < 150) return;
  const candidates = [], selected = selectedNode(), visible = new Set(state.visibleIds);
  if (selected) candidates.push({ id: selected.id, label: selected.label, position: positions.get(selected.id), selected: true, kind: 'node' });
  if (state.scale === 'world') for (const group of projection.groups) candidates.push({ id: group.id, label: group.label, count: group.count, position: groupPositions.get(group.id), kind: 'group' });
  else for (const node of projection.nodes) if (node.id !== state.selectedId && visible.has(node.id) && (state.scale === 'district' ? node.groupId === state.groupId : selectAtlasRequests(projection, state.selectedId).some(request => request.sourceId === node.id || request.targetId === node.id))) candidates.push({ id: node.id, label: node.label, position: positions.get(node.id), kind: 'node' });
  for (const button of labelButtons.values()) button.hidden = true;
  const placed = [], inset = 10, top = $('atlas-selection-notice').hidden ? 86 : 145;
  // The selected label gets first choice; other labels are suppressed rather than overlapping.
  const maxBottom = height - Math.max(100, document.querySelector('.atlas-stage-footer').offsetHeight + 6);
  for (const candidate of candidates) {
    const point = candidate.position; if (!point || (!point.visible && !candidate.selected)) continue;
    let button = labelButtons.get(candidate.id);
    if (!button) {
      button = element('button', null, 'atlas-spatial-label'); button.type = 'button';
      button.dataset[candidate.kind === 'group' ? 'group' : 'node'] = candidate.id;
      button.addEventListener('click', () => candidate.kind === 'group' ? focusGroup(candidate.id) : select(candidate.id));
      $('atlas-labels').append(button); labelButtons.set(candidate.id, button);
    }
    button.replaceChildren(element('span', candidate.label));
    if (candidate.count !== undefined) button.append(element('span', candidate.count, 'atlas-label-count'));
    button.setAttribute('aria-pressed', String(Boolean(candidate.selected))); button.hidden = false; button.style.visibility = 'hidden';
    let w = button.offsetWidth, h = button.offsetHeight;
    let x = point.x - w / 2, y = point.y + (candidate.kind === 'group' ? 2 : 14);
    const offscreen = !point.visible || x < inset || x + w > width - inset || y < top || y + h > maxBottom;
    if (candidate.selected && offscreen) {
      const directions = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
      const direction = directions[(Math.round(Math.atan2(point.y - height / 2, point.x - width / 2) / (Math.PI / 4)) + 8) % 8];
      const marker = element('span', `Recenter ${direction}`, 'atlas-offscreen-marker'); marker.setAttribute('aria-hidden', 'true'); button.append(marker);
      w = button.offsetWidth; h = button.offsetHeight; x = point.x - w / 2;
    }
    if (candidate.selected) { x = Math.max(inset, Math.min(width - w - inset, x)); y = Math.max(top, Math.min(maxBottom - h, y)); }
    else if (offscreen) { button.hidden = true; continue; }
    const rect = { x, y, w, h };
    if (placed.some(other => rect.x < other.x + other.w + 7 && rect.x + rect.w + 7 > other.x && rect.y < other.y + other.h + 7 && rect.y + rect.h + 7 > other.y)) { button.hidden = true; continue; }
    button.style.left = `${Math.round(x)}px`; button.style.top = `${Math.round(y)}px`; button.style.visibility = 'visible'; button.dataset.offscreen = String(offscreen);
    button.title = candidate.selected && offscreen ? `${candidate.label} is selected. Focus to bring it into view.` : candidate.label;
    button.setAttribute('aria-label', candidate.selected && offscreen ? `${candidate.label}, selected outside the clear view. Recenter definition.` : candidate.kind === 'group' ? `${candidate.label}, ${candidate.count} source records. Focus group.` : `${candidate.label}. Focus definition.`);
    placed.push(rect);
  }
}

function graphicsFailure(error) {
  rendererGeneration++; scene?.dispose(); scene = null;
  state.renderer = 'diagram'; graphicsMessage = 'Graphics unavailable. Definitions and requests remain inspectable.';
  $('atlas-world').hidden = true; $('atlas-diagram').hidden = false;
  render(); announce(graphicsMessage);
  console.info('Atlas graphics fallback:', error?.message || 'Unavailable');
}
async function activateRenderer(mode) {
  const epoch = ++rendererGeneration;
  scene?.dispose(); scene = null; graphicsMessage = '';
  state.renderer = 'diagram'; $('atlas-world').hidden = true; $('atlas-diagram').hidden = false; render();
  if (mode === 'diagram') return;
  try {
    const module = await import('./scene.js');
    if (disposed || epoch !== rendererGeneration || requestedRenderer !== '3d') return;
    // Scene size must be measurable during initialization.
    $('atlas-world').hidden = false;
    const created = module.createAtlasScene({ container: $('atlas-world'), projection, onSelect: id => select(id), onCameraChange: scheduleLabels, onError: graphicsFailure });
    if (disposed || epoch !== rendererGeneration || requestedRenderer !== '3d') { created.dispose(); return; }
    scene = created; state.renderer = '3d'; $('atlas-diagram').hidden = true;
    render({ focus: true });
  } catch (error) { if (epoch === rendererGeneration) graphicsFailure(error); }
}

function bindEvents() {
  if (initialized) return; initialized = true;
  $('atlas-filters').addEventListener('submit', event => { event.preventDefault(); updateFilters(); const first = [...resultButtons.values()].find(button => !button.hidden); first?.focus(); });
  $('atlas-query').addEventListener('input', updateFilters);
  for (const id of ['atlas-kind', 'atlas-stage-count', 'atlas-contributor', 'atlas-evidence']) $(id).addEventListener('change', updateFilters);
  $('atlas-clear-query').addEventListener('click', () => { $('atlas-query').value = ''; updateFilters(); $('atlas-query').focus(); });
  $('atlas-reset-filters').addEventListener('click', () => resetFilters());
  $('atlas-reveal').addEventListener('click', () => { resetFilters(); resultButtons.get(state.selectedId)?.focus({ preventScroll: false }); });
  $('atlas-all-districts').addEventListener('click', () => { state.filters.districtId = 'all'; state.filters.groupId = 'all'; state.scale = 'world'; render({ focus: true }); writeRoute(); });
  $('atlas-overview').addEventListener('click', () => { state.scale = 'world'; render({ focus: true }); writeRoute(); });
  $('atlas-neighborhood').addEventListener('click', () => { if (state.groupId) { state.scale = 'district'; render({ focus: true }); writeRoute(); } });
  $('atlas-focus').addEventListener('click', () => { if (state.selectedId) select(state.selectedId); });
  $('atlas-top').addEventListener('click', () => { state.view = state.view === 'top' ? 'isometric' : 'top'; scene?.setView(state.view); render(); writeRoute(); });
  $('atlas-zoom-in').addEventListener('click', () => { (state.renderer === '3d' ? scene : diagram)?.zoom(1.25); scheduleLabels(); });
  $('atlas-zoom-out').addEventListener('click', () => { (state.renderer === '3d' ? scene : diagram)?.zoom(0.8); scheduleLabels(); });
  $('atlas-toggle-diagram').addEventListener('click', () => { requestedRenderer = state.renderer === '3d' ? 'diagram' : '3d'; activateRenderer(requestedRenderer); writeRoute(); });
  $('atlas-results').addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...resultButtons.values()].filter(button => !button.hidden); if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement); let next = index;
    if (event.key === 'Home') next = 0; else if (event.key === 'End') next = buttons.length - 1; else next = Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
    event.preventDefault(); buttons.forEach(button => { button.tabIndex = -1; }); buttons[next].tabIndex = 0; buttons[next].focus();
  });
  $('atlas-world').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); state.scale = 'world'; render({ focus: true }); writeRoute(); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); scene?.zoom(1.25); }
    else if (event.key === '-') { event.preventDefault(); scene?.zoom(0.8); }
  });
  $('atlas-detail-tabs').addEventListener('click', event => {
    const a = event.target.closest('a'); if (!a) return;
    const target = $(a.hash.slice(1)); if (!target) return;
    event.preventDefault(); target.tabIndex = -1; target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  window.addEventListener('popstate', async () => {
    if (!projection) return;
    try { const oldMode = requestedRenderer; readRoute(); synchronizeInputs(); render({ focus: true }); if (oldMode !== requestedRenderer) await activateRenderer(requestedRenderer); }
    catch (error) { showError(error); }
  });
  const observer = new ResizeObserver(scheduleLabels); observer.observe($('atlas-labels'));
  window.addEventListener('pagehide', event => { if (event.persisted) return; disposed = true; loadController?.abort(); rendererGeneration++; scene?.dispose(); diagram?.dispose(); observer.disconnect(); cancelAnimationFrame(labelFrame); });
}
function showError(error) {
  state.status = 'error'; rendererGeneration++; scene?.dispose(); scene = null; diagram?.dispose(); diagram = null;
  projection = null; state.selectedId = null; state.visibleIds = []; renderedInspector = null;
  resultButtons.clear(); groupButtons.clear(); labelButtons.clear();
  for (const id of ['atlas-results', 'atlas-districts', 'atlas-labels', 'atlas-detail']) $(id).replaceChildren();
  $('atlas-selected-title').textContent = 'Source unavailable'; $('atlas-selected-topic').textContent = 'The source must be verified before inspection resumes.';
  $('atlas-focus').disabled = true; $('atlas-neighborhood').disabled = true; $('atlas-selection-notice').hidden = true;
  $('atlas-result-count').textContent = 'Source unavailable';
  $('atlas-loading').hidden = true; $('atlas-error').hidden = false; $('atlas-error-message').textContent = error.message || 'The pinned atlas source could not be verified.';
  $('atlas-inspector').setAttribute('aria-busy', 'false');
}
async function initialize() {
  const epoch = ++generation; loadController?.abort(); loadController = new AbortController();
  state.status = 'loading'; $('atlas-loading').hidden = false; $('atlas-error').hidden = true;
  $('atlas-inspector').setAttribute('aria-busy', 'true');
  try {
    const [atlas, catalog, usage] = await Promise.all([loadAtlas({ signal: loadController.signal }), loadAtlasCatalog({ signal: loadController.signal }), loadBlueprintUse({ signal: loadController.signal }).catch(() => null)]);
    if (disposed || epoch !== generation) return;
    projection = createAtlasProjection(atlas, catalog); candidateUsage = usage; state.status = 'ready'; renderedInspector = null;
    readRoute(); synchronizeInputs(); buildNavigation();
    diagram?.dispose(); diagram = createAtlasDiagram({ container: $('atlas-diagram'), projection, onSelect: id => select(id) });
    bindEvents(); render(); $('atlas-loading').hidden = true; $('atlas-inspector').setAttribute('aria-busy', 'false');
    writeRoute({ replace: true }); await activateRenderer(requestedRenderer);
  } catch (error) { if (!disposed && epoch === generation && error.name !== 'AbortError') showError(error); }
}
window.spawnAtlas = Object.freeze({
  getState: () => JSON.parse(JSON.stringify(state)),
  getProjection: () => projection,
  getDiagnostics: () => ({ renderer: state.renderer, sourceVerified: state.status === 'ready', scene: scene?.getDiagnostics() ?? null, diagram: diagram?.getDiagnostics() ?? null }),
});
$('atlas-retry').addEventListener('click', initialize);
initialize();
