// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { verifyScenePackage, verifyReviewImages, verifyReviewRecord, verifyBrowserInputs, evidenceStatus } from './integrity.js';
import { createReferenceScene } from './scene.js';

const $ = id => document.getElementById(id);
const ROOT = new URL('../', import.meta.url);
const VIEWS = Object.freeze({
  world: { title: 'Surrounding cluster', reference: 'World reference', role: 'ref-world', referenceAlt: 'The unchanged approved SPAWN world reference: irregular suspended architectural clusters, fine green work links and sagging copper bundles.', candidateAlt: 'Exported render of the rebuilt GRAIN cluster at the fixed world camera.', caption: 'Authored cluster · fixed world camera.', referenceCaption: 'The approved world composition.', focus: 'Compare the depth, irregular masses and separation between work links and copper connections.' },
  room: { title: 'GRAIN exterior', reference: 'Room reference', role: 'ref-room', referenceAlt: 'The unchanged approved room-level SPAWN reference, with substantial concrete openings, glazed rooms and deep spatial separation.', candidateAlt: 'Exported render of the rebuilt GRAIN room at the fixed close camera.', caption: 'Rebuilt GRAIN room · fixed close camera.', referenceCaption: 'The approved language of rooms, openings and enclosure.', focus: 'Check the thickness of the concrete, the window reveals, the glazing and the depth behind each opening.' },
  interior: { title: 'GRAIN interior', reference: 'Room reference', role: 'ref-room', referenceAlt: 'The unchanged approved room-level reference used to assess architectural depth and visible room occupation.', candidateAlt: 'Exported render inside the rebuilt GRAIN restoration room, showing its task surfaces and interior architecture.', caption: 'Restoration, archive and review surfaces.', referenceCaption: 'Original room direction; the interior is an authored interpretation.', focus: 'Inspect the restoration desk, archive, review area and circulation. The rooms need usable depth as well as visible surfaces.' },
  neutral: { title: 'Neutral inspection', reference: 'Room reference', role: 'ref-room', referenceAlt: 'The unchanged approved room-level reference alongside a neutral inspection of the authored geometry.', candidateAlt: 'Neutral-lit exported render of the rebuilt GRAIN architecture with its materials and geometry preserved.', caption: 'Neutral light · original candidate materials.', referenceCaption: 'Original room direction, retained without adjustments.', focus: 'Inspect massing, openings and material response in clearer light. The geometry remains the same candidate.' },
});
const MODES = new Set(['compare', 'candidate', 'reference']);
const RENDERERS = new Set(['scene', 'proof']);
let state = readRoute();
let pkg, proofs, review, browserInputs, scene, scenePromise;
let generation = 0, imageGeneration = 0, paintGeneration = 0, controller, sceneFailure = '', packageFailure = false, suspended = false;
let failureMessage = '', cameraNeedsReset = true, returnFocus = '';
const urls = new Map();

