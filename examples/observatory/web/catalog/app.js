import { CATALOG_SHA256 } from './pins.js';
import { pinnedBytes, validateCatalog, inspectModelContainer } from './loader.js';
import { loadBlueprintUse } from './blueprint-use.js';

const $ = id => document.getElementById(id);
const MODEL_BASE = new URL('../assets/catalog-v1/', import.meta.url);
const titleNames = {
  PORT_IN_ReceiptAirlock: 'Receipt airlock', PORT_OUT_ReverseIris: 'Reverse-check dispatch',
  PORT_ECON_ThreeLedger: 'Three-ledger manifold', PORT_GOV_StewardCrown: 'Steward crown',
  ART_ExchangeBriefCapsule: 'Exchange brief capsule', ART_MethodCartridge: 'Method cartridge',
  PROP_ThreeStateStasisPod: 'Fork quarantine frame', PROP_FirewallEmitter: 'Firewall emitter',
  INT_StewardConsole: 'Human review console', INT_StageTrack_4Step: 'Four-stage track',
  PROP_BountyPylon: 'Declaration pylon', AGENT_Rig_Pack_3Bots: 'Probe · scanner · carrier',
  backroom_01_workshop: 'Workshop', backroom_02_commerce: 'Commerce terraces',
  backroom_03_cinema: 'Cinema & shot planning', backroom_04_research: 'Research rotunda',
  backroom_05_simulation: 'Simulation chamber', backroom_06_vault: 'Private vault',
  backroom_07_acoustic: 'Acoustic chamber', backroom_08_amphitheater: 'Seminar amphitheater',
  backroom_09_galley: 'Test galley', backroom_10_observatory: 'Cartographic observatory',
  backroom_11_arena: 'Tactical arena', native_CLIPS_00: 'CLIPS · output studio',
  native_VESPER_04: 'VESPER · storyboard workshop', native_RAVEL_12: 'RAVEL · research core',
  native_INDEX_09: 'INDEX · archive', native_LATCH_03: 'LATCH · delivery workshop',
  native_MOTH_07: 'MOTH · media archive', native_ECHO_19: 'ECHO · acoustic studio',
  native_AL1C3_00: 'AL1C3 · coordination workshop', native_CHAR_67: 'CHAR · editorial studio',
  native_CATGPT_00: 'CATGPT · simulation room', native_THE_BACKROOMS: 'The Backrooms · forum',
  launchpad_META_00: 'META · launchpad concept', launchpad_ANTHROPIC_00: 'ANTHROPIC · launchpad concept',
  launchpad_TTWO_00: 'TTWO · launchpad concept', derived_GRAIN_02_restoration: 'GRAIN · restoration workshop',
  derived_INT_StageTrack_3Step: 'Three-stage track', derived_INT_StageTrack_5Step: 'Five-stage track',
};
const groupNames = { ShellFamily: 'Room family', PrivateVariant: 'Private variant', HeroRoom: 'Native room concept',
  InstitutionalMonolith: 'Launchpad concept', ExchangePort: 'Exchange hardware', ProtocolArtifact: 'Protocol artifact',
  GovernanceProp: 'Stewardship hardware', InteriorUnit: 'Interior unit', WorkspaceProp: 'Workspace hardware', Agents: 'Mechanical rig pack' };
let catalog = null, assets = new Map(), current = null, selectedLod = 0, selectedView = 'iso';
let activeRequest = null, requestId = 0, viewer = null, bootPromise = null, viewFailure = false;
let downloadURL = null, proofURL = null, modelDoc = null, modelStatus = 'loading';
let proofRequest = null, proofId = 0, lifecycleId = 0, pageActive = true, initRequest = null, initId = 0;
let blueprintUse = null;
const number = value => new Intl.NumberFormat('en-US').format(value);

