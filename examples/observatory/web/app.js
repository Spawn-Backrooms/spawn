import { adaptIllustrativeWorld, illustrativeAssetRef } from './adapters/illustrative.js';
import { applySnapshot } from './contracts/world-state.js';
import { resolveSelection, selectIllustrativeWorld } from './contracts/world-selectors.js';

const $ = (id) => document.getElementById(id);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const portrait = window.matchMedia('(max-width: 900px)');
const DURATION = 24;
const stages = [
  { at: 0, title: 'Ready to trace', detail: 'An illustrative sequence across three proposed work routes.' },
  { at: 0.08, title: 'Infrastructure handoff', detail: 'TOWER-01 OUT to DOME-01 IN' },
  { at: 0.28, title: 'Editorial handoff', detail: 'SPLICE-01 OUT to DOME-01 IN' },
  { at: 0.50, title: 'Coordination', detail: 'Incoming work meets in DOME-01.' },
  { at: 0.58, title: 'Review handoff', detail: 'DOME-01 OUT to PYRAMID-01 IN' },
  { at: 0.80, title: 'Review point', detail: 'The proposed workflow reaches PYRAMID-01.' },
  { at: 1, title: 'Sequence complete', detail: 'Replay or scrub to inspect the illustrative handoffs.' },
];
const portCopy = {
  IN: 'Incoming work attaches here. Green routes connect an output on another building to this input.',
  OUT: 'Outgoing work attaches here. A green route indicates the proposed destination of a handoff.',
  ECON: 'Copper links mark proposed economic relationships. Cable thickness, strand count, and motion do not encode payments or balances.',
  GOV: 'The policy and permission attachment point. This model reserves the interface; it does not grant access or evaluate policy.',
};
const state = {
  selected: 'dome-01', port: 'IN', view: 'isometric',
  layers: { work: true, economy: true, ports: false, labels: true },
  time: 0, playing: false, ready: false, mode: '3d',
};
let data;
let worldState;
let scene;
let loadAttempt = 0;
let clockFrame = 0;
let lastTick = 0;
let lastDraw = 0;
let lastStage = '';
let labelElements = new Map();
let announcementTimer;

function announce(message) {
  clearTimeout(announcementTimer);
  announcementTimer = setTimeout(() => { $('announcement').textContent = message; }, 80);
}

function restoreURL() {
  const params = new URLSearchParams(location.search);
  if (data.buildings.some((b) => b.id === params.get('building'))) state.selected = params.get('building');
  if (['isometric', 'front', 'top'].includes(params.get('view'))) state.view = params.get('view');
  if (['IN', 'OUT', 'ECON', 'GOV'].includes(params.get('port'))) state.port = params.get('port');
  if (params.has('layers')) {
    const chosen = params.get('layers').split(',');
    if (chosen.every((v) => v === '' || Object.hasOwn(state.layers, v))) {
      Object.keys(state.layers).forEach((key) => { state.layers[key] = chosen.includes(key); });
    }
  }
}

function persistURL() {
  if (!data) return;
  const url = new URL(location.href);
  url.searchParams.set('building', state.selected);
  url.searchParams.set('view', state.view);
  url.searchParams.set('port', state.port);
  url.searchParams.set('layers', Object.keys(state.layers).filter((k) => state.layers[k]).join(','));
  history.replaceState(null, '', url);
}

function openInspector(open, focus = false) {
  $('inspector').classList.toggle('is-open', open);
  $('toggle-inspector').setAttribute('aria-expanded', String(open));
  if (focus && open && portrait.matches) $('close-inspector').focus({ preventScroll: true });
  if (focus && !open && portrait.matches) $('toggle-inspector').focus({ preventScroll: true });
}

function setSelected(id, { showDetails = false, announceChange = true } = {}) {
  const selected = worldState && resolveSelection(worldState, { visibility_scope_ref: worldState.snapshot.visibility_scope_ref, ref: illustrativeAssetRef(id), port: state.port });
  if (!selected) return;
  const building = data?.buildings.find((b) => b.id === id);
  if (!building) return;
  state.selected = id;
  scene?.select(id);
  scene?.selectPort(id, state.port);
  renderInspector();
  updateLabels();
  persistURL();
  if (showDetails && portrait.matches) openInspector(true);
  if (announceChange) announce(`${building.label} selected. ${building.role}.`);
}