function readRoute() {
  const params = new URLSearchParams(location.search);
  return {
    view: Object.hasOwn(VIEWS, params.get('view')) ? params.get('view') : 'world',
    mode: MODES.has(params.get('mode')) ? params.get('mode') : 'compare',
    renderer: RENDERERS.has(params.get('renderer')) ? params.get('renderer') : 'scene',
    work: params.get('work') !== '0', economy: params.get('economy') !== '0',
  };
}
function persistRoute(push = false) {
  const next = new URL(location.href); next.search = '';
  next.searchParams.set('view', state.view);
  next.searchParams.set('mode', state.mode);
  next.searchParams.set('renderer', state.renderer);
  if (!state.work) next.searchParams.set('work', '0');
  if (!state.economy) next.searchParams.set('economy', '0');
  if (next.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', next);
}
function announce(message) { $('review-announcement').textContent = message; }
function visibleStatus(message) { $('display-note').textContent = message; }
function objectURL(id, bytes, type) {
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([bytes], { type })));
  return urls.get(id);
}
function clearURLs() {
  for (const value of urls.values()) URL.revokeObjectURL(value);
  urls.clear();
  for (const id of ['reference-image', 'candidate-image']) { $(id).removeAttribute('src'); $(id).hidden = true; }
  for (const id of ['reference-download', 'proof-download', 'grain-download']) { $(id).removeAttribute('href'); $(id).hidden = true; }
}
async function json(url, signal) {
  const response = await fetch(new URL(url, ROOT), { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`A required review record could not load (${response.status}).`);
  return response.json();
}
function reader(signal) {
  return async file => {
    const url = new URL(file.url, ROOT);
    if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) throw new Error('The review requested a file outside this Site.');
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`A required comparison file could not load (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  };
}
function updateControls() {
  const view = VIEWS[state.view];
  $('review-main').dataset.view = state.view;
  $('review-main').dataset.mode = state.mode;
  $('comparison').dataset.mode = state.mode;
  for (const button of document.querySelectorAll('[data-view]')) if (button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
  for (const button of document.querySelectorAll('[data-mode]')) if (button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('candidate-title').textContent = view.title;
  $('reference-title').textContent = view.reference;
  $('candidate-caption').textContent = view.caption;
  $('reference-caption').textContent = view.referenceCaption;
  $('view-focus').textContent = view.focus;
  $('reference-image').alt = view.referenceAlt;
  $('candidate-image').alt = view.candidateAlt;
  $('layer-work').checked = state.work; $('layer-economy').checked = state.economy;
  if (pkg) $('camera-digest').textContent = pkg.cameraDigests[state.view];
}
async function images() {
  if (!pkg || !proofs || suspended || packageFailure) return false;
  const imageToken = ++imageGeneration;
  const view = VIEWS[state.view];
  const ref = pkg.manifest.files.find(file => file.role === view.role);
  const proof = proofs.get(state.view);
  if (!ref || !proof) throw new Error('The selected comparison has no verified reference and render.');
  const refURL = objectURL(ref.id, pkg.files.get(ref.id), ref.mimeType);
  const proofURL = objectURL(proof.record.id, proof.bytes, proof.record.mimeType);
  const referenceImage = $('reference-image'), proofImage = $('candidate-image');
  $('reference-stage').setAttribute('aria-busy', 'true');
  const decodedReference = new Image(), decodedProof = new Image();
  decodedReference.src = refURL; decodedProof.src = proofURL;
  try { await Promise.all([decodedReference.decode(), decodedProof.decode()]); }
  catch (error) { if (imageToken !== imageGeneration || suspended) return false; throw error; }
  if (imageToken !== imageGeneration || suspended || packageFailure) return false;
  referenceImage.src = refURL; proofImage.src = proofURL;
  referenceImage.hidden = false;
  proofImage.hidden = Boolean(scene && state.renderer === 'scene');
  $('reference-message').hidden = true;
  $('reference-stage').setAttribute('aria-busy', 'false');
  for (const [id, url] of [['reference-download', refURL], ['proof-download', proofURL]]) {
    const link = $(id); link.href = url; link.removeAttribute('download'); link.target = '_blank'; link.rel = 'noopener'; link.hidden = false;
  }
  return true;
}
function proofDisplay(message = '') {
  $('reference-world').hidden = true;
  $('candidate-image').hidden = !pkg || !proofs;
  $('candidate-message').hidden = Boolean(pkg && proofs);
  $('live-tools').hidden = true;
  $('candidate-stage').setAttribute('aria-busy', 'false');
  $('render-kind').textContent = 'Exported scene render';
  $('review-main').dataset.renderer = 'proof';
  $('show-scene').setAttribute('aria-pressed', 'false');
  $('show-proof').setAttribute('aria-pressed', 'true');
  $('show-scene').textContent = sceneFailure ? 'Try 3D' : '3D scene';
  visibleStatus(message || 'Verified exported geometry at the selected fixed camera.');
}
function sceneDisplay() {
  $('reference-world').hidden = false;
  $('candidate-image').hidden = true;
  $('candidate-message').hidden = true;
  $('candidate-stage').setAttribute('aria-busy', 'false');
  $('live-tools').hidden = state.mode === 'reference';
  $('render-kind').textContent = 'Interactive 3D';
  $('review-main').dataset.renderer = 'webgl';
  $('show-scene').setAttribute('aria-pressed', 'true');
  $('show-proof').setAttribute('aria-pressed', 'false');
  $('show-scene').textContent = '3D scene';
  visibleStatus('Drag to orbit. Scroll to zoom. Reset returns to the fixed review camera.');
  if (cameraNeedsReset || scene.getFrameEvidence().view !== state.view) { scene.setCamera(state.view); cameraNeedsReset = false; }
  scene.setLayer('work', state.work); scene.setLayer('economy', state.economy); scene.resize();
}
async function ensureScene() {
  if (!pkg || suspended || packageFailure || state.renderer !== 'scene') return;
  if (scene) { sceneDisplay(); return; }
  if (scenePromise) return scenePromise;
  const token = generation;
  $('reference-world').hidden = false;
  $('candidate-stage').setAttribute('aria-busy', 'true');
  $('render-kind').textContent = 'Opening 3D';
  visibleStatus('Opening verified geometry; the exported view remains available.');
  scenePromise = createReferenceScene({
    host: $('reference-world'), payload: pkg.scene, signal: controller.signal,
    loadVerifiedAsset: async id => { const bytes = pkg.assets.get(id); if (!bytes) throw new Error('The requested asset is not verified.'); return bytes; },
    onStatus: message => { if (generation === token && !suspended) visibleStatus(message); },
    onError: (error, context = {}) => {
      if (generation !== token || suspended) return;
      scene = undefined; sceneFailure = error.message; state.renderer = 'proof'; persistRoute(); proofDisplay(error.message); announce(error.message);
      if (context.returnFocus) $('show-proof').focus({ preventScroll: true });
    },
  }).then(next => {
    if (generation !== token || suspended || packageFailure || next.getFrameEvidence().disposed) { next.dispose(); return; }
    scene = next; sceneFailure = '';
    if (state.renderer === 'scene') sceneDisplay(); else proofDisplay();
  }).catch(error => {
    if (generation !== token || suspended || error.name === 'AbortError') return;
    scene = undefined; sceneFailure = error.message; state.renderer = 'proof'; persistRoute(); proofDisplay(error.message); announce(error.message);
  }).finally(() => { if (generation === token) scenePromise = undefined; });
  return scenePromise;
}
async function paint() {
  const token = ++paintGeneration;
  updateControls();
  if (!pkg || !proofs || suspended || packageFailure) return;
  $('review-main').dataset.ready = 'false';
  try {
    if (!await images() || suspended || token !== paintGeneration) return;
    if (state.renderer === 'scene' && state.mode !== 'reference') await ensureScene();
    else { proofDisplay(); if (state.mode === 'reference') visibleStatus('The approved reference is displayed without alterations.'); }
    if (suspended || packageFailure || token !== paintGeneration) return;
    $('review-main').dataset.ready = 'true';
    $('review-main').dataset.cameraDigest = pkg.cameraDigests[state.view];
  } catch (error) { if (token === paintGeneration) failure(error); }
}
function failure(error) {
  if (error.name === 'AbortError' || suspended) return;
  packageFailure = true; failureMessage = error.message; generation++; paintGeneration++; imageGeneration++;
  controller?.abort(); scenePromise = undefined;
  scene?.dispose(); scene = undefined;
  clearURLs();
  $('review-main').dataset.ready = 'false'; $('review-main').dataset.renderer = 'error';
  $('package-error').hidden = false; $('error-message').textContent = error.message;
  $('candidate-image').hidden = true; $('reference-world').hidden = true;
  $('reference-stage').setAttribute('aria-busy', 'false');
  $('reference-message').hidden = false; $('reference-message').textContent = 'Comparison paused · verification failed';
  $('candidate-message').hidden = false; $('candidate-message').textContent = 'Comparison unavailable · verification failed';
  $('candidate-stage').setAttribute('aria-busy', 'false');
  $('render-kind').textContent = 'Verification failed';
  $('live-tools').hidden = true;
  visibleStatus('The candidate stays hidden until the exact package verifies.');
  announce(`Comparison verification failed. ${error.message}`);
}
async function boot() {
  const token = ++generation;
  suspended = false; packageFailure = false; failureMessage = ''; cameraNeedsReset = true; controller?.abort(); controller = new AbortController();
  scene?.dispose(); scene = undefined; scenePromise = undefined;
  pkg = undefined; proofs = undefined; review = undefined; browserInputs = undefined;
  clearURLs();
  $('package-error').hidden = true;
  $('reference-message').hidden = false; $('reference-message').textContent = 'Verifying the approved reference…';
  $('candidate-message').hidden = false; $('candidate-message').textContent = 'Verifying the scene package…';
  $('review-main').dataset.ready = 'false'; $('review-main').dataset.renderer = 'loading';
  $('reference-stage').setAttribute('aria-busy', 'true');
  $('candidate-stage').setAttribute('aria-busy', 'true');
  updateControls(); persistRoute();
  try {
    const signal = controller.signal;
    const readBytes = reader(signal);
    const manifest = await json('reference/asset-manifest.json', signal);
    const verified = await verifyScenePackage(manifest, readBytes);
    if (token !== generation || suspended) return;
    const [imageRecord, reviewRecord, runtimeRecord] = await Promise.all([
      json('reference/review-images.json', signal), json('reference/review-record.json', signal), json('reference/browser-inputs.json', signal),
    ]);
    const [verifiedProofs, verifiedRuntime] = await Promise.all([
      verifyReviewImages(imageRecord, verified, readBytes), verifyBrowserInputs(runtimeRecord, verified, readBytes),
    ]);
    verifyReviewRecord(reviewRecord, verified);
    if (token !== generation || suspended) return;
    pkg = verified; proofs = verifiedProofs; review = reviewRecord; browserInputs = verifiedRuntime;
    const status = evidenceStatus(review, { ...pkg, browserInputDigest: browserInputs.browserInputDigest });
    $('approval-status').textContent = status.visualStatus === 'changes-requested' ? 'Visual changes requested' : status.visualStatus === 'accepted' ? 'Recorded visual review accepted' : 'Visual acceptance pending';
    $('render-digest').textContent = pkg.renderInputDigest;
    $('review-main').dataset.sceneDigest = pkg.renderInputDigest;
    $('review-main').dataset.browserDigest = browserInputs.browserInputDigest;
    $('review-main').dataset.approval = status.visualStatus;
    const grain = pkg.assets.get('grain');
    if (grain) { $('grain-download').href = objectURL('grain-download', grain, 'model/gltf-binary'); $('grain-download').hidden = false; }
    await paint();
    if (returnFocus && token === generation && !packageFailure && !suspended) {
      const target = returnFocus === 'canvas' ? $('reference-world').querySelector('canvas') || $('show-scene') : $(returnFocus);
      target?.focus({ preventScroll: true }); returnFocus = '';
    }
    if (token === generation && !packageFailure && !suspended) announce(`${VIEWS[state.view].title}. Verified comparison ready. Visual acceptance ${status.visualStatus}.`);
  } catch (error) { if (generation === token) failure(error); }
}
function choose(change) {
  if (suspended) return;
  if (change.view || change.renderer === 'scene') cameraNeedsReset = true;
  state = { ...state, ...change }; persistRoute(true); void paint();
}
for (const button of document.querySelectorAll('button[data-view]')) button.addEventListener('click', () => choose({ view: button.dataset.view }));
for (const button of document.querySelectorAll('button[data-mode]')) button.addEventListener('click', () => choose({ mode: button.dataset.mode }));
for (const button of document.querySelectorAll('button[data-renderer]')) button.addEventListener('click', () => choose({ renderer: button.dataset.renderer }));
$('layer-work').addEventListener('change', () => choose({ work: $('layer-work').checked }));
$('layer-economy').addEventListener('change', () => choose({ economy: $('layer-economy').checked }));
$('reset-camera').addEventListener('click', () => { scene?.reset(); announce('Fixed review camera restored.'); });
$('zoom-in').addEventListener('click', () => scene?.zoom(1));
$('zoom-out').addEventListener('click', () => scene?.zoom(-1));
$('retry-package').addEventListener('click', () => void boot());
$('copy-view').addEventListener('click', async () => {
  persistRoute();
  try { await navigator.clipboard.writeText(location.href); announce('Comparison link copied.'); $('copy-view').textContent = 'Link copied'; }
  catch { announce('Copy the current address to keep this comparison view.'); $('copy-view').textContent = 'Use address bar'; }
  setTimeout(() => { $('copy-view').textContent = 'Copy view link'; }, 2200);
});
document.addEventListener('keydown', () => { document.documentElement.dataset.input = 'keyboard'; }, true);
document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, true);
window.addEventListener('popstate', () => { state = readRoute(); cameraNeedsReset = true; void paint(); });
window.addEventListener('pagehide', () => {
  const active = document.activeElement;
  returnFocus = active?.tagName === 'CANVAS' ? 'canvas' : active?.id || '';
  suspended = true; generation++; imageGeneration++; paintGeneration++; controller?.abort(); scene?.dispose(); scene = undefined; scenePromise = undefined; clearURLs();
});
window.addEventListener('pageshow', event => { if (event.persisted) { state = readRoute(); void boot(); } });
// Read-only evidence for the qualification runner; no acceptance or mutation API.
Object.defineProperty(window, 'spawnReference', { value: Object.freeze({
  getState() {
    return {
      status: packageFailure ? 'error' : $('review-main').dataset.ready === 'true' && !suspended ? 'ready' : 'loading',
      renderer: $('review-main').dataset.renderer === 'webgl' ? '3d' : 'proof',
      view: state.view, mode: state.mode,
      renderInputDigest: pkg?.renderInputDigest || null,
      cameraDigest: pkg?.cameraDigests[state.view] || null,
      browserInputDigest: browserInputs?.browserInputDigest || null,
      entrySourceVerified: Boolean(browserInputs?.files.has('file-reference.html')),
      hostDocumentVerified: false,
      productionApproved: false, installed: false,
      ...(failureMessage ? { error: failureMessage } : {}),
    };
  },
  getStats() {
    const evidence = scene?.getFrameEvidence();
    return {
      renderCount: evidence?.frameCount || 0,
      renderer: $('review-main').dataset.renderer === 'webgl' ? '3d' : 'proof',
      assetIds: evidence?.assetIds || [], instanceCount: evidence?.instances || 0,
      verifiedAssetIds: pkg ? [...pkg.assets.keys()] : [],
      canvasCount: $('reference-world').querySelectorAll('canvas').length,
      frame: evidence || null,
    };
  },
}), writable: false, configurable: false });
void boot();