function el(tag, text, className) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; }
function name(asset) { return titleNames[asset.sourceAssetId] || asset.sourceAssetId; }
function category(asset) { return asset.derivedFrom ? 'Workflow derivative' : groupNames[asset.category] || asset.category; }
function announce(text) { $('catalog-announcement').textContent = text; }
function cancelProof() { proofId++; proofRequest?.abort(); proofRequest = null; }
function freeURLs() {
  cancelProof();
  if (downloadURL) URL.revokeObjectURL(downloadURL); downloadURL = null;
  if (proofURL) URL.revokeObjectURL(proofURL); proofURL = null;
  $('catalog-download').hidden = true; $('catalog-download').removeAttribute('href');
  $('catalog-proof').hidden = true; $('catalog-proof').removeAttribute('src');
}
function cancelLoad() {
  requestId++; activeRequest?.abort(); activeRequest = null;
  viewer?.clear(); freeURLs(); modelDoc = null;
}
function resetViewer() { lifecycleId++; const previous = viewer; viewer = null; bootPromise = null; previous?.dispose(); }
function rejectNavigation(message) {
  cancelLoad(); current = null; selectedLod = 0; selectedView = 'iso'; renderList();
  $('catalog-detail').replaceChildren(); $('catalog-title').textContent = 'Choose a model';
  $('catalog-model-name').textContent = 'Choose a model'; $('catalog-source-id').textContent = '';
  $('catalog-type').textContent = '40 authored candidates'; $('catalog-poster').hidden = true;
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === 'iso'));
  showError(new Error(message));
}
function showError(error, fatal = false) {
  $('catalog-loading').hidden = true; $('catalog-error').hidden = false;
  $('catalog-error-title').textContent = fatal ? 'The collection could not be verified.' : 'The model could not be verified.';
  $('catalog-error-message').textContent = error.message || 'The source is unavailable.';
  modelStatus = 'error'; $('catalog-inspector').setAttribute('aria-busy', 'false');
}

