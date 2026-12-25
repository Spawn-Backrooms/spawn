// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const GREEN = 0x4cffa9;
const COPPER = 0xbc875d;
const UP = new THREE.Vector3(0, 1, 0);
const ISO = new THREE.Vector3(0.88, 1.17, 1.28).normalize();
const clamp = THREE.MathUtils.clamp;

/**
 * Proposed catalogue envelopes, not installed architecture or observed activity.
 * The scene reads only a frozen catalogue projection and never creates domain
 * records. Filtering changes visibility; source-keyed anchors never move.
 * Camera navigation is immediate. Rendering occurs only after an actual change.
 */
export function createAtlasScene(options = {}) {
  let cleanup = () => {};
  try { return buildAtlasScene(options, next => { cleanup = next; }); }
  catch (error) {
    try { cleanup(); } catch { /* Preserve the actual initialization failure. */ }
    throw error;
  }
}

function buildAtlasScene({
  container, projection, onSelect = () => {}, onCameraChange = () => {}, onError = () => {},
} = {}, registerCleanup) {
  if (!container || typeof container.appendChild !== 'function') throw new Error('ATLAS_CONTAINER');
  if (!Array.isArray(projection?.nodes) || !Array.isArray(projection?.requests) ||
      projection.nodes.length > 500 || projection.requests.length > 5000) throw new Error('ATLAS_SCENE_PROJECTION');

  const nodes = new Map();
  for (const node of projection.nodes) {
    if (!node || typeof node.id !== 'string' || nodes.has(node.id) ||
        !['blueprint', 'native-reference'].includes(node.kind) ||
        !Array.isArray(node.position) || node.position.length !== 3 ||
        !node.position.every(value => Number.isFinite(value) && Math.abs(value) < 10000)) throw new Error('ATLAS_SCENE_IDENTITY');
    nodes.set(node.id, node);
  }
  const requests = new Map();
  for (const request of projection.requests) {
    if (!request || typeof request.id !== 'string' || requests.has(request.id) ||
        !nodes.has(request.sourceId) || !nodes.has(request.targetId)) throw new Error('ATLAS_SCENE_REQUEST');
    requests.set(request.id, request);
  }
  const groups = new Map();
  for (const node of nodes.values()) {
    if (!groups.has(node.groupId)) groups.set(node.groupId, []);
    groups.get(node.groupId).push(node.id);
  }
  const groupRecords = new Map((projection.groups || []).map(group => [group.id, group]));
  const nodeIds = [...nodes.keys()];
  const geometries = new Set(), materials = new Set(), batches = [], routes = new Map();
  const listeners = [];
  const localMatrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion(), scaleVector = new THREE.Vector3(), positionVector = new THREE.Vector3();
  const projected = new THREE.Vector3(), raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const pointers = new Set();
  let renderer = null, controls = null, observer = null, canvas = null;
  let disposed = false, contextLost = false, frame = 0, resizeFallback = false;
  let width = 1, height = 1, frustumHeight = 300, hasFitted = false;
  let selectedId = null, hoveredId = null, visibleIds = new Set(nodeIds);
  let currentView = 'isometric', attention = { kind: 'world', id: null }, focusedIds = nodeIds;
  let pointerDown = null, lastHover = 0, renderCount = 0, lastRenderMs = 0;
  let routeSignature = '', notifyRequired = true;
  let scene = null, camera = null, hitBatch = null;

  // Register cleanup before constructing controls, geometry or listeners so a
  // failed renderer initialization cannot leave an orphaned canvas/context.
  registerCleanup(dispose);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  canvas = renderer.domElement;
  canvas.className = 'atlas-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.tabIndex = -1;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab;';
  container.appendChild(canvas);
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = false;
  const gl = renderer.getContext();
  const readGL = key => { try { return gl.getParameter(key); } catch { return null; } };
  let debug = null;
  try { debug = gl.getExtension('WEBGL_debug_renderer_info'); } catch { /* Optional. */ }
  const webgl = Object.freeze({
    version: readGL(gl.VERSION), renderer: readGL(gl.RENDERER), vendor: readGL(gl.VENDOR),
    unmaskedRenderer: debug ? readGL(debug.UNMASKED_RENDERER_WEBGL) : null,
    unmaskedVendor: debug ? readGL(debug.UNMASKED_VENDOR_WEBGL) : null,
  });

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1512);
  camera = new THREE.OrthographicCamera(-150, 150, 150, -150, 0.1, 10000);
  camera.position.copy(ISO).multiplyScalar(650);
  camera.lookAt(0, 0, 0);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.enablePan = true;
  controls.autoRotate = false;
  controls.rotateSpeed = 0.50;
  controls.panSpeed = 0.80;
  controls.zoomSpeed = 0.85;
  controls.minZoom = 0.30;
  controls.maxZoom = 30;
  controls.minPolarAngle = 0.025;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.screenSpacePanning = true;
  controls.update();
  scene.add(new THREE.HemisphereLight(0xf1f5e8, 0x253d31, 2.0));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
  sun.position.set(-100, 180, 140); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb8d4c7, 1.15);
  fill.position.set(150, 80, -150); scene.add(fill);

  const geometry = value => { geometries.add(value); return value; };
  const material = value => { materials.add(value); return value; };
  const stone = material(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 }));
  const copper = material(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.46, metalness: 0.50 }));
  const accent = material(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const arrowMaterial = material(new THREE.MeshBasicMaterial({ color: COPPER, toneMapped: false }));
  const hitMaterial = material(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 }));
  const unitBox = geometry(new THREE.BoxGeometry(1, 1, 1));
  const cylinder = geometry(new THREE.CylinderGeometry(1, 1, 1, 16));
  const ring = geometry(new THREE.TorusGeometry(1, 0.10, 6, 24));
  const cone = geometry(new THREE.ConeGeometry(0.40, 1.35, 6));
  const baseColors = {
    slab: new THREE.Color(0x52645b), deck: new THREE.Color(0x96a18f), wall: new THREE.Color(0xa6b09f),
    copper: new THREE.Color(COPPER), dark: new THREE.Color(0x4a6154), selection: new THREE.Color(GREEN),
    hover: new THREE.Color(0xe5bd94), reference: new THREE.Color(0x8d9a88),
  };
  const blueprintNodes = [...nodes.values()].filter(node => node.kind === 'blueprint');
  const nativeNodes = [...nodes.values()].filter(node => node.kind === 'native-reference');

  function addBatch(nodeSet, meshGeometry, meshMaterial, parts, { color = 'wall', mutable = false, attach = true } = {}) {
    const instances = nodeSet.flatMap(node => parts.map(part => ({ node, part })));
    if (!instances.length) return null;
    const mesh = new THREE.InstancedMesh(meshGeometry, meshMaterial, instances.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = `proposed-atlas:${color}:${batches.length}`;
    const batch = { mesh, instances, color, mutable, attach };
    batches.push(batch);
    if (attach) scene.add(mesh);
    for (let index = 0; index < instances.length; index++) {
      setInstance(batch, index);
      mesh.setColorAt(index, baseColors[color]);
    }
    if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    return batch;
  }
  function setInstance(batch, index) {
    const { node, part } = batch.instances[index];
    positionVector.fromArray(node.position).add(new THREE.Vector3(...(part.position || [0, 0, 0])));
    quaternion.setFromEuler(new THREE.Euler(...(part.rotation || [0, 0, 0])));
    scaleVector.fromArray(visibleIds.has(node.id) ? part.scale : [0, 0, 0]);
    localMatrix.compose(positionVector, quaternion, scaleVector);
    batch.mesh.setMatrixAt(index, localMatrix);
  }

  // One consistent envelope avoids inventing production family bindings. These
  // open, empty forms are navigation stand-ins; workflow stages stay in source.
  addBatch(blueprintNodes, unitBox, stone, [{ scale: [6.5, 0.46, 5.5], position: [0, -0.18, 0] }], { color: 'slab' });
  addBatch(blueprintNodes, unitBox, stone, [{ scale: [6.2, 0.14, 5.2], position: [0, 0.12, 0] }], { color: 'deck' });
  addBatch(blueprintNodes, unitBox, stone, [
    { scale: [6.2, 1.80, 0.20], position: [0, 1.07, -2.5] },
    { scale: [0.20, 1.05, 2.9], position: [-3, 0.70, -1.05] },
  ]);
  addBatch(blueprintNodes, unitBox, copper, [
    { scale: [6.35, 0.12, 0.25], position: [0, 2.04, -2.5] },
    { scale: [0.25, 0.12, 3.02], position: [-3, 1.29, -1.05] },
    { scale: [0.12, 1.80, 0.25], position: [2.96, 1.07, -2.5] },
  ], { color: 'copper' });
  addBatch(blueprintNodes, unitBox, stone, [{ scale: [1.65, 0.42, 1.05], position: [0.48, 0.43, 0.10] }], { color: 'reference' });
  addBatch(blueprintNodes, unitBox, accent, [
    { scale: [6.32, 0.06, 0.07], position: [0, 0.22, 2.64] },
    { scale: [6.32, 0.06, 0.07], position: [0, 0.22, -2.64] },
    { scale: [0.07, 0.06, 5.35], position: [-3.16, 0.22, 0] },
    { scale: [0.07, 0.06, 5.35], position: [3.16, 0.22, 0] },
  ], { color: 'copper', mutable: true });
  // Native targets remain reference beacons, visibly different from envelopes.
  addBatch(nativeNodes, cylinder, stone, [{ scale: [2.4, 0.48, 2.4], position: [0, -0.08, 0] }], { color: 'slab' });
  addBatch(nativeNodes, cylinder, stone, [{ scale: [2.17, 0.13, 2.17], position: [0, 0.22, 0] }], { color: 'deck' });
  addBatch(nativeNodes, cylinder, copper, [{ scale: [0.15, 1.8, 0.15], position: [0, 1.16, 0] }], { color: 'copper' });
  addBatch(nativeNodes, ring, copper, [{ scale: [1.3, 1.3, 1.3], position: [0, 2.25, 0] }], { color: 'copper' });
  addBatch(nativeNodes, ring, accent, [{ scale: [2.19, 2.19, 2.19], position: [0, 0.33, 0], rotation: [Math.PI / 2, 0, 0] }], { color: 'copper', mutable: true });
  // Picking volumes are not drawn. They preserve the typed identity even when
  // several envelope parts share a render batch or a native label is similar.
  hitBatch = addBatch([...nodes.values()], unitBox, hitMaterial,
    [{ scale: [6.6, 4.1, 5.6], position: [0, 1.4, 0] }], { color: 'wall', attach: false });

  // Lane assignments use the complete declaration cohort, so filtering never
  // swaps reciprocal paths. Each direction retains its own exact request ID.
  const pairRequests = new Map(), lanes = new Map();
  for (const request of requests.values()) {
    const pair = JSON.stringify([request.sourceId, request.targetId].sort());
    if (!pairRequests.has(pair)) pairRequests.set(pair, []);
    pairRequests.get(pair).push(request.id);
  }
  for (const ids of pairRequests.values()) {
    ids.sort();
    ids.forEach((id, index) => lanes.set(id, (index - (ids.length - 1) / 2) * 5.4));
  }

  function invalidate() {
    if (disposed || contextLost || frame || document.hidden || container.hidden) return;
    frame = requestAnimationFrame(render);
  }
  function setFrustum() {
    const half = frustumHeight / 2, aspect = width / height;
    camera.left = -half * aspect; camera.right = half * aspect;
    camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix();
  }
  function boundsFor(ids) {
    const bounds = new THREE.Box3();
    for (const id of ids) {
      const node = nodes.get(id); if (!node) continue;
      const [x, y, z] = node.position;
      bounds.expandByPoint(new THREE.Vector3(x - 3.8, y - 0.6, z - 3.3));
      bounds.expandByPoint(new THREE.Vector3(x + 3.8, y + 4.1, z + 3.9));
    }
    return bounds.isEmpty() ? null : bounds;
  }
  function fit(ids, direction = null) {
    const bounds = boundsFor(ids); if (!bounds || disposed) return false;
    const target = bounds.getCenter(new THREE.Vector3());
    const away = direction || (currentView === 'top' ? new THREE.Vector3(0, 1, 0.0001).normalize() : ISO);
    const right = new THREE.Vector3().crossVectors(UP, away).normalize();
    const up = new THREE.Vector3().crossVectors(away, right).normalize();
    let extentX = 0, extentY = 0;
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      const relative = new THREE.Vector3(x, y, z).sub(target);
      extentX = Math.max(extentX, Math.abs(relative.dot(right)));
      extentY = Math.max(extentY, Math.abs(relative.dot(up)));
    }
    const margin = attention.kind === 'node' ? 1.75 : 1.16;
    frustumHeight = Math.max(10, Math.max(extentY * 2, extentX * 2 / (width / height)) * margin);
    const distance = Math.max(160, bounds.getSize(new THREE.Vector3()).length() * 2);
    camera.position.copy(target).addScaledVector(away, distance);
    controls.target.copy(target); camera.zoom = 1;
    controls.enableRotate = currentView !== 'top'; setFrustum(); controls.update();
    hasFitted = true; notifyRequired = true; invalidate(); return true;
  }
  function notifyCamera() {
    if (!notifyRequired) return;
    notifyRequired = false;
    onCameraChange({
      view: currentView, attention: { ...attention }, position: camera.position.toArray(),
      target: controls.target.toArray(), zoom: camera.zoom, width, height,
      screenPositions: getScreenPositions(), groupPositions: getGroupScreenPositions(),
    });
  }
  function render() {
    frame = 0;
    if (disposed || contextLost || document.hidden || container.hidden) return;
    const worldPerPixel = frustumHeight / (camera.zoom * height);
    for (const route of routes.values()) {
      const arrowScale = clamp(worldPerPixel * 7 / 1.35, 1, 3);
      route.arrow.scale.setScalar(arrowScale);
      route.arrow.position.copy(route.end).addScaledVector(route.tangent, -0.675 * arrowScale);
    }
    const started = performance.now(); renderer.render(scene, camera);
    lastRenderMs = performance.now() - started; renderCount++;
    notifyCamera();
  }
  function updateAppearance({ visibility = false } = {}) {
    for (const batch of batches) {
      for (let index = 0; index < batch.instances.length; index++) {
        const { node } = batch.instances[index];
        if (visibility) setInstance(batch, index);
        if (batch.mutable) batch.mesh.setColorAt(index,
          node.id === selectedId ? baseColors.selection : node.id === hoveredId ? baseColors.hover : baseColors[batch.color]);
      }
      if (visibility) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        // InstancedMesh caches raycast bounds independently of its matrix upload.
        // A node restored after filtering must regain its complete pick volume.
        batch.mesh.boundingSphere = null;
        batch.mesh.boundingBox = null;
      }
      if (batch.mutable && batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    }
    for (const route of routes.values()) route.group.visible = visibleIds.has(route.sourceId) && visibleIds.has(route.targetId);
    notifyRequired = true; invalidate();
  }
  function clearRoutes() {
    for (const route of routes.values()) {
      route.group.removeFromParent(); route.geometry.dispose(); geometries.delete(route.geometry);
      route.material.dispose(); materials.delete(route.material);
    }
    routes.clear();
  }
  function boundaryPoint(node, direction) {
    const halfX = node.kind === 'native-reference' ? 2.8 : 3.6;
    const halfZ = node.kind === 'native-reference' ? 2.8 : 3.1;
    const reach = Math.min(Math.abs(direction.x) > 1e-8 ? halfX / Math.abs(direction.x) : Infinity,
      Math.abs(direction.z) > 1e-8 ? halfZ / Math.abs(direction.z) : Infinity) + 1.2;
    return new THREE.Vector3(...node.position).add(new THREE.Vector3(0, 0.64, 0)).addScaledVector(direction, reach);
  }
  function updateRoutes(ids) {
    const exactIds = [...new Set(ids)].filter(id => requests.has(id)).sort();
    const signature = JSON.stringify(exactIds);
    if (signature === routeSignature) return;
    routeSignature = signature; clearRoutes();
    for (const id of exactIds) {
      const request = requests.get(id), source = nodes.get(request.sourceId), target = nodes.get(request.targetId);
      const sourcePosition = new THREE.Vector3(...source.position), targetPosition = new THREE.Vector3(...target.position);
      const delta = targetPosition.clone().sub(sourcePosition); delta.y = 0;
      let curve;
      if (delta.lengthSq() < 1e-8) {
        const start = sourcePosition.clone().add(new THREE.Vector3(4.8, 0.7, 0));
        const end = targetPosition.clone().add(new THREE.Vector3(-4.8, 0.7, 0));
        curve = new THREE.CubicBezierCurve3(start, start.clone().add(new THREE.Vector3(5, 7, -8)),
          end.clone().add(new THREE.Vector3(-5, 7, -8)), end);
      } else {
        const horizontalDistance = delta.length(); delta.normalize();
        const start = boundaryPoint(source, delta), end = boundaryPoint(target, delta.clone().negate());
        const canonicalDirection = request.sourceId < request.targetId ? delta : delta.clone().negate();
        const perpendicular = new THREE.Vector3(-canonicalDirection.z, 0, canonicalDirection.x);
        const middle = start.clone().lerp(end, 0.5).addScaledVector(perpendicular, lanes.get(id) || 0);
        middle.y += clamp(horizontalDistance * 0.10, 2.2, 16);
        curve = new THREE.QuadraticBezierCurve3(start, middle, end);
      }
      const routeGeometry = geometry(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)));
      const routeMaterial = material(new THREE.LineBasicMaterial({ color: COPPER, transparent: true, opacity: 0.92, toneMapped: false }));
      const arrow = new THREE.Mesh(cone, arrowMaterial);
      arrow.quaternion.setFromUnitVectors(UP, curve.getTangent(1).normalize());
      const group = new THREE.Group(); group.name = `declared-atlas-request:${id}`;
      group.userData.requestId = id;
      group.add(new THREE.Line(routeGeometry, routeMaterial)); group.add(arrow);
      scene.add(group);
      routes.set(id, { group, geometry: routeGeometry, material: routeMaterial, arrow,
        end: curve.getPoint(1), tangent: curve.getTangent(1).normalize(), sourceId: request.sourceId, targetId: request.targetId });
    }
  }
  function update({ selectedId: nextSelected = null, visibleIds: nextVisible, requestIds } = {}) {
    if (disposed) return false;
    selectedId = nodes.has(nextSelected) ? nextSelected : null;
    visibleIds = nextVisible === undefined ? new Set(nodeIds) : new Set([...nextVisible].filter(id => nodes.has(id)));
    const selectedRequests = requestIds === undefined
      ? [...requests.values()].filter(request => request.sourceId === selectedId || request.targetId === selectedId).map(request => request.id)
      : [...requestIds];
    updateRoutes(selectedRequests); updateAppearance({ visibility: true });
    return true;
  }
  function focusNode(id) {
    if (disposed || !nodes.has(id)) return false;
    attention = { kind: 'node', id }; focusedIds = [id];
    return fit(focusedIds);
  }
  function focusGroup(id) {
    if (disposed || !groups.has(id)) return false;
    attention = { kind: 'group', id }; focusedIds = groups.get(id);
    return fit(focusedIds);
  }
  function overview() {
    if (disposed) return false;
    attention = { kind: 'world', id: null }; focusedIds = nodeIds;
    return fit(focusedIds);
  }
  function setView(view) {
    if (disposed || !['top', 'isometric'].includes(view)) return false;
    currentView = view; return fit(focusedIds);
  }
  function zoom(factor) {
    if (disposed || !Number.isFinite(factor) || factor <= 0) return false;
    // Match the diagram: a factor above one moves closer to the same anchors.
    camera.zoom = clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix(); notifyRequired = true; invalidate(); return true;
  }
  function project(position, visible = true) {
    projected.fromArray(position).project(camera);
    return { x: (projected.x * 0.5 + 0.5) * width, y: (-projected.y * 0.5 + 0.5) * height,
      visible: Boolean(visible && projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1) };
  }
  function getScreenPositions() {
    if (disposed || !camera) return [];
    camera.updateMatrixWorld();
    return [...nodes.values()].map(node => ({
      id: node.id, kind: node.kind, groupId: node.groupId, label: node.label,
      selected: node.id === selectedId, filtered: !visibleIds.has(node.id),
      ...project([node.position[0], node.position[1] + 0.5, node.position[2] + 4], visibleIds.has(node.id)),
    }));
  }
  function getGroupScreenPositions() {
    if (disposed || !camera) return [];
    camera.updateMatrixWorld();
    return [...groups].map(([id, ids]) => {
      const group = groupRecords.get(id), bounds = boundsFor(ids), center = bounds.getCenter(new THREE.Vector3());
      // Names occupy the open space in front of a complete source group.
      const anchor = [center.x, bounds.min.y + 0.5, bounds.max.z + 6];
      return { id, label: group?.label || id, count: ids.length,
        matchingCount: ids.filter(nodeId => visibleIds.has(nodeId)).length,
        ...project(anchor, ids.some(nodeId => visibleIds.has(nodeId))) };
    });
  }
  function getDiagnostics() {
    return {
      renderer: `Three.js r${THREE.REVISION}`, representation: 'proposed-blueprint-envelopes',
      layoutVersion: projection.layout?.version || projection.layout?.revision || null, webgl,
      sourceNodes: nodes.size, blueprintNodes: blueprintNodes.length, nativeReferences: nativeNodes.length,
      visibleNodes: visibleIds.size, declaredRequests: requests.size, selectedRequests: routes.size,
      renderedRequests: [...routes.values()].filter(route => route.group.visible).length,
      selectedId, attention: { ...attention }, view: currentView, zoom: camera?.zoom || 1,
      renderCount, lastRenderMs: Math.round(lastRenderMs * 100) / 100,
      drawCalls: renderer?.info.render.calls || 0, triangles: renderer?.info.render.triangles || 0,
      geometries: renderer?.info.memory.geometries || 0, textures: renderer?.info.memory.textures || 0,
      pixelRatio: renderer?.getPixelRatio() || 1, continuousAnimation: false,
      contextLost, disposed, installed: false,
    };
  }
  function resize() {
    if (disposed) return;
    const rect = container.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width)); height = Math.max(1, Math.round(rect.height));
    renderer.setSize(width, height, false);
    const direction = hasFitted ? camera.position.clone().sub(controls.target).normalize() : null;
    fit(focusedIds, direction); notifyRequired = true; invalidate();
  }
  function pick(event) {
    if (disposed || contextLost || !hitBatch) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return null;
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    camera.updateMatrixWorld(); hitBatch.mesh.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    for (const hit of raycaster.intersectObject(hitBatch.mesh, false)) {
      const id = hitBatch.instances[hit.instanceId]?.node.id;
      if (visibleIds.has(id)) return id;
    }
    return null;
  }
  function pointerStart(event) {
    pointers.add(event.pointerId);
    if (pointers.size !== 1) { if (pointerDown) pointerDown.moved = true; return; }
    pointerDown = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.button, moved: false };
  }
  function pointerMove(event) {
    if (pointerDown) {
      if (pointers.size > 1 || Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 6) pointerDown.moved = true;
      return;
    }
    if (event.pointerType === 'touch' || performance.now() - lastHover < 60) return;
    lastHover = performance.now();
    const id = pick(event); canvas.style.cursor = id ? 'pointer' : 'grab';
    if (id !== hoveredId) { hoveredId = id; updateAppearance(); }
  }
  function pointerEnd(event) {
    const down = pointerDown; pointers.delete(event.pointerId);
    if (down?.id === event.pointerId) pointerDown = null;
    if (!down || down.id !== event.pointerId || down.moved || down.button !== 0 || pointers.size ||
        Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    const id = pick(event); if (id) onSelect(id);
  }
  function pointerCancel(event) {
    pointers.delete(event.pointerId); if (pointerDown) pointerDown.moved = true;
    if (!pointers.size) pointerDown = null;
  }
  function pointerLeave() {
    if (hoveredId) { hoveredId = null; updateAppearance(); }
    canvas.style.cursor = 'grab';
  }
  function cameraChange() { notifyRequired = true; invalidate(); }
  function visibilityChange() { if (!document.hidden) { notifyRequired = true; invalidate(); } }
  function contextLostHandler(event) {
    event.preventDefault(); if (disposed || contextLost) return;
    contextLost = true; if (frame) cancelAnimationFrame(frame); frame = 0;
    onError(new Error('Atlas graphics became unavailable. The same definitions and requests remain available in the diagram and inspector.'));
  }
  function contextRestoredHandler() {
    if (disposed) return; contextLost = false; notifyRequired = true; invalidate();
  }
  function listen(target, name, handler) { target.addEventListener(name, handler); listeners.push([target, name, handler]); }
  listen(canvas, 'pointerdown', pointerStart); listen(canvas, 'pointermove', pointerMove);
  listen(canvas, 'pointerup', pointerEnd); listen(canvas, 'pointercancel', pointerCancel);
  listen(canvas, 'pointerleave', pointerLeave); listen(canvas, 'webglcontextlost', contextLostHandler);
  listen(canvas, 'webglcontextrestored', contextRestoredHandler);
  listen(controls, 'change', cameraChange); listen(document, 'visibilitychange', visibilityChange);
  observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(container);
  else { resizeFallback = true; globalThis.addEventListener('resize', resize); }

  function dispose() {
    if (disposed) return; disposed = true;
    if (frame) cancelAnimationFrame(frame); frame = 0;
    observer?.disconnect();
    if (resizeFallback) globalThis.removeEventListener('resize', resize);
    for (const [target, name, handler] of listeners) target.removeEventListener(name, handler);
    listeners.length = 0; controls?.dispose();
    pointers.clear(); pointerDown = null;
    for (const batch of batches) { batch.mesh.dispose(); batch.mesh.removeFromParent(); }
    for (const item of geometries) item.dispose();
    for (const item of materials) item.dispose();
    geometries.clear(); materials.clear(); routes.clear(); batches.length = 0;
    scene?.clear(); renderer?.renderLists?.dispose(); renderer?.dispose();
    renderer?.forceContextLoss?.(); canvas?.remove();
  }
  resize();
  return { update, focusNode, focusGroup, overview, setView, zoom, resize,
    getScreenPositions, getGroupScreenPositions, getDiagnostics, dispose };
}
