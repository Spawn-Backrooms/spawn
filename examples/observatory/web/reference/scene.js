// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Additive comparison renderer. Every model buffer is verified before this module receives it.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

const GREEN = '#4CFFA9';
const COPPER = '#b87948';
const finiteVector = (value, length = 3) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

// TubeGeometry samples getPointAt() once per ring. A generic CurvePath uses
// arc length there and can skip authored polyline corners. Index sampling
// keeps each ring centered on the exact corresponding manifest coordinate.
export class ManifestPolyline extends THREE.Curve {
  constructor(points) { super(); this.points = points.map(point => new THREE.Vector3(...point)); }
  getPoint(t, target = new THREE.Vector3()) {
    const index = THREE.MathUtils.clamp(t, 0, 1) * (this.points.length - 1);
    const start = Math.min(Math.floor(index), this.points.length - 2);
    return target.lerpVectors(this.points[start], this.points[start + 1], index - start);
  }
  getPointAt(t, target) { return this.getPoint(t, target); }
  getTangentAt(t, target) { return this.getTangent(t, target); }
}

function localOnlyGLB(bytes) {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (array.byteLength < 20) throw new Error('The verified model is incomplete.');
  const view = new DataView(array.buffer, array.byteOffset, array.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== array.byteLength || view.getUint32(16, true) !== 0x4e4f534a) throw new Error('The verified model is not a complete GLB.');
  const jsonLength = view.getUint32(12, true);
  if (jsonLength > array.byteLength - 20) throw new Error('The model JSON is incomplete.');
  const data = JSON.parse(new TextDecoder().decode(array.subarray(20, 20 + jsonLength)).trim());
  for (const row of [...(data.buffers || []), ...(data.images || [])]) {
    if (row.uri && !row.uri.startsWith('data:')) throw new Error('A comparison model requested an unverified external resource.');
  }
  return array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength);
}