function matches(asset) {
  const query = $('catalog-query').value.toLowerCase().trim(), group = $('catalog-category').value;
  const groupMatch = group === 'all' || (group === 'rooms' && ['ShellFamily', 'PrivateVariant'].includes(asset.category) && !asset.derivedFrom)
    || (group === 'kits' && asset.tier === 'Tier1_Kit' && !asset.derivedFrom)
    || (group === 'native' && asset.category === 'HeroRoom')
    || (group === 'launchpads' && asset.category === 'InstitutionalMonolith')
    || (group === 'derivatives' && !!asset.derivedFrom);
  return groupMatch && `${name(asset)} ${asset.sourceAssetId} ${asset.category} ${asset.district} ${asset.designReason || ''}`.toLowerCase().includes(query);
}
function renderList() {
  if (!catalog) return;
  const focusedId = $('catalog-list').contains(document.activeElement) ? document.activeElement?.dataset.assetId : null;
  const list = $('catalog-list'), shown = catalog.assets.filter(matches); list.replaceChildren();
  for (const asset of shown) {
    const button = el('button'); button.type = 'button'; button.dataset.assetId = asset.sourceAssetId;
    button.setAttribute('aria-current', String(current?.sourceAssetId === asset.sourceAssetId));
    button.append(el('span', String(catalog.assets.indexOf(asset) + 1).padStart(2, '0'), 'catalog-item-number'));
    const text = el('span', name(asset), 'catalog-item-title'); text.append(el('span', category(asset), 'catalog-item-subtitle')); button.append(text);
    button.addEventListener('click', () => select(asset.sourceAssetId)); list.append(button);
  }
  $('catalog-result-count').textContent = `${shown.length} / ${catalog.assets.length} model candidates`;
  $('catalog-empty').hidden = shown.length !== 0;
  if (focusedId) [...list.children].find(button => button.dataset.assetId === focusedId)?.focus({ preventScroll: true });
}
function pairList(pairs) { const dl = el('dl'); for (const [key, val, cls] of pairs) { dl.append(el('dt', key), el('dd', val, cls)); } return dl; }
function renderDetails() {
  if (!current) return;
  const kitSockets = (modelDoc?.nodes || []).filter(node => node.name?.startsWith('Socket_'));
  const lod = current.lods[selectedLod], detail = $('catalog-detail'); detail.replaceChildren();
  $('catalog-title').textContent = name(current); $('catalog-model-name').textContent = name(current);
  $('catalog-source-id').textContent = current.sourceAssetId; $('catalog-type').textContent = category(current);
  $('catalog-lod').value = String(selectedLod);
  $('catalog-cutaway').disabled = !current.requiredStructures.includes('BlastShutter_Front');
  const geometry = el('section'); geometry.append(el('h3', 'Measured export'), pairList([
    ['Triangles', `${number(lod.triangles)} / ${number(lod.triangleBudget)} budget`],
    ['File size', `${number(lod.bytes)} bytes`], ['Source bounds', current.sourceFootprint.replaceAll('x', ' × ') + ' m'],
    ['Detail', `LOD ${selectedLod}`], ['Units', 'Metres · Y-up'], ['Room / stage anchors', String(current.anchors.length)], ['Kit sockets', modelDoc ? String(kitSockets.length) : 'Verifying…'],
  ])); detail.append(geometry);
  const role = el('section'); role.append(el('h3', 'Design & acceptance'), el('p', current.designReason || (current.derivedFrom
    ? 'An explicit derivative of the source model, with its own geometry and export identity.'
    : 'A procedural architectural interpretation of the retained source specification. Form and hardware describe proposed use.')),
    pairList([['Reference', current.sourceReference], ['Production', 'Review pending'], ['Installation', 'Unbound'], ['Materials', 'Stone · copper · SPAWN green'], ['Textures', 'Material factors; KTX2 pending']]));
  if (current.derivedFrom) role.append(el('p', `Derived from ${current.derivedFrom}.`)); detail.append(role);
  const uses = blueprintUse?.blueprints.filter(item => item.sourceAssetId === current.sourceAssetId || item.stageTrackSourceAssetId === current.sourceAssetId) || [];
  const nativeUses = blueprintUse?.nativeReferences.filter(item => item.sourceAssetId === current.sourceAssetId) || [];
  if (uses.length || nativeUses.length) {
    const usage = el('section'); usage.id = 'catalog-blueprint-use'; usage.append(el('h3', 'Proposed use in the world'));
    usage.append(el('p', `${uses.length} blueprint ${uses.length === 1 ? 'proposal' : 'proposals'}${nativeUses.length ? ` · ${nativeUses.length} native source reference` : ''}. Task-specific interior adaptation and installation remain separate.`));
    const list = el('ul');
    for (const item of uses) { const li = el('li'), link = el('a', `${item.blueprintId} · ${item.stageCount} stages`);
      link.href = `./atlas.html?node=${encodeURIComponent(`blueprint:${item.blueprintId}`)}&scale=definition`; li.append(link); list.append(li); }
    for (const item of nativeUses) { const li = el('li'), link = el('a', `${item.label} · native reference`);
      link.href = `./atlas.html?node=${encodeURIComponent(`native:${item.label}`)}&scale=definition`; li.append(link); list.append(li); }
    usage.append(list); detail.append(usage);
  }
  const attachments = el('section'); attachments.append(el('h3', 'Named attachments'));
  const list = el('ul'); for (const anchor of current.anchors) list.append(el('li', `${anchor.name} · ${anchor.position.map(x => Number(x.toFixed(3))).join(', ')} m`));
  for (const socket of kitSockets) list.append(el('li', `${socket.name} · ${(socket.translation || [0, 0, 0]).map(value => Number(value.toFixed(3))).join(', ')} m`));
  if (!current.anchors.length && !kitSockets.length) list.append(el('li', modelDoc ? 'No named attachment is present in this verified model.' : 'Verifying the exported attachment nodes…'));
  attachments.append(list); detail.append(attachments);
  const source = el('section'); source.append(el('h3', 'Exact exported source'), pairList([
    ['Identity', current.assetId, 'catalog-hash'], ['SHA-256', lod.sha256, 'catalog-hash'], ['Revision', 'catalog-v1'],
  ])); detail.append(source);
}
function updateURL(push = true) {
  const url = new URL(location.href); url.searchParams.set('asset', current.sourceAssetId);
  url.searchParams.set('lod', String(selectedLod)); url.searchParams.set('view', selectedView);
  if (push && url.href !== location.href) history.pushState(null, '', url); else history.replaceState(null, '', url);
}

