import { loadModelBuffer } from './model-asset.js';
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

// One WebGL context, static geometry, and an application-owned playback clock.
// Moving markers explain a proposed handoff; their count/rate is not telemetry.
const GREEN = 0x4cffa9;
const COPPER = 0xc98b55;
const OVERVIEW_DIRECTION = new THREE.Vector3(21, 24, 36).normalize();
const ROUTE_WINDOWS = [[0.08, 0.28], [0.28, 0.50], [0.58, 0.80]];
const clamp = THREE.MathUtils.clamp;

export async function createWorld({
  container,
  assetUrl = './assets/model-parts.json',
  data,
  onSelect = () => {},
  onPort = () => {},
  onHover = () => {},
  onProgress = () => {},
  onError = () => {},
  onCameraChange = () => {},
  onReady = () => {},
} = {}) {
  if (!container || !data?.buildings?.length) {
    throw new Error('The world needs a canvas container and architectural data.');
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: false,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch (cause) {
    const error = new Error('WebGL 3D rendering is unavailable on this device. The architectural preview and building details are still available.', { cause });
    onError(error);
    throw error;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080e11);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.08, 400);
  const canvas = renderer.domElement;
  canvas.className = 'world-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Interactive architectural world. Drag to orbit, scroll or pinch to zoom. Arrow keys orbit, plus and minus zoom, zero resets.');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline-offset:-4px;';
  container.appendChild(canvas);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.25 : 1.5));
  renderer.shadowMap.enabled = false;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.7;
  controls.panSpeed = 0.7;
  controls.zoomSpeed = 0.8;
  controls.minDistance = 2.4;
  controls.maxDistance = 180;
  controls.minPolarAngle = 0.035;
  controls.maxPolarAngle = Math.PI * 0.54;
  controls.screenSpacePanning = true;
  controls.target.set(-0.34, 6.74, -1.55);

  // Neutral studio illumination makes concrete and copper readable; all
  // practical lights in the imported architecture retain their SPAWN green.
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
  keyLight.position.set(-20, 35, 30);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xe7edf0, 1.1);
  fillLight.position.set(24, 12, -20);
  scene.add(fillLight);
  scene.add(new THREE.HemisphereLight(0xe6ecef, 0x343d43, 0.55));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = new RoomEnvironment();
  const environmentTarget = pmrem.fromScene(environment, 0.04);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.55;
  environment.dispose();
  pmrem.dispose();

  const buildings = new Map(data.buildings.map(building => [building.id, building]));
  const buildingObjects = new Map();
  const buildingMeshes = [];
  const workObjects = [];
  const economyObjects = [];
  const oldMaterials = new Set();
  const portObjects = [];
  const portGroups = [];
  const routes = [];
  const layers = { work: true, economy: true, ports: false };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const clockPosition = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const scratchVector = new THREE.Vector3();
  const modelBounds = unionBounds(data.buildings);
  let width = 1;
  let height = 1;
  let selectedId = null;
  let selectedPort = null;
  let hoverId = null;
  let currentView = 'isometric';
  let frame = 0;
  let disposed = false;
  let ready = false;
  let contextLost = false;
  let cameraTween = null;
  let pointerDown = null;
  let lastHoverTime = 0;
  let playbackTime = 0;
  let playbackPlaying = false;
  let renderCount = 0;
  let lastRenderMs = 0;
  const pointerIds = new Set();

  const bracketMaterial = new THREE.LineBasicMaterial({ color: GREEN, transparent: true, opacity: 0.46, depthWrite: false });
  const bracketGeometry = new THREE.BufferGeometry();
  const selectionBracket = new THREE.LineSegments(bracketGeometry, bracketMaterial);
  selectionBracket.name = 'UI_SelectedBuilding';
  selectionBracket.visible = false;
  selectionBracket.renderOrder = 2;
  scene.add(selectionBracket);

  const markerGeometry = new THREE.SphereGeometry(0.12, 12, 8);
  const markerMaterial = new THREE.MeshBasicMaterial({ color: GREEN, toneMapped: false });
  const ringGeometry = new THREE.RingGeometry(0.23, 0.265, 32);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: GREEN, toneMapped: false, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 });
  const copperRingMaterial = ringMaterial.clone();
  copperRingMaterial.color.setHex(COPPER);
  const hitGeometry = new THREE.SphereGeometry(0.46, 8, 6);
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

  for (const building of data.buildings) {
    for (const [port, detail] of Object.entries(building.ports || {})) {
      const group = new THREE.Group();
      group.name = `UI_Port_${building.id}_${port}`;
      group.position.fromArray(detail.position);
      group.visible = false;
      group.userData = { assetId: building.id, port };
      const ring = new THREE.Mesh(ringGeometry, port === 'ECON' ? copperRingMaterial : ringMaterial);
      ring.renderOrder = 9;
      const core = new THREE.Mesh(markerGeometry, markerMaterial);
      core.scale.setScalar(0.36);
      core.renderOrder = 9;
      core.material = markerMaterial;
      const hit = new THREE.Mesh(hitGeometry, hitMaterial);
      hit.userData = { assetId: building.id, port };
      group.add(ring, core, hit);
      scene.add(group);
      portGroups.push(group);
      portObjects.push(hit);
    }
  }

  for (const [index, route] of (data.workRoutes || []).entries()) {
    if (route.points?.length !== 4) continue;
    const curve = new THREE.CubicBezierCurve3(...route.points.map(p => new THREE.Vector3().fromArray(p)));
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    marker.name = `DEMO_Handoff_${route.id}`;
    marker.scale.setScalar(1.6);
    marker.visible = false;
    scene.add(marker);
    routes.push({ ...route, curve, marker, window: ROUTE_WINDOWS[index] || [0.1, 0.9] });
  }

  function invalidate() {
    if (disposed || contextLost || document.hidden || frame) return;
    frame = requestAnimationFrame(render);
  }

  function render(now = performance.now()) {
    frame = 0;
    if (disposed || contextLost || document.hidden) return;
    const started = performance.now();
    if (cameraTween) {
      const t = clamp((now - cameraTween.start) / cameraTween.duration, 0, 1);
      const eased = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(cameraTween.fromPosition, cameraTween.toPosition, eased);
      controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, eased);
      if (t === 1) cameraTween = null;
    }
    const controlsChanged = controls.update();
    for (const group of portGroups) {
      if (!group.visible) continue;
      group.quaternion.copy(camera.quaternion);
      const distance = camera.position.distanceTo(group.position);
      // About 20 px across, with a larger transparent pointer target.
      const worldPerPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height;
      const selectedScale = selectedPort === group.userData.port ? 1.25 : 1;
      group.scale.setScalar(worldPerPixel * 35 * selectedScale);
    }
    renderer.render(scene, camera);
    renderCount += 1;
    lastRenderMs = performance.now() - started;
    if (ready) onCameraChange(getScreenPositions());
    if (cameraTween || controlsChanged) invalidate();
  }

  function resize() {
    if (disposed) return;
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const desiredPixelRatio = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.25 : 1.5);
    if (renderer.getPixelRatio() !== desiredPixelRatio) renderer.setPixelRatio(desiredPixelRatio);
    renderer.setSize(width, height, false);
    invalidate();
  }

  function fitDistance(box, target, direction, padding = 1.16) {
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right).normalize();
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let distance = 0;
    for (const corner of boxCorners(box)) {
      const relative = corner.sub(target);
      const z = relative.dot(direction);
      distance = Math.max(distance, z + Math.abs(relative.dot(right)) / (tangent * camera.aspect), z + Math.abs(relative.dot(up)) / tangent);
    }
    return clamp(distance * padding, 4, 175);
  }

  function moveCamera(position, target, { instant = false } = {}) {
    controls.enabled = true;
    // Flush OrbitControls' remaining gesture inertia before a named camera state.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
    if (instant || reducedMotion.matches || !ready) {
      cameraTween = null;
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
    } else {
      cameraTween = {
        start: performance.now(), duration: 260,
        fromPosition: camera.position.clone(), toPosition: position.clone(),
        fromTarget: controls.target.clone(), toTarget: target.clone(),
      };
    }
    invalidate();
  }

  function reset(options = {}) {
    currentView = 'isometric';
    const center = modelBounds.getCenter(new THREE.Vector3());
    const direction = OVERVIEW_DIRECTION.clone();
    moveCamera(center.clone().addScaledVector(direction, fitDistance(modelBounds, center, direction, 1.12)), center, options);
  }

  function focus(id, options = {}) {
    const building = buildings.get(id);
    if (!building) return;
    currentView = 'focus';
    select(id);
    const bounds = toBox(building.bounds);
    const target = bounds.getCenter(new THREE.Vector3());
    const direction = camera.position.clone().sub(controls.target).normalize();
    // A useful initial front/roof angle survives focusing from a near-top view.
    if (Math.abs(direction.y) > 0.94) direction.copy(OVERVIEW_DIRECTION);
    const distance = fitDistance(bounds, target, direction, 1.28);
    moveCamera(target.clone().addScaledVector(direction, distance), target, options);
  }

  function setView(name, options = {}) {
    currentView = name;
    const targetBounds = modelBounds;
    const target = targetBounds.getCenter(new THREE.Vector3());
    const direction = name === 'top' ? new THREE.Vector3(0, 1, 0.035).normalize()
      : name === 'front' ? new THREE.Vector3(0, 0.08, 1).normalize()
        : OVERVIEW_DIRECTION.clone();
    const distance = fitDistance(targetBounds, target, direction, 1.18);
    moveCamera(target.clone().addScaledVector(direction, distance), target, options);
  }

  function zoom(delta) {
    cameraTween = null;
    const offset = camera.position.clone().sub(controls.target);
    const nextDistance = clamp(offset.length() * Math.exp(delta * 0.16), controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(nextDistance));
    controls.update();
    invalidate();
  }

  function select(id) {
    selectedId = buildings.has(id) ? id : null;
    selectedPort = null;
    selectionBracket.visible = Boolean(selectedId);
    if (selectedId) {
      const bounds = toBox(buildings.get(selectedId).bounds).expandByScalar(0.16);
      bracketGeometry.setAttribute('position', new THREE.Float32BufferAttribute(bracketPositions(bounds), 3));
      bracketGeometry.computeBoundingSphere();
    }
    syncPorts();
    invalidate();
  }

  function selectPort(id, port) {
    if (!buildings.get(id)?.ports?.[port]) return;
    if (selectedId !== id) select(id);
    selectedPort = port;
    syncPorts();
    invalidate();
  }

  function syncPorts() {
    for (const group of portGroups) group.visible = layers.ports && group.userData.assetId === selectedId;
  }

  function setLayers(next) {
    Object.assign(layers, next);
    for (const object of workObjects) object.visible = Boolean(layers.work);
    for (const object of economyObjects) object.visible = Boolean(layers.economy);
    syncPorts();
    setPlayback(playbackTime, playbackPlaying);
    invalidate();
  }

  function setPlayback(t, playing = false) {
    playbackTime = clamp(Number(t) || 0, 0, 1);
    playbackPlaying = Boolean(playing);
    for (const route of routes) {
      const [start, end] = route.window;
      route.marker.visible = layers.work && playbackTime >= start && playbackTime < end;
      if (!route.marker.visible) continue;
      const progress = (playbackTime - start) / (end - start);
      route.curve.getPointAt(progress, clockPosition);
      route.marker.position.copy(clockPosition);
    }
    invalidate();
  }

  function projectPoint(point) {
    projected.copy(point).project(camera);
    return { x: (projected.x * 0.5 + 0.5) * width, y: (-projected.y * 0.5 + 0.5) * height,
      visible: projected.z > -1 && projected.z < 1 && projected.x > -1.06 && projected.x < 1.06 && projected.y > -1.06 && projected.y < 1.06 };
  }

  function getScreenPositions() {
    camera.updateMatrixWorld();
    return {
      buildings: data.buildings.map(building => {
        const bounds = building.bounds;
        scratchVector.set((bounds.min[0] + bounds.max[0]) / 2, bounds.max[1] + 0.55, (bounds.min[2] + bounds.max[2]) / 2);
        return { id: building.id, ...projectPoint(scratchVector), selected: building.id === selectedId };
      }),
      ports: portGroups.filter(group => group.visible).map(group => ({
        id: group.userData.assetId, port: group.userData.port, ...projectPoint(group.position), selected: group.userData.port === selectedPort,
      })),
    };
  }

  function setPointer(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
  }

  function pick(event) {
    if (!ready || disposed || contextLost) return null;
    setPointer(event);
    const portHits = raycaster.intersectObjects(portObjects.filter(object => object.parent.visible), false);
    if (portHits.length) return { id: portHits[0].object.userData.assetId, port: portHits[0].object.userData.port };
    const hits = raycaster.intersectObjects(buildingMeshes, false);
    return hits.length ? { id: hits[0].object.userData.assetId } : null;
  }

  function handlePointerDown(event) {
    pointerIds.add(event.pointerId);
    cameraTween = null;
    if (pointerIds.size > 1) {
      pointerDown = null;
      return;
    }
    pointerDown = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now(), button: event.button };
  }

  function handlePointerUp(event) {
    pointerIds.delete(event.pointerId);
    if (!pointerDown || pointerDown.id !== event.pointerId) return;
    const down = pointerDown;
    pointerDown = null;
    if (down.button !== 0 || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5 || performance.now() - down.time > 650) return;
    const result = pick(event);
    if (!result) return;
    if (selectedId !== result.id) select(result.id);
    onSelect(result.id);
    if (result.port) {
      selectPort(result.id, result.port);
      onPort(result.id, result.port);
    }
  }

  function handlePointerMove(event) {
    if (pointerDown || event.pointerType === 'touch' || performance.now() - lastHoverTime < 80) return;
    lastHoverTime = performance.now();
    const hit = pick(event);
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    if ((hit?.id || null) !== hoverId) {
      hoverId = hit?.id || null;
      onHover(hoverId);
    }
  }

  function handlePointerCancel(event) {
    pointerIds.delete(event.pointerId);
    pointerDown = null;
  }

  function handlePointerLeave() {
    hoverId = null;
    onHover(null);
    canvas.style.cursor = 'grab';
  }

  function handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (['+', '=', '-', '_', '0', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    } else return;
    if (event.key === '0') return reset({ instant: true });
    if (event.key === '+' || event.key === '=') return zoom(-1);
    if (event.key === '-' || event.key === '_') return zoom(1);
    cameraTween = null;
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    const step = Math.PI / 24;
    if (event.key === 'ArrowLeft') spherical.theta -= step;
    if (event.key === 'ArrowRight') spherical.theta += step;
    if (event.key === 'ArrowUp') spherical.phi -= step;
    if (event.key === 'ArrowDown') spherical.phi += step;
    spherical.phi = clamp(spherical.phi, controls.minPolarAngle, controls.maxPolarAngle);
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    controls.update();
    invalidate();
  }

  function handleVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      cameraTween = null;
    } else invalidate();
  }

  function handleContextLost(event) {
    event.preventDefault();
    contextLost = true;
    canvas.style.visibility = 'hidden';
    cancelAnimationFrame(frame);
    frame = 0;
    onError(new Error('The graphics context was interrupted. Building details remain available; reload the view to restore 3D.'));
  }

  function handleContextRestored() {
    contextLost = false;
    canvas.style.visibility = '';
    invalidate();
    if (ready) onReady(api);
  }

  function getStats() {
    return {
      ready, contextLost, selectedId, selectedPort, view: currentView,
      renderCount, lastRenderMs: Math.round(lastRenderMs * 100) / 100,
      drawCalls: renderer.info.render.calls, renderedTriangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      pixelRatio: renderer.getPixelRatio(), width, height,
      workRoutes: workObjects.length, economicCableObjects: economyObjects.length,
      buildings: buildingObjects.size, ports: portGroups.length, visiblePorts: portGroups.filter(port => port.visible).length,
      layers: { ...layers }, playbackTime, playbackPlaying,
      camera: { position: camera.position.toArray(), target: controls.target.toArray(), azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle() },
    };
  }

  function capture() {
    if (!ready || contextLost) throw new Error('The 3D view is not ready to capture.');
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    controls.dispose();
    canvas.removeEventListener('pointerdown', handlePointerDown);
    canvas.removeEventListener('pointerup', handlePointerUp);
    canvas.removeEventListener('pointermove', handlePointerMove);
    canvas.removeEventListener('pointercancel', handlePointerCancel);
    canvas.removeEventListener('pointerleave', handlePointerLeave);
    canvas.removeEventListener('keydown', handleKey);
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    document.removeEventListener('visibilitychange', handleVisibility);
    const geometries = new Set();
    const materials = new Set(oldMaterials);
    const textures = new Set();
    const imageBitmaps = new Set();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of [].concat(object.material || [])) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.dispose();
    }
    for (const geometry of geometries) geometry.dispose();
    for (const texture of textures) {
      const images = [].concat(texture.source?.data || texture.image || []);
      for (const image of images) if (typeof image?.close === 'function') imageBitmaps.add(image);
      texture.dispose();
    }
    for (const bitmap of imageBitmaps) bitmap.close();
    environmentTarget.dispose();
    renderer.dispose();
    canvas.remove();
  }

  const api = { select, selectPort, focus, reset, setView, zoom, setLayers, setPlayback, resize, dispose, getStats, getScreenPositions, capture };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => { cameraTween = null; currentView = 'free'; });
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('keydown', handleKey);
  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);
  document.addEventListener('visibilitychange', handleVisibility);
  resize();
  reset({ instant: true });

  try {
    onProgress(0.02);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const modelBytes = await loadModelBuffer(assetUrl, {
      onProgress: value => onProgress(0.03 + clamp(value, 0, 1) * 0.78),
    });
    const assetBase = new URL('.', new URL(assetUrl, window.location.href)).href;
    const gltf = await loader.parseAsync(modelBytes, assetBase);
    scene.add(gltf.scene);
    const emitterMaterials = new Map();
    const allMaterials = new Set();
    gltf.scene.traverse(object => {
      if (object.userData?.asset_id && buildings.has(object.userData.asset_id)) {
        buildingObjects.set(object.userData.asset_id, object);
      }
      if (object.name.startsWith('WORK_ROUTE_') && /^WORK_ROUTE_\d+$/.test(object.name)) workObjects.push(object);
      if (/^ECON_CABLE_\d+_\d+$/.test(object.name)) economyObjects.push(object);
      if (object.isLight) {
        // Keep the authored hue while limiting local spill in a compact viewer.
        object.intensity *= 0.22;
        object.distance = 8;
        object.castShadow = false;
      }
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
      const remap = material => {
        allMaterials.add(material);
        if (!material.name.includes('SPAWN_4CFFA9_Emitter')) return material;
        if (!emitterMaterials.has(material.uuid)) {
          // An unlit display shader keeps canonical green from clipping white
          // under the neutral studio key. The source asset remains unchanged.
          const displayMaterial = new THREE.MeshBasicMaterial({ color: GREEN, side: material.side, toneMapped: false });
          displayMaterial.name = material.name;
          emitterMaterials.set(material.uuid, displayMaterial);
          oldMaterials.add(material);
        }
        return emitterMaterials.get(material.uuid);
      };
      object.material = Array.isArray(object.material) ? object.material.map(remap) : remap(object.material);
    });
    for (const [id, object] of buildingObjects) {
      object.traverse(child => {
        if (child.isMesh) {
          child.userData.assetId = id;
          buildingMeshes.push(child);
        }
      });
    }
    for (const material of allMaterials) {
      for (const value of Object.values(material)) {
        if (value?.isTexture) value.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      }
    }
    if (buildingObjects.size !== data.buildings.length) throw new Error('Some architectural models did not load. The scene can be retried without changing the source models.');
    onProgress(0.88);
    scene.updateMatrixWorld(true);
    await renderer.compileAsync(scene, camera);
    onProgress(0.97);
    ready = true;
    render();
    onProgress(1);
    onReady(api);
    return api;
  } catch (cause) {
    dispose();
    const error = new Error(`The architectural model could not be opened. ${cause.message || 'Please retry the 3D view.'}`, { cause });
    onError(error);
    throw error;
  }
}

function toBox(bounds) {
  return new THREE.Box3(new THREE.Vector3().fromArray(bounds.min), new THREE.Vector3().fromArray(bounds.max));
}

function unionBounds(buildings) {
  const box = new THREE.Box3();
  for (const building of buildings) box.union(toBox(building.bounds));
  return box;
}

function boxCorners(box) {
  const points = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z));
  return points;
}

function bracketPositions(box) {
  const positions = [];
  const size = box.getSize(new THREE.Vector3());
  const length = Math.min(size.x, size.y, size.z) * 0.13;
  for (const corner of boxCorners(box)) {
    for (let axis = 0; axis < 3; axis += 1) {
      const end = corner.clone();
      const sign = corner.getComponent(axis) === box.min.getComponent(axis) ? 1 : -1;
      end.setComponent(axis, end.getComponent(axis) + length * sign);
      positions.push(...corner.toArray(), ...end.toArray());
    }
  }
  return positions;
}