function setPort(port, reveal = true) {
  if (!Object.hasOwn(portCopy, port)) return;
  state.port = port;
  if (reveal) state.layers.ports = true;
  scene?.selectPort(state.selected, port);
  renderLayers();
  renderInspector();
  updateLabels();
  persistURL();
  announce(`${state.selected.toUpperCase()} ${port} port. ${portCopy[port]}`);
}

function connectionButton(target, title, detail, kind) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'connection-link';
  button.dataset.kind = kind;
  button.setAttribute('aria-label', `${title}. ${detail}. Select ${target.toUpperCase()}`);
  const titleEl = document.createElement('span');
  titleEl.textContent = title;
  const detailEl = document.createElement('small');
  detailEl.textContent = detail;
  button.append(titleEl, detailEl);
  button.addEventListener('click', () => setSelected(target, { showDetails: true }));
  return button;
}

function renderInspector() {
  if (!data) return;
  const building = data.buildings.find((b) => b.id === state.selected);
  $('building-title').textContent = building.label;
  $('building-role').textContent = building.role;
  $('building-description').textContent = building.description;
  $('port-detail').textContent = portCopy[state.port];
  const port = building.ports[state.port];
  if ($('port-coordinates')) {
    $('port-coordinates').textContent = `X ${port.position[0].toFixed(2)}  Y ${port.position[1].toFixed(2)}  Z ${port.position[2].toFixed(2)} m`;
    $('port-coordinates').title = 'Authored model coordinates. Y is height.';
  }
  const span = building.bounds.max.map((n, i) => n - building.bounds.min[i]);
  $('dimensions').textContent = `${span[0].toFixed(1)} × ${span[1].toFixed(1)} × ${span[2].toFixed(1)} m`;
  $('dimensions').title = 'World-axis model bounds: width × height × depth. Authoring units, not surveyed dimensions.';
  $$('[data-building]').forEach((button) => {
    const selected = button.dataset.building === state.selected;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  $$('[data-port]').forEach((button) => {
    const selected = button.dataset.port === state.port;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const list = $('connections');
  list.replaceChildren();
  const work = data.workRoutes.filter((r) => state.port === 'IN' ? r.target === state.selected : state.port === 'OUT' && r.source === state.selected);
  const econ = state.port === 'ECON' ? data.economicLinks.filter((r) => r.source === state.selected || r.target === state.selected) : [];
  for (const route of work) {
    const target = route.source === state.selected ? route.target : route.source;
    list.append(connectionButton(target, target.toUpperCase(), `${route.sourcePort} to ${route.targetPort} · proposed work route`, 'work'));
  }
  for (const link of econ) {
    const target = link.source === state.selected ? link.target : link.source;
    list.append(connectionButton(target, target.toUpperCase(), 'ECON to ECON · proposed attachment', 'economy'));
  }
  if (!work.length && !econ.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-connections';
    empty.textContent = state.port === 'GOV' ? 'Policy connection reserved in this assembly.' : 'No route is attached to this port in the current assembly.';
    list.append(empty);
  }
}

function renderLayers() {
  $$('[data-layer]').forEach((input) => { input.checked = state.layers[input.dataset.layer]; });
  scene?.setLayers(state.layers);
  updateLabels();
}

function buildLabels() {
  const layer = $('labels');
  layer.replaceChildren();
  labelElements.clear();
  for (const building of data.buildings) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scene-label';
    button.textContent = building.label;
    button.setAttribute('aria-label', `Select ${building.label}`);
    button.addEventListener('click', () => setSelected(building.id, { showDetails: true }));
    layer.append(button);
    labelElements.set(building.id, button);
  }
  for (const port of ['IN', 'OUT', 'ECON', 'GOV']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'port-label';
    button.textContent = port;
    button.dataset.kind = port;
    button.setAttribute('aria-label', `Inspect ${port} port on selected building`);
    button.addEventListener('click', () => setPort(port));
    layer.append(button);
    labelElements.set(`port-${port}`, button);
  }
}

function updateLabels() {
  if (!scene || !state.ready) {
    for (const element of labelElements.values()) element.hidden = true;
    return;
  }
  const positions = scene.getScreenPositions();
  for (const item of positions.buildings || []) {
    const label = labelElements.get(item.id);
    if (!label) continue;
    label.hidden = !state.layers.labels || !item.visible;
    label.style.left = `${item.x}px`;
    label.style.top = `${item.y}px`;
    label.classList.toggle('is-selected', item.id === state.selected);
    label.setAttribute('aria-pressed', String(item.id === state.selected));
  }
  for (const port of ['IN', 'OUT', 'ECON', 'GOV']) labelElements.get(`port-${port}`).hidden = true;
  for (const item of positions.ports || []) {
    const label = labelElements.get(`port-${item.port}`);
    if (!label) continue;
    label.hidden = !state.layers.ports || !item.visible;
    label.style.left = `${item.x}px`;
    label.style.top = `${item.y}px`;
    label.classList.toggle('is-selected', item.port === state.port);
    label.setAttribute('aria-pressed', String(item.port === state.port));
  }
}

function currentStage() {
  return [...stages].reverse().find((s) => state.time >= s.at - 0.0001) || stages[0];
}

function renderPlayback() {
  const stage = currentStage();
  const seconds = Math.min(DURATION, Math.floor(state.time * DURATION + 0.001));
  $('timeline').value = String(state.time);
  $('timeline').setAttribute('aria-valuetext', `${seconds} of ${DURATION} seconds. ${stage.title}.`);
  $('demo-time').textContent = `00:${String(seconds).padStart(2, '0')} / 00:24`;
  $('demo-stage').textContent = stage.title;
  $('demo-stage').title = stage.detail;
  if ($('demo-detail')) $('demo-detail').textContent = stage.detail;
  const play = $('play-demo');
  play.classList.toggle('is-playing', state.playing);
  play.setAttribute('aria-label', motion.matches ? 'Advance demo to next step' : state.playing ? 'Pause demo' : state.time >= 1 ? 'Replay demo' : 'Play demo');
  play.setAttribute('aria-pressed', String(state.playing));
  play.title = motion.matches ? 'Reduced motion: advance one step' : state.playing ? 'Pause demo' : 'Play demo';
  play.querySelector('use')?.setAttribute('href', state.playing ? '#i-pause' : '#i-play');
  if ($('play-label')) $('play-label').textContent = motion.matches ? 'Next step' : state.playing ? 'Pause' : 'Play demo';
  scene?.setPlayback(state.time, state.playing);
  if (lastStage !== stage.title) {
    lastStage = stage.title;
    if (state.time > 0) announce(`${stage.title}. ${stage.detail}`);
  }
}

function pausePlayback() {
  state.playing = false;
  cancelAnimationFrame(clockFrame);
  clockFrame = 0;
  lastTick = 0;
  renderPlayback();
}

function tick(now) {
  if (!state.playing || !state.ready || document.hidden) return;
  if (lastTick) state.time = Math.min(1, state.time + Math.min(100, now - lastTick) / (DURATION * 1000));
  lastTick = now;
  if (now - lastDraw > 32 || state.time >= 1) {
    lastDraw = now;
    renderPlayback();
  }
  if (state.time >= 1) { pausePlayback(); return; }
  clockFrame = requestAnimationFrame(tick);
}

function togglePlayback() {
  if (!state.ready) return;
  if (motion.matches) {
    pausePlayback();
    state.time = stages.find((s) => s.at > state.time + 0.001)?.at ?? 0;
    renderPlayback();
    return;
  }
  if (state.playing) { pausePlayback(); return; }
  if (state.time >= 1) state.time = 0;
  state.playing = true;
  lastTick = 0;
  renderPlayback();
  clockFrame = requestAnimationFrame(tick);
}

function updateViewButtons() {
  $$('[data-view]').forEach((button) => {
    const active = button.dataset.view === state.view;
    button.classList.toggle('is-selected', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function setView(view, instant = false) {
  if (state.mode === 'diagram' && view !== 'isometric') return;
  state.view = view;
  scene?.setView(view, { instant: instant || motion.matches });
  updateViewButtons();
  persistURL();
}

function resetView(instant = false) {
  state.view = 'isometric';
  scene?.reset({ instant: instant || motion.matches });
  updateViewButtons();
  persistURL();
  announce('Whole cluster restored.');
}

function focusBuilding(instant = false) {
  scene?.focus(state.selected, { instant: instant || motion.matches });
  $$('[data-view]').forEach((button) => { button.classList.remove('is-selected'); button.setAttribute('aria-pressed', 'false'); });
  announce(`${state.selected.toUpperCase()} in focus.`);
  if (portrait.matches) openInspector(false);
}

function enableSceneControls(enabled) {
  for (const id of ['play-demo', 'replay-demo', 'timeline', 'focus-building', 'reset-view', 'zoom-in', 'zoom-out', 'export-image']) {
    $(id).disabled = !enabled;
  }
  $$('[data-view]').forEach((button) => { button.disabled = !enabled || (state.mode === 'diagram' && button.dataset.view !== 'isometric'); });
}

async function showError(error) {
  state.ready = false;
  document.documentElement.dataset.scene = 'error';
  pausePlayback();
  enableSceneControls(false);
  scene?.dispose();
  scene = undefined;
  if (data) {
    const attempt = loadAttempt;
    try {
      $('load-label').textContent = 'Opening the interactive diagram';
      const { createDiagram } = await import('./diagram.js');
      const diagram = await createDiagram({
        container: $('world'), data,
        onSelect: (id) => setSelected(id, { showDetails: true }),
        onPort: (id, port) => { setSelected(id, { showDetails: true, announceChange: false }); setPort(port); },
        onCameraChange: updateLabels,
      });
      if (attempt !== loadAttempt) { diagram.dispose(); return; }
      scene = diagram;
      state.mode = 'diagram';
      state.ready = true;
      state.view = 'isometric';
      document.documentElement.dataset.scene = 'diagram';
      scene.select(state.selected);
      scene.selectPort(state.selected, state.port);
      scene.setLayers(state.layers);
      $('loading-state').hidden = true;
      $('error-state').hidden = true;
      $('fallback-poster').hidden = true;
      if ($('diagram-notice')) $('diagram-notice').hidden = false;
      if ($('viewport-instructions')) $('viewport-instructions').textContent = 'Drag to pan · Scroll to zoom';
      $('world').setAttribute('aria-busy', 'false');
      $('world').setAttribute('aria-label', 'Interactive architectural diagram. Drag to pan, scroll to zoom. Building selection and port details are available through the controls.');
      enableSceneControls(true);
      updateViewButtons();
      renderPlayback();
      updateLabels();
      announce('Interactive diagram ready. 3D is unavailable in this browser. Building inspection, connections, and demo playback remain available.');
      return;
    } catch (fallbackError) {
      console.error('SPAWN diagram loading failed:', fallbackError);
    }
  }
  $('loading-state').hidden = true;
  $('error-state').hidden = false;
  $('fallback-poster').hidden = false;
  $('world').setAttribute('aria-busy', 'false');
  $('error-message').textContent = error?.message?.includes('WebGL')
    ? 'This browser could not start the 3D view. The static model and building details remain available.'
    : 'The 3D model could not finish loading. Check the connection, then retry. Building and port details remain available.';
  updateLabels();
  announce('3D view unavailable. A static model is shown. Retry is available.');
}

async function boot() {
  const attempt = ++loadAttempt;
  state.ready = false;
  pausePlayback();
  scene?.dispose();
  scene = undefined;
  state.mode = '3d';
  document.documentElement.dataset.scene = 'loading';
  enableSceneControls(false);
  $('loading-state').hidden = false;
  $('error-state').hidden = true;
  $('fallback-poster').hidden = false;
  if ($('diagram-notice')) $('diagram-notice').hidden = true;
  if ($('viewport-instructions')) $('viewport-instructions').textContent = 'Drag to orbit · Scroll to zoom';
  $('world').setAttribute('aria-busy', 'true');
  $('world').setAttribute('aria-label', '3D architectural world. Drag to orbit, scroll to zoom. Use the building list and view controls for keyboard navigation.');
  $('load-progress').value = 0;
  $('load-label').textContent = 'Preparing the architectural model';
  try {
    if (!data) {
      const response = await fetch('./assets/world.json');
      if (!response.ok) throw new Error('World manifest unavailable');
      worldState = applySnapshot(null, adaptIllustrativeWorld(await response.json()));
      data = selectIllustrativeWorld(worldState);
      restoreURL();
      buildLabels();
      renderInspector();
      renderLayers();
      updateViewButtons();
    }
    const { createWorld } = await import('./scene.js');
    const created = await createWorld({
      container: $('world'), assetUrl: data.model.url, data,
      onSelect: (id) => setSelected(id, { showDetails: true }),
      onPort: (id, port) => { setSelected(id, { showDetails: true, announceChange: false }); setPort(port); },
      onProgress: (value) => {
        if (attempt !== loadAttempt) return;
        const percent = Math.max(0, Math.min(99, Math.round(value * 100)));
        $('load-progress').value = percent;
        $('load-label').textContent = percent >= 95 ? 'Preparing materials and lighting' : `Loading architectural detail · ${percent}%`;
      },
      onCameraChange: updateLabels,
      onError: (error) => { if (state.ready && attempt === loadAttempt) showError(error); },
    });
    if (attempt !== loadAttempt) { created.dispose(); return; }
    scene = created;
    state.ready = true;
    document.documentElement.dataset.scene = 'ready';
    scene.select(state.selected);
    scene.selectPort(state.selected, state.port);
    scene.setLayers(state.layers);
    if (state.view !== 'isometric') scene.setView(state.view, { instant: true });
    $('loading-state').hidden = true;
    $('fallback-poster').hidden = true;
    $('world').setAttribute('aria-busy', 'false');
    enableSceneControls(true);
    renderPlayback();
    updateLabels();
    announce('Architectural model ready. Four buildings and their connections can be explored.');
    window.dispatchEvent(new CustomEvent('spawn:ready', { detail: { model: data.assetId } }));
  } catch (error) {
    if (attempt !== loadAttempt) return;
    console.error('SPAWN model loading failed:', error);
    await showError(error);
  }
}

async function exportImage() {
  if (!state.ready) return;
  const button = $('export-image');
  button.disabled = true;
  try {
    const url = await scene.capture();
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pad = Math.max(22, Math.round(image.width * 0.025));
    const size = Math.max(14, Math.round(image.width * 0.012));
    context.fillStyle = '#080e11dd';
    context.fillRect(0, canvas.height - pad * 3, canvas.width, pad * 3);
    context.fillStyle = '#4CFFA9';
    context.font = `600 ${size}px system-ui, sans-serif`;
    context.fillText('SPAWN / OBSERVATORY', pad, canvas.height - pad * 1.6);
    context.fillStyle = '#c2ccc8';
    context.font = `${Math.max(12, size - 2)}px system-ui, sans-serif`;
    context.fillText(`${state.selected.toUpperCase()} · Architectural model · Illustrative workflow`, pad, canvas.height - pad * 0.65);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image export failed');
    const download = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `spawn-observatory-${state.selected}.png`;
    link.href = download;
    link.click();
    setTimeout(() => URL.revokeObjectURL(download), 30_000);
    announce('Scene image exported with its illustrative-model caption.');
  } catch (error) {
    announce('Image export could not complete in this browser.');
    console.error('SPAWN image export failed:', error);
  } finally { button.disabled = !state.ready; }
}

function wireControls() {
  $$('[data-building]').forEach((button) => button.addEventListener('click', () => setSelected(button.dataset.building, { showDetails: true })));
  $$('[data-port]').forEach((button) => button.addEventListener('click', () => setPort(button.dataset.port)));
  $$('[data-layer]').forEach((input) => input.addEventListener('change', () => {
    state.layers[input.dataset.layer] = input.checked;
    renderLayers();
    persistURL();
    announce(`${input.dataset.layer === 'economy' ? 'Economic attachments' : input.dataset.layer} ${input.checked ? 'shown' : 'hidden'}.`);
  }));
  $$('[data-view]').forEach((button) => button.addEventListener('click', (event) => setView(button.dataset.view, event.detail === 0)));
  $('focus-building').addEventListener('click', (event) => focusBuilding(event.detail === 0));
  $('reset-view').addEventListener('click', (event) => resetView(event.detail === 0));
  $('zoom-in').addEventListener('click', () => scene?.zoom(-1));
  $('zoom-out').addEventListener('click', () => scene?.zoom(1));
  $('play-demo').addEventListener('click', togglePlayback);
  $('replay-demo').addEventListener('click', () => { pausePlayback(); state.time = 0; renderPlayback(); });
  $('timeline').addEventListener('input', (event) => { const nextTime = Number(event.target.value); pausePlayback(); state.time = nextTime; renderPlayback(); });
  $('export-image').addEventListener('click', exportImage);
  $('retry-load').addEventListener('click', boot);
  $('retry-3d')?.addEventListener('click', boot);
  $('toggle-inspector').addEventListener('click', () => openInspector(!$('inspector').classList.contains('is-open'), true));
  $('close-inspector').addEventListener('click', () => openInspector(false, true));
  $('show-help').addEventListener('click', () => {
    document.querySelector('.help-intro').textContent = state.mode === 'diagram'
      ? 'Diagram mode supports pan, zoom, inspection, and playback. Orbit and Front/Top views require the 3D mode.'
      : 'Move around the architecture, inspect its interfaces, and follow an example of how work could travel.';
    $('help-dialog').showModal();
  });
  $('close-help').addEventListener('click', () => $('help-dialog').close());
  $('help-dialog').addEventListener('click', (event) => {
    if (event.target !== $('help-dialog')) return;
    const rect = $('help-dialog').getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) $('help-dialog').close();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.playing) pausePlayback(); });
  motion.addEventListener('change', () => { pausePlayback(); renderPlayback(); });
  document.addEventListener('keydown', () => { document.documentElement.dataset.input = 'keyboard'; }, true);
  document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, true);
  document.addEventListener('keydown', (event) => {
    if ($('help-dialog').open) return;
    if (event.key === 'Escape') { openInspector(false, $('inspector').classList.contains('is-open')); return; }
    if (event.altKey || event.ctrlKey || event.metaKey || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable) return;
    if (!state.ready) return;
    const key = event.key.toLowerCase();
    if (/^[1-4]$/.test(key)) {
      event.preventDefault();
      setSelected(data.buildings[Number(key) - 1].id, { showDetails: true });
    } else if (key === 'r') { event.preventDefault(); resetView(true); }
    else if (key === 'f') { event.preventDefault(); focusBuilding(true); }
    else if (event.code === 'Space' && (event.target.tagName === 'CANVAS' || event.target === $('world'))) {
      event.preventDefault(); togglePlayback();
    }
  });
  window.addEventListener('popstate', () => {
    if (!data) return;
    restoreURL();
    setSelected(state.selected, { announceChange: false });
    setView(state.view, true);
    renderLayers();
  });
  window.addEventListener('pagehide', () => { pausePlayback(); });
  // Read-only state is available for integration smoke checks and future adapters.
  window.spawnObservatory = Object.freeze({
    getState: () => ({ ...state, layers: { ...state.layers }, reducedMotion: motion.matches }),
    getStats: () => scene?.getStats() || null,
  });
}

wireControls();
renderPlayback();
boot();