async function buildViewer() {
  if (!pageActive) throw new DOMException('The page is inactive.', 'AbortError');
  if (viewer) return viewer;
  if (bootPromise) return bootPromise;
  const generation = lifecycleId;
  const task = (async () => {
    const [T, { GLTFLoader }, { OrbitControls }, { RoomEnvironment }] = await Promise.all([
      import('../vendor/three.module.js'), import('../vendor/GLTFLoader.js'), import('../vendor/OrbitControls.js'), import('../vendor/RoomEnvironment.js'),
    ]);
    if (!pageActive || generation !== lifecycleId) throw new DOMException('The view request expired.', 'AbortError');
    const host = $('catalog-world'), scene = new T.Scene(); scene.background = new T.Color('#17251e');
    let renderer, pmrem, environment, environmentScene, controls, observer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
      host.replaceChildren(renderer.domElement);
      pmrem = new T.PMREMGenerator(renderer); environmentScene = new RoomEnvironment();
      environment = pmrem.fromScene(environmentScene, 0.04); scene.environment = environment.texture; scene.environmentIntensity = 0.7;
      environmentScene.dispose(); environmentScene = null; pmrem.dispose(); pmrem = null;
      scene.add(new T.HemisphereLight(0xf0fae8, 0x344c3d, 2));
      const key = new T.DirectionalLight(0xfff1d9, 3.3); key.position.set(-8, 12, 10); scene.add(key);
      const fill = new T.DirectionalLight(0xcde8ec, 1.6); fill.position.set(10, 7, -6); scene.add(fill);
      const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 500);
      controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = false; controls.enablePan = false;
      controls.minZoom = 0.35; controls.maxZoom = 8; controls.maxPolarAngle = Math.PI * 0.49;
      let object = null, floor = null, span = 10, center = new T.Vector3(), frame = 0, disposed = false, renders = 0;
      const draw = () => { frame = 0; if (!disposed && !document.hidden) { renderer.render(scene, camera); renders++; } };
      const render = () => { if (!disposed && !frame) frame = requestAnimationFrame(draw); };
      const disposeObject = obj => { const geometries = new Set(), materials = new Set(); obj?.traverse(x => { if (x.geometry) geometries.add(x.geometry); for (const m of Array.isArray(x.material) ? x.material : x.material ? [x.material] : []) materials.add(m); }); for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); };
      const size = () => { const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), aspect = w / h;
        renderer.setSize(w, h, false); const half = span * 0.72; camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix(); render(); };
      const setView = value => {
        const directions = { iso: [1.1, 0.85, 1.25], front: [0, 0.15, 1.8], right: [1.8, 0.15, 0], back: [0, 0.15, -1.8], top: [0, 2, 0.001] };
        const d = new T.Vector3(...directions[value]); camera.position.copy(center).addScaledVector(d, span); camera.zoom = 1;
        controls.target.copy(center); camera.lookAt(center); controls.update(); size();
      };
      const clear = () => { if (object) { scene.remove(object); disposeObject(object); object = null; } if (floor) { scene.remove(floor); disposeObject(floor); floor = null; } render(); };
      const presentation = () => { object?.traverse(node => { if (node.name === 'BlastShutter_Front') node.visible = !$('catalog-cutaway').checked;
        if (node.isMesh) for (const m of Array.isArray(node.material) ? node.material : [node.material]) m.wireframe = $('catalog-wireframe').checked;
      }); render(); };
      const loader = new GLTFLoader();
      controls.addEventListener('change', render); observer = new ResizeObserver(size); observer.observe(host);
      const visibility = () => { if (!document.hidden) render(); }; document.addEventListener('visibilitychange', visibility);
      const contextLost = event => { event.preventDefault(); if (disposed) return; viewFailure = true; modelStatus = 'graphics-unavailable'; dispose(); resetViewer();
        $('catalog-mode').textContent = 'Proof / measurements'; $('catalog-render-note').textContent = 'Graphics unavailable · exact model data retained';
        if (current) showProof(current, activeRequest?.signal).catch(() => {});
      };
      renderer.domElement.addEventListener('webglcontextlost', contextLost);
      function dispose() { if (disposed) return; disposed = true; cancelAnimationFrame(frame); observer?.disconnect(); controls?.dispose();
        document.removeEventListener('visibilitychange', visibility); renderer.domElement.removeEventListener('webglcontextlost', contextLost);
        clear(); environment?.dispose(); renderer.renderLists.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); }
      size();
      return { clear, setView, presentation, dispose, get disposed() { return disposed; }, zoom(factor) { if (disposed) return; camera.zoom = Math.max(.35, Math.min(8, camera.zoom * factor)); camera.updateProjectionMatrix(); render(); },
        async parse(bytes) { if (disposed) throw new Error('The graphics view is unavailable.');
          const parsed = (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
          if (disposed) { disposeObject(parsed); throw new Error('The graphics view is unavailable.'); } return parsed; },
        discard: disposeObject,
        mount(next) { if (disposed) { disposeObject(next); throw new Error('The graphics view is unavailable.'); } clear(); object = next; object.traverse(node => { if (node.name === 'Colliders_Raycast' || node.userData.exclude_from_visual_render) node.visible = false; }); scene.add(object);
          const bounds = new T.Box3().setFromObject(object), dimensions = bounds.getSize(new T.Vector3()); center = bounds.getCenter(new T.Vector3());
          span = Math.max(dimensions.x / Math.max(0.65, host.clientWidth / Math.max(host.clientHeight, 1)), dimensions.y * 1.18, dimensions.z, 0.20) * 1.18;
          floor = new T.Mesh(new T.PlaneGeometry(Math.max(dimensions.x, dimensions.z) * 1.6, Math.max(dimensions.x, dimensions.z) * 1.6), new T.MeshStandardMaterial({ color: 0x22372b, roughness: .9, metalness: 0 }));
          floor.rotation.x = -Math.PI / 2; floor.position.set(center.x, bounds.min.y - 0.006, center.z); scene.add(floor); presentation(); setView(selectedView);
        }, diagnostics() {
          const nodes = []; object?.traverse(node => nodes.push(node));
          const mountedRoot = nodes.find(node => node.userData.source_asset_id);
          const visible = node => { for (let parent = node; parent; parent = parent.parent) if (!parent.visible) return false; return true; };
          const gl = renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
          return { renders, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
            drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, zoom: camera.zoom,
            modelRoot: mountedRoot?.name || null, mountedSourceAssetId: mountedRoot?.userData.source_asset_id || null,
            mountedLod: mountedRoot?.userData.lod ?? null, mountedNodeNames: nodes.map(node => node.name).filter(Boolean),
            visibleColliders: nodes.filter(node => (node.name === 'Colliders_Raycast' || node.userData.exclude_from_visual_render) && visible(node)).length,
            visibleShutters: nodes.filter(node => node.name === 'BlastShutter_Front' && visible(node)).length,
            wireframe: nodes.filter(node => node.isMesh).every(node => (Array.isArray(node.material) ? node.material : [node.material]).every(material => material.wireframe)),
            renderer: gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER) };
        },
      };
    } catch (error) { observer?.disconnect(); controls?.dispose(); environmentScene?.dispose(); pmrem?.dispose(); environment?.dispose(); renderer?.dispose(); renderer?.forceContextLoss(); renderer?.domElement.remove(); throw error; }
  })();
  bootPromise = task;
  try { const engine = await task;
    if (!pageActive || generation !== lifecycleId) { engine.dispose(); throw new DOMException('The view request expired.', 'AbortError'); }
    viewer = engine; return engine;
  } finally { if (bootPromise === task) bootPromise = null; }
}

