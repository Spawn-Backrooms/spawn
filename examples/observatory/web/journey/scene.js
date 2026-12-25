// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import {
  JOURNEY_LAYOUT, JOURNEY_LAYOUT_VERSION, JOURNEY_ARCHITECTURE, ROOM_IDS,
  ZONE_IDS, ZONE_LABELS, PORT_IDS, JOURNEY_SOURCE_ID, selectJourneyRooms, getJourneyBounds, localToWorld,
} from './layout.js';

const GREEN = 0x4cffa9;
const COPPER = 0xbb865e;
const clamp = THREE.MathUtils.clamp;
const refKey = ref => JSON.stringify([ref?.source_id, ref?.kind, ref?.id]);
const knownStateColors = {
  accepted: GREEN, sent: COPPER, queued: 0xa7b5a6, proposed: 0x758980,
  refused: 0xc98a6a, failed: 0xc98a6a, cancelled: 0x827b72, unknown: 0x7f8b86,
};

/**
 * Synthetic cutaway architecture, independent of the DOM and original masters.
 * Selection callbacks use (roomId), (roomId, zoneId), (roomId, portId).
 * Screen positions are CSS pixels relative to container, keyed by room ID.
 * No semantic work, artifact, actor or exchange state is created by this module.
 */
export function createJourneyScene(options = {}) {
  let cleanup = () => {};
  try { return buildJourneyScene(options, next => { cleanup = next; }); }
  catch (error) {
    try { cleanup(); } catch { /* Retain the original bounded initialization failure. */ }
    try { options.onError?.(error); } catch { /* The caller also receives the failure. */ }
    throw error;
  }
}