export async function createReferenceScene({ host, payload, loadVerifiedAsset, onStatus = () => {}, onError = () => {}, signal } = {}) {
  if (!host || !payload?.instances?.length || !payload.cameras || typeof loadVerifiedAsset !== 'function') throw new Error('The comparison needs a verified scene, assets and fixed cameras.');
  if (signal?.aborted) throw new DOMException('Scene loading was cancelled.', 'AbortError');
  if ((payload.lights || []).some(row => row.type !== 'point' || !finiteVector(row.position))) throw new Error('The scene contains an invalid practical light.');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ alpha: false, antialias: true, powerPreference: 'high-performance' }); }
  catch (cause) { throw new Error('3D is unavailable in this browser. The verified exported renders remain available.', { cause }); }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, .05, 2000);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Rebuilt GRAIN scene. Drag to orbit, scroll or pinch to zoom. Arrow keys orbit, plus and minus zoom, zero resets the selected camera.');
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = false;
  host.replaceChildren(canvas);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.rotateSpeed = .65;
  controls.panSpeed = .7;
  controls.zoomSpeed = .8;
  controls.minDistance = .35;
  controls.maxDistance = 1200;
  controls.minPolarAngle = .01;
  controls.maxPolarAngle = Math.PI - .01;
  controls.screenSpacePanning = true;
  const assetScenes = new Map();
  const groups = { work: new THREE.Group(), economy: new THREE.Group(), event: new THREE.Group() };
  for (const [name, group] of Object.entries(groups)) { group.name = `review-${name}`; scene.add(group); }
  const ambient = new THREE.HemisphereLight('#d4e4e0', '#1a2428', 1);
  const key = new THREE.DirectionalLight('#f0e5d0', 2);
  const fill = new THREE.DirectionalLight('#97bfc5', 1);
  scene.add(ambient, key, fill, key.target, fill.target);
  for (const row of payload.lights || []) {
    const light = new THREE.PointLight(row.color || '#ffd3a3', row.intensity ?? 1, row.distance ?? 0, row.decay ?? 2);
    light.name = row.id; light.position.fromArray(row.position); scene.add(light);
  }
  let currentView = 'world', disposed = false, ready = false, frame = 0, frameCount = 0, width = 1, height = 1;
  let instanceCount = 0;
  const routeEvidence = { routeCount: 0, pointCount: 0, maxCenterError: 0 };
  let resizeObserver;

  function schedule() {
    if (disposed || frame || document.hidden) return;
    frame = requestAnimationFrame(() => { frame = 0; render(); });
  }
  function render() {
    if (disposed || !ready || width < 1 || height < 1) return;
    const aspect = camera.aspect;
    const renderWidth = Math.min(width, height * aspect), renderHeight = renderWidth / aspect;
    renderer.setViewport((width - renderWidth) / 2, (height - renderHeight) / 2, renderWidth, renderHeight);
    try { renderer.render(scene, camera); }
    catch (cause) {
      const returnFocus = document.activeElement === canvas;
      dispose();
      onError(new Error('The browser could not render 3D. The exact exported view is still available.', { cause }), { returnFocus });
      return;
    }
    frameCount++;
    host.dataset.frameCount = String(frameCount);
    host.dataset.camera = currentView;
    host.dataset.ready = 'true';
  }
  function resize() {
    if (disposed) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    width = Math.round(rect.width); height = Math.round(rect.height);
    renderer.setSize(width, height, false);
    schedule();
  }
  function setLight(light, spec, defaultColor, defaultIntensity, defaultPosition) {
    const row = spec || {};
    light.color.set(row.color || defaultColor);
    light.intensity = Number.isFinite(row.intensity) ? row.intensity : defaultIntensity;
    light.position.fromArray(finiteVector(row.position) ? row.position : defaultPosition);
    light.target.position.fromArray(finiteVector(row.target) ? row.target : [0, 0, 0]);
    light.target.updateMatrixWorld();
  }
  function lighting(view) {
    const base = payload.lighting || {}, override = view.lighting || {};
    const config = { ...base, ...override, key: { ...base.key, ...override.key }, fill: { ...base.fill, ...override.fill } };
    const background = config.background || '#101c22';
    scene.background = new THREE.Color(background);
    const density = Number.isFinite(config.fogDensity) ? config.fogDensity : .0015;
    scene.fog = density > 0 ? new THREE.FogExp2(config.fogColor || background, density) : null;
    if (typeof config.ambient === 'number') { ambient.intensity = config.ambient; ambient.color.set('#d4e4e0'); ambient.groundColor.set('#1a2428'); }
    else { ambient.intensity = config.ambient?.intensity ?? .7; ambient.color.set(config.ambient?.color || '#c0d3d5'); ambient.groundColor.set(config.ambient?.ground || '#1c2225'); }
    setLight(key, config.key, '#f3e7d6', 2.4, [-30, 80, 70]);
    setLight(fill, config.fill, '#86b1bc', .8, [80, 25, -40]);
    renderer.toneMappingExposure = config.exposure ?? 1;
  }
  function setCamera(name) {
    if (disposed || !Object.hasOwn(payload.cameras, name)) return;
    const preset = payload.cameras[name];
    if (!finiteVector(preset.position) || !finiteVector(preset.target)) throw new Error(`Invalid fixed camera: ${name}`);
    currentView = name;
    camera.position.fromArray(preset.position);
    camera.up.fromArray(finiteVector(preset.up) ? preset.up : [0, 1, 0]);
    controls.target.fromArray(preset.target);
    camera.fov = preset.fov ?? 42;
    camera.near = preset.near ?? .05;
    camera.far = preset.far ?? 2000;
    camera.aspect = preset.aspect ?? 16 / 9;
    camera.updateProjectionMatrix();
    controls.update();
    lighting(preset);
    schedule();
  }
  function zoom(direction) {
    if (disposed) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * (direction > 0 ? .84 : 1.19)));
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update(); schedule();
  }
  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (['0', 'Home'].includes(event.key)) { event.preventDefault(); setCamera(currentView); return; }
    if (['+', '='].includes(event.key)) { event.preventDefault(); zoom(1); return; }
    if (['-', '_'].includes(event.key)) { event.preventDefault(); zoom(-1); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const delta = event.shiftKey ? .025 : .065;
    if (event.key === 'ArrowLeft') spherical.theta -= delta;
    if (event.key === 'ArrowRight') spherical.theta += delta;
    if (event.key === 'ArrowUp') spherical.phi -= delta;
    if (event.key === 'ArrowDown') spherical.phi += delta;
    spherical.phi = Math.max(.01, Math.min(Math.PI - .01, spherical.phi));
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    controls.update(); schedule();
  }
  function disposeResources() {
    const geometries = new Set(), materials = new Set(), textures = new Set(), bitmaps = new Set();
    for (const root of [scene, ...assetScenes.values()]) root.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of object.material ? Array.isArray(object.material) ? object.material : [object.material] : []) materials.add(material);
    });
    for (const material of materials) for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    for (const texture of textures) { if (texture.source?.data?.close) bitmaps.add(texture.source.data); texture.dispose(); }
    for (const bitmap of bitmaps) bitmap.close();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }
  function dispose() {
    if (disposed) return;
    disposed = true; ready = false;
    cancelAnimationFrame(frame); frame = 0;
    resizeObserver?.disconnect();
    controls.removeEventListener('change', schedule); controls.dispose();
    canvas.removeEventListener('keydown', keydown);
    canvas.removeEventListener('webglcontextlost', contextLost);
    document.removeEventListener('visibilitychange', visibility);
    signal?.removeEventListener('abort', abort);
    disposeResources();
    renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    host.dataset.ready = 'false';
  }
  function contextLost(event) {
    event.preventDefault();
    if (!disposed) {
      const returnFocus = document.activeElement === canvas;
      dispose(); onError(new Error('The 3D context was lost. The exact exported view is still available.'), { returnFocus });
    }
  }
  function visibility() { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else schedule(); }
  function abort() { dispose(); }
  controls.addEventListener('change', schedule);
  canvas.addEventListener('keydown', keydown);
  canvas.addEventListener('webglcontextlost', contextLost);
  document.addEventListener('visibilitychange', visibility);
  signal?.addEventListener('abort', abort, { once: true });

  try {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const needed = new Set(payload.instances.map(instance => instance.assetId));
    for (const id of needed) {
      if (disposed || signal?.aborted) throw new DOMException('Scene loading was cancelled.', 'AbortError');
      onStatus(`Loading verified geometry · ${assetScenes.size + 1}/${needed.size}`);
      const buffer = localOnlyGLB(await loadVerifiedAsset(id));
      const parsed = await loader.parseAsync(buffer, '');
      assetScenes.set(id, parsed.scene);
      if (disposed || signal?.aborted) { disposeResources(); throw new DOMException('Scene loading was cancelled.', 'AbortError'); }
      parsed.scene.updateMatrixWorld(true);
    }
    for (const instance of payload.instances) {
      const sourceScene = assetScenes.get(instance.assetId);
      const source = instance.node ? sourceScene?.getObjectByName(instance.node) : sourceScene;
      if (!source) throw new Error(`The verified model has no authored root named ${instance.node || instance.assetId}.`);
      source.updateWorldMatrix(true, true);
      const copy = source.clone(true);
      // The chosen node may sit beneath authored parents. Retain their exact
      // world transform inside a separate, explicit scene-placement wrapper.
      copy.matrix.copy(source.matrixWorld); copy.matrixAutoUpdate = false;
      const placed = new THREE.Group(); placed.name = instance.id;
      placed.position.fromArray(instance.position || [0, 0, 0]);
      placed.rotation.set(...(instance.rotation || [0, 0, 0]));
      const scale = instance.scale ?? [1, 1, 1];
      placed.scale.fromArray(Array.isArray(scale) ? scale : [scale, scale, scale]);
      placed.add(copy); scene.add(placed); instanceCount++;
    }
    for (const route of payload.routes || []) {
      if (!Array.isArray(route.points) || route.points.length < 2 || !route.points.every(point => finiteVector(point))) throw new Error('A connection has invalid coordinates.');
      const kind = route.kind || 'work', curve = new ManifestPolyline(route.points);
      const material = kind === 'economy' ? new THREE.MeshStandardMaterial({ color: route.color || COPPER, metalness: .78, roughness: .41 }) : new THREE.MeshBasicMaterial({ color: route.color || (kind === 'event' ? '#ff514d' : GREEN), toneMapped: false });
      const radialSegments = 6;
      const geometry = new THREE.TubeGeometry(curve, route.points.length - 1, route.radius ?? (kind === 'economy' ? .045 : .04), radialSegments, false);
      const positions = geometry.getAttribute('position');
      for (let ring = 0; ring < route.points.length; ring++) {
        const center = new THREE.Vector3();
        // The seventh vertex duplicates the first for the UV seam.
        for (let edge = 0; edge < radialSegments; edge++) center.add(new THREE.Vector3().fromBufferAttribute(positions, ring * (radialSegments + 1) + edge));
        center.divideScalar(radialSegments);
        routeEvidence.maxCenterError = Math.max(routeEvidence.maxCenterError, center.distanceTo(new THREE.Vector3(...route.points[ring])));
      }
      routeEvidence.routeCount++; routeEvidence.pointCount += route.points.length;
      const mesh = new THREE.Mesh(geometry, material); mesh.name = route.id;
      (groups[kind] || groups.work).add(mesh);
    }
    for (const plane of payload.eventPlanes || []) {
      const material = new THREE.MeshBasicMaterial({ color: plane.color || '#ff514d', transparent: true, opacity: plane.opacity ?? .1, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const geometry = new THREE.PlaneGeometry(...(plane.size || [3, 5]));
      const mesh = new THREE.Mesh(geometry, material); mesh.name = plane.id;
      mesh.position.fromArray(plane.position); mesh.rotation.set(...(plane.rotation || [0, 0, 0]));
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: plane.color || '#ff514d', transparent: true, opacity: .6, toneMapped: false }));
      mesh.add(edge); groups.event.add(mesh);
    }
    ready = true;
    host.dataset.instanceCount = String(instanceCount);
    host.dataset.assetCount = String(assetScenes.size);
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host);
    setCamera('world'); resize(); render();
    if (disposed) throw new DOMException('3D display switched to the exported view.', 'AbortError');
    onStatus('Interactive 3D scene');
    return {
      setCamera,
      setLayer(name, enabled) { if (groups[name] && !disposed) { groups[name].visible = Boolean(enabled); schedule(); } },
      reset() { setCamera(currentView); },
      zoom,
      resize,
      dispose,
      getFrameEvidence() { return { view: currentView, frameCount, instances: instanceCount, assetIds: [...assetScenes.keys()], assets: assetScenes.size, routes: { ...routeEvidence }, canvas: { width: canvas.width, height: canvas.height }, camera: { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov, aspect: camera.aspect }, layers: { work: groups.work.visible, economy: groups.economy.visible, event: groups.event.visible }, disposed }; },
    };
  } catch (error) { dispose(); throw error; }
}