async function showProof(asset, signal) {
  cancelProof(); const proofToken = proofId, id = requestId;
  const controller = new AbortController(); proofRequest = controller;
  if (signal?.aborted || !pageActive) { controller.abort(); return; }
  const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  if (proofURL) URL.revokeObjectURL(proofURL); proofURL = null;
  $('catalog-proof').hidden = true; $('catalog-proof').removeAttribute('src');
  $('catalog-poster').hidden = false;
  $('catalog-proof-note').textContent = 'Verifying the retained model render…';
  const proof = (asset.proofs || []).find(x => x.view === (selectedView === 'iso' ? 'hero' : selectedView)) || asset.proofs?.find(x => x.view === 'hero');
  try {
    if (!proof) { $('catalog-proof-note').textContent = '3D graphics are unavailable. Exact model measurements, source hashes and downloads remain accessible.'; return; }
    const bytes = await pinnedBytes(new URL(proof.path, MODEL_BASE), { ...proof, limit: 8 * 1024 * 1024, mime: /^image\/png\b/i, signal: controller.signal });
    if (id !== requestId || proofToken !== proofId || controller.signal.aborted || !pageActive) return;
    if (proofURL) URL.revokeObjectURL(proofURL); proofURL = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    $('catalog-proof').src = proofURL; $('catalog-proof').alt = `${name(asset)} — ${proof.view} orthographic render of the exported detailed model.`; $('catalog-proof').hidden = false;
    $('catalog-proof-note').textContent = 'Retained render of the exported detailed model. Measurements below describe the selected detail level.';
  } catch (error) { if (error.name !== 'AbortError' && id === requestId && proofToken === proofId) $('catalog-proof-note').textContent = 'The proof image could not be verified. Exact model measurements and downloads remain accessible.'; }
  finally { signal?.removeEventListener('abort', abort); if (proofRequest === controller) proofRequest = null; }
}