function buildJourneyScene({
  container, onSelectRoom = () => {}, onSelectZone = () => {},
  onSelectPort = () => {}, onCameraChange = () => {}, onError = () => {},
} = {}, registerCleanup) {
  if (!container || typeof container.appendChild !== 'function') throw new Error('A journey canvas container is required.');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  } catch (cause) {
    const error = new Error('The spatial fixture cannot use WebGL on this device. Its room, work and evidence controls remain available.', { cause });
    throw error;
  }

  const canvas = renderer.domElement;
  const geometries = new Set(), materials = new Set(), textures = new Set();
  let controlsForCleanup = null, observer = null;
  registerCleanup(() => {
    controlsForCleanup?.dispose();
    for (const texture of textures) texture.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const mat of materials) mat.dispose();
    renderer.dispose(); canvas.remove();
  });
  canvas.className = 'journey-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.tabIndex = -1;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
  container.appendChild(canvas);
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = false;
  const gl = renderer.getContext();
  const readGL = key => { try { return gl.getParameter(key); } catch { return null; } };
  let debugRenderer = null;
  try { debugRenderer = gl.getExtension('WEBGL_debug_renderer_info'); } catch { /* Optional device capability. */ }
  const webgl = Object.freeze({
    version: readGL(gl.VERSION), renderer: readGL(gl.RENDERER), vendor: readGL(gl.VENDOR),
    unmaskedRenderer: debugRenderer ? readGL(debugRenderer.UNMASKED_RENDERER_WEBGL) : null,
    unmaskedVendor: debugRenderer ? readGL(debugRenderer.UNMASKED_VENDOR_WEBGL) : null,
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1512);
  const camera = new THREE.OrthographicCamera(-25, 25, 20, -20, 0.1, 300);
  camera.position.set(35, 42, 48);
  camera.lookAt(0, 0, 0);
  const controls = new OrbitControls(camera, canvas);
  controlsForCleanup = controls;
  controls.enableDamping = false;
  controls.enablePan = true;
  controls.rotateSpeed = 0.55;
  controls.panSpeed = 0.75;
  controls.zoomSpeed = 0.75;
  controls.minZoom = 0.45;
  controls.maxZoom = 5;
  controls.minPolarAngle = 0.025;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.target.set(0, 0.6, 0);
  controls.screenSpacePanning = true;
  controls.update();

  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const trackGeometry = value => { geometries.add(value); return value; };
  const trackMaterial = value => { materials.add(value); return value; };
  const unitBox = trackGeometry(new THREE.BoxGeometry(1, 1, 1));
  const cylinder = trackGeometry(new THREE.CylinderGeometry(1, 1, 1, 16));
  const cone = trackGeometry(new THREE.ConeGeometry(0.13, 0.34, 6));
  const material = (color, extra = {}) => trackMaterial(new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.03, ...extra }));
  const palette = {
    slab: material(0x52625b), floor: material(0x7c8b80), wall: material(0xa5afa2),
    wallEdge: material(0x68776c), copper: material(COPPER, { roughness: 0.46, metalness: 0.5 }),
    table: material(0xc1c7b4), dark: material(0x253d32), screen: material(0x14271f),
    insert: material(0x9ba998), equipment: material(0x526b5c), paper: material(0xd3d7c4),
    green: trackMaterial(new THREE.MeshBasicMaterial({ color: GREEN, toneMapped: false })),
    hit: trackMaterial(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })),
  };
  scene.add(new THREE.HemisphereLight(0xf1f5e8, 0x263c31, 2.0));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6); sun.position.set(-18, 30, 22); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb6d4c7, 1.2); fill.position.set(20, 12, -20); scene.add(fill);

  const roomObjects = new Map();
  const hitObjects = [];
  const routeObjects = [];
  const raycaster = new THREE.Raycaster();
  raycaster.layers.enable(1);
  const pointer = new THREE.Vector2();
  const projection = new THREE.Vector3();
  const unitUp = new THREE.Vector3(0, 1, 0);
  let currentRooms = new Map();
  let selectedRoom = null;
  let selectedZone = null;
  let selectedPort = null;
  let enteredRoom = null;
  let currentView = 'isometric';
  let hoveredRoom = null;
  let routeSignature = '';
  let width = 1, height = 1, frustumHeight = 38;
  let frame = 0, cameraTween = null, disposed = false, contextLost = false;
  let renderCount = 0, lastRenderMs = 0, hasFitted = false;
  let lastCameraNotification = '';
  let pointerDown = null, lastHover = 0;
  const pointerIds = new Set();

  function box(group, size, position, mat = palette.table, pick = null) {
    const mesh = new THREE.Mesh(unitBox, mat);
    mesh.scale.fromArray(size); mesh.position.fromArray(position);
    if (pick) { mesh.userData.pick = pick; hitObjects.push(mesh); }
    if (mat === palette.hit) mesh.layers.set(1);
    group.add(mesh); return mesh;
  }
  function post(group, x, y, z, radius, heightValue, mat = palette.copper) {
    const mesh = new THREE.Mesh(cylinder, mat);
    mesh.scale.set(radius, heightValue, radius); mesh.position.set(x, y, z);
    group.add(mesh); return mesh;
  }
  function makeLabel(text, { width: worldWidth = 3, height: worldHeight = 0.6, small = false, compact = false, background = true, color = '#e4e9d7' } = {}) {
    const surface = document.createElement('canvas');
    surface.width = compact ? 256 : small ? 512 : 768; surface.height = compact ? 128 : small ? 112 : 144;
    const context = surface.getContext('2d');
    if (!context) return null;
    if (background) {
      context.fillStyle = '#10241dea'; context.beginPath();
      context.roundRect(2, 2, surface.width - 4, surface.height - 4, 18); context.fill();
      context.strokeStyle = '#607e695e'; context.lineWidth = 3; context.stroke();
    }
    context.font = `${compact ? 600 : small ? 500 : 600} ${compact ? 72 : small ? 47 : 54}px system-ui, sans-serif`;
    context.textBaseline = 'middle'; context.textAlign = 'center'; context.fillStyle = color;
    context.fillText(String(text).slice(0, 80), surface.width / 2, surface.height / 2 + 1, surface.width - 36);
    const texture = new THREE.CanvasTexture(surface); texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter; textures.add(texture);
    const mat = trackMaterial(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    const sprite = new THREE.Sprite(mat); sprite.scale.set(worldWidth, worldHeight, 1); sprite.renderOrder = 12;
    sprite.userData.ownedLabel = true;
    return sprite;
  }
  function releaseLabel(sprite) {
    if (!sprite) return;
    sprite.material.map?.dispose(); textures.delete(sprite.material.map);
    sprite.material.dispose(); materials.delete(sprite.material);
    sprite.removeFromParent();
  }
  function desk(group, x, z, w, d, y = 0.85, mat = palette.table) {
    box(group, [w, 0.14, d], [x, y, z], mat);
    for (const dx of [-w * 0.38, w * 0.38]) box(group, [0.13, y - 0.10, d * 0.73], [x + dx, (y - 0.10) / 2, z], palette.copper);
  }
  function monitor(group, x, y, z, w = 0.7, h = 0.5) {
    box(group, [0.10, 0.25, 0.10], [x, y - h / 2 - 0.08, z], palette.copper);
    box(group, [w + 0.10, h + 0.10, 0.12], [x, y, z], palette.equipment);
    box(group, [w, h, 0.018], [x, y, z + 0.07], palette.screen);
  }
  function buildWorkstation(group, layout, zone) {
    const station = layout.workstations.find(record => record.zone === zone);
    const [x, , z] = station.position;
    const pick = { roomId: layout.id, zoneId: zone };
    const stationGroup = new THREE.Group(); stationGroup.name = station.id; group.add(stationGroup);
    if (zone === 'memory') {
      box(stationGroup, [1.34, 1.48, 0.36], [x, 0.83, z - 0.15], palette.dark);
      for (let row = 0; row < 3; row++) {
        box(stationGroup, [1.40, 0.06, 0.50], [x, 0.37 + row * 0.43, z - 0.05], palette.copper);
        for (let book = 0; book < 3; book++) box(stationGroup, [0.23, 0.28, 0.27], [x - 0.42 + book * 0.39, 0.54 + row * 0.43, z], book % 2 ? palette.insert : palette.paper);
      }
    } else if (zone === 'stewardship') {
      desk(stationGroup, x, z, 1.45, 0.76, 0.77);
      box(stationGroup, [0.58, 0.035, 0.44], [x - 0.25, 0.87, z + 0.02], palette.paper);
      monitor(stationGroup, x + 0.32, 1.17, z - 0.18, 0.46, 0.30);
    } else if (zone === 'exchange') {
      box(stationGroup, [1.32, 0.10, 0.90], [x, 0.16, z], palette.dark);
      for (const sign of [-1, 1]) box(stationGroup, [0.09, 1.32, 0.12], [x + sign * 0.57, 0.86, z - 0.16], palette.copper);
      box(stationGroup, [1.23, 0.10, 0.12], [x, 1.47, z - 0.16], palette.copper);
      box(stationGroup, [0.83, 0.12, 0.49], [x, 0.42, z], palette.insert);
    } else if (zone === 'resources') {
      box(stationGroup, [1.36, 0.72, 0.68], [x, 0.45, z], palette.equipment);
      box(stationGroup, [1.45, 0.10, 0.76], [x, 0.86, z], palette.copper);
      for (let row = 0; row < 3; row++) box(stationGroup, [1.05, 0.06, 0.035], [x, 0.28 + row * 0.18, z + 0.36], palette.dark);
    } else if (layout.form === 'review') {
      desk(stationGroup, x, z, 2.7, 1.45);
      box(stationGroup, [1.32, 0.035, 0.83], [x, 0.95, z], palette.paper);
      for (const sign of [-1, 1]) { box(stationGroup, [0.58, 0.12, 0.58], [x + sign * 1.55, 0.53, z], palette.dark); box(stationGroup, [0.12, 0.75, 0.60], [x + sign * 1.84, 0.80, z], palette.copper); }
    } else if (layout.form === 'assembly') {
      desk(stationGroup, x, z, 3.45, 1.55);
      box(stationGroup, [3.10, 0.045, 1.21], [x, 0.96, z], palette.dark);
      for (const dx of [-0.95, 0, 0.95]) box(stationGroup, [0.73, 0.045, 0.76], [x + dx, 1.02, z], palette.paper);
      box(stationGroup, [3.4, 0.06, 0.06], [x, 1.12, z - 0.65], palette.copper);
    } else if (layout.form === 'restoration') {
      desk(stationGroup, x, z, 2.45, 1.72);
      box(stationGroup, [1.96, 0.06, 1.28], [x, 0.98, z], palette.copper);
      box(stationGroup, [1.75, 0.025, 1.08], [x, 1.03, z], palette.paper);
      post(stationGroup, x - 1.18, 1.27, z - 0.68, 0.045, 1.55);
      box(stationGroup, [1.60, 0.07, 0.09], [x - 0.40, 2.03, z - 0.68], palette.copper);
      box(stationGroup, [0.63, 0.10, 0.38], [x + 0.32, 1.95, z - 0.57], palette.paper);
    } else if (layout.form === 'editing') {
      desk(stationGroup, x, z, 3.02, 1.20);
      for (const dx of [-0.92, 0, 0.92]) monitor(stationGroup, x + dx, 1.35, z - 0.38, 0.72, 0.43);
      box(stationGroup, [1.65, 0.035, 0.32], [x, 0.95, z + 0.25], palette.dark);
    } else {
      desk(stationGroup, x, z, 2.52, 1.35);
      monitor(stationGroup, x + 0.60, 1.36, z - 0.34, 0.84, 0.51);
      box(stationGroup, [0.90, 0.26, 0.70], [x - 0.65, 1.04, z], palette.copper);
      box(stationGroup, [0.76, 0.035, 0.56], [x - 0.65, 1.20, z], palette.paper);
    }
    const hit = box(stationGroup, [zone === 'work' ? 3.45 : 1.60, zone === 'work' ? 1.75 : 1.65, zone === 'work' ? 1.80 : 1.10], [x, 0.89, z], palette.hit, pick);
    hit.renderOrder = -1;
    const label = makeLabel(ZONE_LABELS[zone], { width: zone === 'work' ? 2.15 : 1.90, height: 0.39, small: true });
    if (label) { label.position.set(x, zone === 'memory' ? 1.91 : zone === 'exchange' ? 1.74 : zone === 'work' ? 2.33 : 1.64, z); group.add(label); }
    const rim = box(group, [zone === 'work' ? 3.65 : 1.65, 0.025, 0.075], [x, 0.10, z + (zone === 'work' ? 1.0 : 0.62)], palette.copper);
    rim.userData.mutableAppearance = true;
    return { group: stationGroup, label, rim, pick };
  }

  function batchStaticArchitecture(group) {
    // Geometry is a fixture recipe, so static parts can be batched per material.
    // Exact picking targets and selection accents remain independent objects.
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert();
    const batches = new Map(), removals = [];
    group.traverse(object => {
      if (!object.isMesh || object.userData.pick || object.userData.mutableAppearance || Array.isArray(object.material)) return;
      const geometry = object.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld));
      if (!batches.has(object.material)) batches.set(object.material, []);
      batches.get(object.material).push(geometry); removals.push(object);
    });
    for (const [mat, inputs] of batches) {
      const geometry = mergeGeometries(inputs, false);
      for (const input of inputs) input.dispose();
      if (!geometry) throw new Error('The fixture architecture could not be assembled.');
      group.add(new THREE.Mesh(trackGeometry(geometry), mat));
    }
    for (const object of removals) object.removeFromParent();
  }

  for (const id of ROOM_IDS) {
    const layout = JOURNEY_LAYOUT[id];
    const group = new THREE.Group(); group.name = `fixture-architecture:${id}`; group.position.fromArray(layout.position); group.visible = false;
    const w = layout.bounds.width, d = layout.bounds.depth;
    const roomPick = { roomId: id };
    box(group, [w + 0.22, 0.30, d + 0.22], [0, -0.13, 0], palette.slab, roomPick);
    box(group, [w, 0.07, d], [0, 0.055, 0], palette.floor, roomPick);
    // The south and east sides remain cut away. Partial side walls define
    // separate rooms without hiding their work surfaces or access ports.
    box(group, [w, 2.15, 0.18], [0, 1.15, -d / 2], palette.wall, roomPick);
    box(group, [0.18, 1.12, d * 0.48], [-w / 2, 0.64, -d * 0.25], palette.wall, roomPick);
    box(group, [w, 0.09, 0.25], [0, 2.27, -d / 2], palette.copper);
    box(group, [0.25, 0.09, d * 0.48], [-w / 2, 1.24, -d * 0.25], palette.copper);
    for (const x of [-w / 2, w / 2]) box(group, [0.17, 2.32, 0.22], [x, 1.20, -d / 2], palette.wallEdge);
    // Joint lines are architectural surface detail, never workflow lanes.
    for (let x = -w / 2 + 1.5; x < w / 2; x += 1.5) box(group, [0.018, 0.012, d - 0.2], [x, 0.098, 0], palette.wallEdge);
    const perimeterPoints = [[-w / 2, 0.13, -d / 2], [w / 2, 0.13, -d / 2], [w / 2, 0.13, d / 2], [-w / 2, 0.13, d / 2], [-w / 2, 0.13, -d / 2]].map(p => new THREE.Vector3(...p));
    const borderMat = trackMaterial(new THREE.LineBasicMaterial({ color: COPPER, transparent: true, opacity: 0.66, toneMapped: false }));
    const border = new THREE.Line(trackGeometry(new THREE.BufferGeometry().setFromPoints(perimeterPoints)), borderMat); group.add(border);
    const stations = new Map(ZONE_IDS.map(zone => [zone, buildWorkstation(group, layout, zone)]));
    const ports = new Map();
    for (const port of PORT_IDS) {
      const p = layout.ports[port].position;
      const anchor = new THREE.Group(); anchor.position.fromArray(p); anchor.name = `${id}:${port}`;
      const pick = { roomId: id, portId: port };
      const marker = new THREE.Mesh(cylinder, palette.copper); marker.scale.set(0.22, 0.13, 0.22); marker.userData.mutableAppearance = true; anchor.add(marker);
      const stem = new THREE.Mesh(cylinder, palette.dark); stem.scale.set(0.07, 0.30, 0.07); stem.position.y = -0.19; anchor.add(stem);
      box(anchor, [0.72, 0.70, 0.72], [0, 0, 0], palette.hit, pick);
      const label = makeLabel(port, { width: 1.12, height: 0.56, compact: true, color: '#d2b08c' });
      if (label) { label.position.set(0, 0.54, 0); anchor.add(label); }
      group.add(anchor); ports.set(port, { group: anchor, marker, label });
    }
    const title = makeLabel(layout.label, { width: Math.min(w - 0.25, 5.6), height: 0.72 });
    if (title) { title.position.set(0, 3.0, -d / 2 + 0.2); group.add(title); }
    batchStaticArchitecture(group);
    roomObjects.set(id, { group, border, stations, ports, title, label: layout.label }); scene.add(group);
  }
  const grid = new THREE.GridHelper(58, 29, 0x213e30, 0x182c23); grid.position.y = -0.30;
  geometries.add(grid.geometry); for (const mat of Array.isArray(grid.material) ? grid.material : [grid.material]) { mat.transparent = true; mat.opacity = 0.36; materials.add(mat); }
  scene.add(grid);

  function invalidate() {
    if (disposed || contextLost || frame || document.hidden || container.hidden) return;
    frame = requestAnimationFrame(render);
  }
  function setFrustum() {
    const half = frustumHeight / 2, aspect = width / height;
    camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix();
  }
  function cameraFrame(ids) {
    const bounds = getJourneyBounds(ids); if (!bounds) return null;
    const target = new THREE.Vector3((bounds.min[0] + bounds.max[0]) / 2, 0.65, (bounds.min[2] + bounds.max[2]) / 2);
    const direction = currentView === 'top' ? new THREE.Vector3(0, 1, 0.0001).normalize() : new THREE.Vector3(0.88, 1.17, 1.28).normalize();
    const right = new THREE.Vector3().crossVectors(unitUp, direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right).normalize();
    let extentX = 0, extentY = 0;
    for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) {
      const relative = new THREE.Vector3(x, y, z).sub(target);
      extentX = Math.max(extentX, Math.abs(relative.dot(right))); extentY = Math.max(extentY, Math.abs(relative.dot(up)));
    }
    return { target, position: target.clone().addScaledVector(direction, 80), height: Math.max(extentY * 2, extentX * 2 / (width / height)) * (enteredRoom ? 1.23 : 1.12) };
  }
  function moveCamera(destination, instant = false) {
    if (!destination || disposed) return false;
    controls.enableRotate = currentView !== 'top';
    if (instant || reducedMotion?.matches || !hasFitted) {
      cameraTween = null; camera.position.copy(destination.position); controls.target.copy(destination.target);
      frustumHeight = destination.height; camera.zoom = 1; setFrustum(); controls.update();
    } else {
      cameraTween = { start: performance.now(), duration: 260, fromPosition: camera.position.clone(), fromTarget: controls.target.clone(), fromHeight: frustumHeight / camera.zoom, ...destination };
      camera.zoom = 1; setFrustum();
    }
    hasFitted = true; invalidate(); return true;
  }
  function fitCurrent(instant = false) { return moveCamera(cameraFrame(enteredRoom ? [enteredRoom] : [...currentRooms.keys()]), instant); }
  function render(now) {
    frame = 0; if (disposed || contextLost || document.hidden || container.hidden) return;
    if (cameraTween) {
      const t = clamp((now - cameraTween.start) / cameraTween.duration, 0, 1), eased = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(cameraTween.fromPosition, cameraTween.position, eased);
      controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.target, eased);
      frustumHeight = THREE.MathUtils.lerp(cameraTween.fromHeight, cameraTween.height, eased);
      setFrustum(); controls.update();
      if (t >= 1) cameraTween = null;
    }
    const started = performance.now(); renderer.render(scene, camera); lastRenderMs = performance.now() - started; renderCount++;
    const cameraState = { view: currentView, enteredRoom, position: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom, width, height };
    const cameraKey = JSON.stringify(cameraState);
    if (cameraKey !== lastCameraNotification) {
      lastCameraNotification = cameraKey;
      onCameraChange({ ...cameraState, screenPositions: getScreenPositions() });
    }
    if (cameraTween) invalidate();
  }
  function applyPresentation() {
    for (const [id, object] of roomObjects) {
      object.group.visible = currentRooms.has(id) && (!enteredRoom || id === enteredRoom);
      const selected = id === selectedRoom;
      object.border.material.color.setHex(selected ? GREEN : id === hoveredRoom ? 0xe3c19c : COPPER);
      object.border.material.opacity = selected ? 1 : 0.66;
      if (object.title) { object.title.visible = enteredRoom === id; object.title.material.opacity = 1; }
      for (const [zone, station] of object.stations) {
        station.rim.material = selected && zone === selectedZone ? palette.green : palette.copper;
        if (station.label) { station.label.visible = enteredRoom === id; station.label.material.opacity = selectedZone && selectedZone !== zone ? 0.72 : 1; }
      }
      for (const [port, objectPort] of object.ports) {
        objectPort.marker.material = selected && selectedPort === port ? palette.green : palette.copper;
        if (objectPort.label) objectPort.label.visible = enteredRoom === id;
      }
    }
    for (const route of routeObjects) {
      route.group.visible = Boolean(roomObjects.get(route.sourceId)?.group.visible && roomObjects.get(route.targetId)?.group.visible);
      route.material.opacity = !selectedRoom || [route.sourceId, route.targetId].includes(selectedRoom) ? 0.86 : 0.24;
    }
    invalidate();
  }
  function clearRoutes() {
    for (const route of routeObjects) {
      route.group.removeFromParent(); route.geometry.dispose(); geometries.delete(route.geometry);
      route.material.dispose(); materials.delete(route.material);
    }
    routeObjects.length = 0;
  }
  function updateRoutes(edges) {
    const exactRooms = new Map([...currentRooms.values()].map(room => [refKey(room.ref), room]));
    const eligible = (Array.isArray(edges) ? edges : []).filter(edge =>
      edge?.ref?.kind === 'observed_exchange' && edge.ref.source_id === JOURNEY_SOURCE_ID && edge.evidence?.class === 'synthetic' &&
      edge.source?.kind === 'room' && edge.target?.kind === 'room' &&
      edge.availability === 'available' && exactRooms.has(refKey(edge.source)) && exactRooms.has(refKey(edge.target)) &&
      edge.source.id !== edge.target.id && Object.hasOwn(knownStateColors, edge.semantics?.state),
    ).sort((a, b) => refKey(a.ref).localeCompare(refKey(b.ref)));
    const signature = JSON.stringify(eligible.map(edge => [edge.ref, edge.source, edge.target, edge.semantics.state, edge.attachment]));
    if (signature === routeSignature) return; routeSignature = signature; clearRoutes();
    eligible.forEach((edge, index) => {
      // OUT/IN are visual defaults only when source has no port attachment;
      // their use never changes the edge's canonical endpoints or semantics.
      const sourcePort = PORT_IDS.includes(edge.attachment?.source) ? edge.attachment.source : 'OUT';
      const targetPort = PORT_IDS.includes(edge.attachment?.target) ? edge.attachment.target : 'IN';
      const start = new THREE.Vector3(...localToWorld(edge.source.id, JOURNEY_LAYOUT[edge.source.id].ports[sourcePort].position));
      const end = new THREE.Vector3(...localToWorld(edge.target.id, JOURNEY_LAYOUT[edge.target.id].ports[targetPort].position));
      const distance = start.distanceTo(end), reach = clamp(distance * 0.27, 1.6, 5.4), lift = 0.35 + (index % 3) * 0.16;
      const c1 = start.clone().addScaledVector(new THREE.Vector3(...JOURNEY_LAYOUT[edge.source.id].ports[sourcePort].direction), reach);
      const c2 = end.clone().addScaledVector(new THREE.Vector3(...JOURNEY_LAYOUT[edge.target.id].ports[targetPort].direction), reach);
      c1.y += lift; c2.y += lift;
      const curve = new THREE.CubicBezierCurve3(start, c1, c2, end);
      const geometry = trackGeometry(new THREE.TubeGeometry(curve, 30, 0.035, 4, false));
      const mat = trackMaterial(new THREE.MeshBasicMaterial({ color: knownStateColors[edge.semantics.state], transparent: true, opacity: 0.86, toneMapped: false, depthWrite: false }));
      const group = new THREE.Group(); group.name = `observed-fixture-edge:${edge.ref.id}`; group.userData.edgeRef = { ...edge.ref };
      group.add(new THREE.Mesh(geometry, mat));
      const arrow = new THREE.Mesh(cone, mat); arrow.position.copy(curve.getPoint(0.76)); arrow.quaternion.setFromUnitVectors(unitUp, curve.getTangent(0.76).normalize()); group.add(arrow);
      scene.add(group); routeObjects.push({ group, geometry, material: mat, sourceId: edge.source.id, targetId: edge.target.id, ref: { ...edge.ref }, state: edge.semantics.state });
    });
  }
  function update({ rooms = [], edges = [], selectedRoom: nextRoom = null, selectedZone: nextZone = null, selectedPort: nextPort = null } = {}) {
    if (disposed) return;
    currentRooms = new Map(selectJourneyRooms(rooms).map(room => [room.ref.id, room]));
    selectedRoom = currentRooms.has(nextRoom) ? nextRoom : null;
    selectedZone = selectedRoom && ZONE_IDS.includes(nextZone) ? nextZone : null;
    selectedPort = selectedRoom && PORT_IDS.includes(nextPort) ? nextPort : null;
    if (enteredRoom && !currentRooms.has(enteredRoom)) { enteredRoom = null; hasFitted = false; }
    for (const [id, record] of currentRooms) {
      const object = roomObjects.get(id), text = record.label || JOURNEY_LAYOUT[id].label;
      if (object.label !== text) {
        releaseLabel(object.title); object.title = makeLabel(text, { width: Math.min(JOURNEY_LAYOUT[id].bounds.width - 0.25, 5.6), height: 0.72 });
        if (object.title) { object.title.position.set(0, 3.0, -JOURNEY_LAYOUT[id].bounds.depth / 2 + 0.2); object.group.add(object.title); }
        object.label = text;
      }
    }
    updateRoutes(edges); applyPresentation();
    if (!hasFitted && currentRooms.size) fitCurrent(true);
  }
  function selectRoom(id) {
    if (disposed || !currentRooms.has(id)) return false;
    selectedRoom = id; selectedZone = null; selectedPort = null; applyPresentation(); return true;
  }
  function enterRoom(id, { instant = false } = {}) {
    if (disposed || !currentRooms.has(id)) return false;
    if (selectedRoom !== id) { selectedRoom = id; selectedZone = null; selectedPort = null; }
    enteredRoom = id; applyPresentation(); return fitCurrent(instant);
  }
  function leaveRoom({ instant = false } = {}) {
    if (disposed) return false; enteredRoom = null; applyPresentation(); return fitCurrent(instant);
  }
  function setView(view, { instant = false } = {}) {
    if (!['isometric', 'top'].includes(view) || disposed) return false;
    currentView = view; return fitCurrent(instant);
  }
  function zoom(factor) {
    if (disposed || !Number.isFinite(factor) || factor <= 0) return false;
    // The factor scales visible world extent: <1 moves closer, >1 moves out.
    cameraTween = null; camera.zoom = clamp(camera.zoom / factor, controls.minZoom, controls.maxZoom); camera.updateProjectionMatrix(); invalidate(); return true;
  }
  function project(position, visible) {
    projection.fromArray(position).project(camera);
    return { x: (projection.x * 0.5 + 0.5) * width, y: (-projection.y * 0.5 + 0.5) * height, visible: Boolean(visible && projection.z >= -1 && projection.z <= 1 && Math.abs(projection.x) <= 1 && Math.abs(projection.y) <= 1) };
  }
  function getScreenPositions() {
    camera.updateMatrixWorld();
    return Object.fromEntries(ROOM_IDS.map(id => {
      const layout = JOURNEY_LAYOUT[id], visible = roomObjects.get(id).group.visible;
      // Overview names sit beyond the slab, leaving its central work surface
      // visible. The northern archive uses the open space behind its wall;
      // the other names use their separate front aprons. Detail controls keep
      // their original exact world anchors and identity throughout.
      const nameAnchor = id === 'creative:room:method-destination'
        ? [0, 3.5, -layout.bounds.depth / 2 - 1.6]
        : [0, 0.18, layout.bounds.depth / 2 + 1.2];
      return [id, {
        ...project(localToWorld(id, nameAnchor), visible),
        zones: Object.fromEntries(ZONE_IDS.map(zone => [zone, project(localToWorld(id, layout.zoneAnchors[zone]), visible)])),
        ports: Object.fromEntries(PORT_IDS.map(port => [port, project(localToWorld(id, layout.ports[port].position), visible)])),
      }];
    }));
  }
  function getStats() {
    return {
      architecture: JOURNEY_ARCHITECTURE, layoutVersion: JOURNEY_LAYOUT_VERSION, renderer: `Three.js r${THREE.REVISION}`, webgl,
      sourceRooms: currentRooms.size, visibleRooms: [...roomObjects.values()].filter(value => value.group.visible).length,
      observedExchangeEdges: routeObjects.length, renderedExchangeEdges: routeObjects.filter(value => value.group.visible).length,
      selectedRoom, selectedZone, selectedPort, enteredRoom, view: currentView, zoom: camera.zoom,
      renderCount, lastRenderMs: Math.round(lastRenderMs * 100) / 100, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      pixelRatio: renderer.getPixelRatio(), contextLost, disposed, continuousAnimation: false,
    };
  }
  function resize() {
    if (disposed) return;
    const bounds = container.getBoundingClientRect(); width = Math.max(1, Math.round(bounds.width)); height = Math.max(1, Math.round(bounds.height));
    renderer.setSize(width, height, false); setFrustum();
    if (currentRooms.size) fitCurrent(true); else invalidate();
  }
  function pick(event) {
    const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return null;
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const visibleHits = hitObjects.filter(mesh => { let object = mesh; while (object) { if (!object.visible) return false; object = object.parent; } return true; });
    return raycaster.intersectObjects(visibleHits, false)[0]?.object.userData.pick || null;
  }
  function pointerStart(event) {
    pointerIds.add(event.pointerId);
    if (pointerIds.size !== 1) { if (pointerDown) pointerDown.moved = true; return; }
    pointerDown = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, button: event.button };
  }
  function pointerMove(event) {
    if (pointerDown) {
      if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 6 || pointerIds.size > 1) pointerDown.moved = true;
      return;
    }
    if (performance.now() - lastHover < 60) return; lastHover = performance.now();
    const hit = pick(event); canvas.style.cursor = hit ? 'pointer' : 'grab';
    const next = hit?.roomId || null; if (next !== hoveredRoom) { hoveredRoom = next; applyPresentation(); }
  }
  function pointerEnd(event) {
    const down = pointerDown; pointerIds.delete(event.pointerId); if (down?.id === event.pointerId) pointerDown = null;
    if (!down || down.id !== event.pointerId || down.moved || down.button !== 0 || pointerIds.size) return;
    const hit = pick(event); if (!hit) return;
    if (hit.portId) onSelectPort(hit.roomId, hit.portId);
    else if (hit.zoneId) onSelectZone(hit.roomId, hit.zoneId);
    else onSelectRoom(hit.roomId);
  }
  function pointerCancel(event) { pointerIds.delete(event.pointerId); if (pointerDown) pointerDown.moved = true; if (!pointerIds.size) pointerDown = null; }
  function pointerLeave() { if (hoveredRoom) { hoveredRoom = null; applyPresentation(); } canvas.style.cursor = 'grab'; }
  function controlStart() { cameraTween = null; }
  function controlChange() { invalidate(); }
  function visibilityChange() { if (!document.hidden) invalidate(); }
  function contextLostHandler(event) {
    event.preventDefault(); contextLost = true; cameraTween = null;
    if (frame) cancelAnimationFrame(frame); frame = 0;
    onError(new Error('The WebGL context was lost. The fixture room, work and evidence controls remain available.'));
  }
  function contextRestoredHandler() { if (!disposed) { contextLost = false; invalidate(); } }
  function motionChange() { if (reducedMotion?.matches && cameraTween) moveCamera(cameraTween, true); }
  const listeners = [['pointerdown', pointerStart], ['pointermove', pointerMove], ['pointerup', pointerEnd], ['pointercancel', pointerCancel], ['pointerleave', pointerLeave], ['webglcontextlost', contextLostHandler], ['webglcontextrestored', contextRestoredHandler]];
  registerCleanup(dispose);
  for (const [name, handler] of listeners) canvas.addEventListener(name, handler);
  controls.addEventListener('start', controlStart); controls.addEventListener('change', controlChange);
  document.addEventListener('visibilitychange', visibilityChange); reducedMotion?.addEventListener?.('change', motionChange);
  observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(container); if (!observer) globalThis.addEventListener('resize', resize);
  function exportImage() {
    if (disposed || contextLost) return null;
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  }
  function dispose() {
    if (disposed) return; disposed = true;
    if (frame) cancelAnimationFrame(frame); frame = 0; cameraTween = null;
    observer?.disconnect(); if (!observer) globalThis.removeEventListener('resize', resize);
    for (const [name, handler] of listeners) canvas.removeEventListener(name, handler);
    document.removeEventListener('visibilitychange', visibilityChange); reducedMotion?.removeEventListener?.('change', motionChange);
    controls.removeEventListener('start', controlStart); controls.removeEventListener('change', controlChange); controls.dispose();
    for (const texture of textures) texture.dispose(); for (const geometry of geometries) geometry.dispose(); for (const mat of materials) mat.dispose();
    textures.clear(); geometries.clear(); materials.clear(); renderer.renderLists.dispose(); renderer.dispose(); canvas.remove();
  }
  resize();
  return { update, selectRoom, enterRoom, leaveRoom, setView, zoom, resize, getScreenPositions, getStats, exportImage, dispose };
}