async function select(id, { push = true, preserveLod = true } = {}) {
  if (!assets.has(id)) { rejectNavigation('This model identity is not present in the pinned collection. Choose a model from the list.'); return; }
  current = assets.get(id); if (!preserveLod) selectedLod = 0;
  const token = ++requestId; activeRequest?.abort(); activeRequest = new AbortController(); const signal = activeRequest.signal;
  viewer?.clear(); freeURLs(); modelDoc = null; modelStatus = 'loading';
  $('catalog-error').hidden = true; $('catalog-loading').hidden = false; $('catalog-poster').hidden = true;
  $('catalog-inspector').setAttribute('aria-busy', 'true'); renderList(); renderDetails(); updateURL(push);
  const asset = current, lod = asset.lods[selectedLod];
  try {
    const bytes = await pinnedBytes(new URL(lod.path, MODEL_BASE), { ...lod, limit: 16 * 1024 * 1024, mime: /^model\/gltf-binary\b/i, signal });
    if (token !== requestId) return; modelDoc = inspectModelContainer(bytes, asset, lod); renderDetails();
    downloadURL = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
    $('catalog-download').href = downloadURL; $('catalog-download').download = `${asset.sourceAssetId}-lod${lod.level}.glb`; $('catalog-download').hidden = false;
    const proofOnly = new URL(location.href).searchParams.get('mode') === 'proof';
    if (!proofOnly && !viewFailure) {
      try { const engine = await buildViewer(); if (token !== requestId || !pageActive) return;
        const scene = await engine.parse(bytes);
        if (token !== requestId || !pageActive) { engine.discard(scene); return; }
        if (engine !== viewer || engine.disposed) { engine.discard(scene); throw new Error('The graphics view is unavailable.'); } engine.mount(scene);
        $('catalog-mode').textContent = 'Exported GLB'; $('catalog-render-note').textContent = `Authored candidate · LOD ${selectedLod} · ${number(lod.triangles)} triangles`;
        modelStatus = 'ready';
      } catch (error) { if (token !== requestId || !pageActive || error.name === 'AbortError') return; resetViewer(); viewFailure = true; modelStatus = 'graphics-unavailable';
        $('catalog-mode').textContent = 'Proof / measurements'; $('catalog-render-note').textContent = 'Graphics unavailable · exact model data retained'; await showProof(asset, signal); }
    } else { modelStatus = 'proof'; $('catalog-mode').textContent = 'Proof / measurements'; await showProof(asset, signal); }
    if (token !== requestId) return; $('catalog-loading').hidden = true; $('catalog-inspector').setAttribute('aria-busy', 'false');
    announce(`${name(asset)}, detail level ${selectedLod}, ${lod.triangles} triangles. Authored candidate; production review pending.`);
  } catch (error) { if (error.name !== 'AbortError' && token === requestId) showError(error); }
}

async function initialize() {
  const token = ++initId; initRequest?.abort(); initRequest = new AbortController();
  $('catalog-error').hidden = true; $('catalog-loading').hidden = false;
  try {
    const [bytes, usage] = await Promise.all([
      pinnedBytes(new URL('catalog.json', MODEL_BASE), { sha256: CATALOG_SHA256, limit: 2 * 1024 * 1024, mime: /^application\/json\b/i, signal: initRequest.signal }),
      loadBlueprintUse({ signal: initRequest.signal }),
    ]);
    if (token !== initId || !pageActive) return;
    catalog = validateCatalog(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    assets = new Map(catalog.assets.map(asset => [asset.sourceAssetId, asset]));
    if (usage.blueprints.some(item => !assets.has(item.sourceAssetId) || !assets.has(item.stageTrackSourceAssetId))
        || usage.nativeReferences.some(item => !assets.has(item.sourceAssetId))) throw new Error('The proposed use mapping names an unavailable model candidate.');
    blueprintUse = usage;
    $('catalog-total').textContent = String(catalog.assets.length); $('catalog-source-total').textContent = String(catalog.sourceCount);
    $('catalog-derivative-total').textContent = `+ ${catalog.derivativeCount} workflow derivatives`; $('catalog-lod-total').textContent = String(catalog.assets.reduce((n, a) => n + a.lods.length, 0));
    renderList(); restore(false);
  } catch (error) { if (token === initId && pageActive && error.name !== 'AbortError') showError(error, true); }
}
function restore(push) {
  const params = new URL(location.href).searchParams;
  const lod = params.get('lod') ?? '0', view = params.get('view') ?? 'iso';
  if (!['0', '1', '2'].includes(lod) || !['iso', 'front', 'right', 'back', 'top'].includes(view)) { rejectNavigation('This saved model view has unsupported settings. Choose a model from the list.'); return; }
  selectedLod = Number(lod); selectedView = view;
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
  select(params.get('asset') || 'derived_GRAIN_02_restoration', { push });
}
$('catalog-search').addEventListener('submit', event => { event.preventDefault(); renderList(); });
$('catalog-query').addEventListener('input', renderList); $('catalog-category').addEventListener('change', renderList);
$('catalog-list').addEventListener('keydown', event => {
  const buttons = [...$('catalog-list').querySelectorAll('button')], i = buttons.indexOf(document.activeElement); if (i < 0) return;
  const n = event.key === 'ArrowDown' ? Math.min(i + 1, buttons.length - 1) : event.key === 'ArrowUp' ? Math.max(0, i - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null;
  if (n !== null) { event.preventDefault(); buttons[n].focus(); buttons[n].scrollIntoView({ block: 'nearest' }); }
});
$('catalog-lod').addEventListener('change', () => { if (current) { selectedLod = Number($('catalog-lod').value); select(current.sourceAssetId); } });
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => { selectedView = b.dataset.view;
  for (const other of document.querySelectorAll('[data-view]')) other.setAttribute('aria-pressed', String(other === b));
  viewer?.setView(selectedView); if (current) { updateURL(); if (!viewer) showProof(current, activeRequest?.signal); }
});
$('catalog-cutaway').addEventListener('change', () => viewer?.presentation()); $('catalog-wireframe').addEventListener('change', () => viewer?.presentation());
$('catalog-zoom-in').addEventListener('click', () => viewer?.zoom(1.25)); $('catalog-zoom-out').addEventListener('click', () => viewer?.zoom(.8));
$('catalog-retry').addEventListener('click', () => { if (catalog) { viewFailure = false; resetViewer(); select(current?.sourceAssetId || 'derived_GRAIN_02_restoration', { push: false }); } else initialize(); });
addEventListener('popstate', () => { if (catalog) restore(false); });
addEventListener('pagehide', () => { pageActive = false; initId++; initRequest?.abort(); cancelLoad(); resetViewer(); });
addEventListener('pageshow', event => { pageActive = true; if (event.persisted) { if (catalog) restore(false); else initialize(); } });
// Read-only diagnostics expose actual rendered state for qualification; no domain actions.
globalThis.__observatoryCatalog = Object.freeze({ getState: () => ({ status: modelStatus, sourceAssetId: current?.sourceAssetId || null,
  lod: selectedLod, view: selectedView, catalogAssets: catalog?.assets.length || 0, verifiedRoot: modelDoc?.nodes?.find(n => n.name === current?.rootNode)?.name || null,
  declaredTriangles: current?.lods[selectedLod]?.triangles || null, graphics: viewer?.diagnostics() || null,
  modelNodeNames: modelDoc?.nodes?.map(n => n.name).filter(Boolean) || [], productionApproved: false, installed: false }) });
initialize();
