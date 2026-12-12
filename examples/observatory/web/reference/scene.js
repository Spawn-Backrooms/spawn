// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Additive comparison renderer. Every model buffer is verified before this module receives it.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
import { createPracticalLightMaterialOptimizer } from './practical-light-shader.js';
import { resolveBrowserPresentation } from './browser-presentation.js';
import { createWorkLinkGlow, configureWorkLinkGlow } from './work-link-glow.js';
import { architecturalMaterialPolicy, createThinGlassTransmissionOptimizer } from './architectural-materials.js';
import { createReferenceArt } from './reference-art-r6.js';

const GREEN = '#4CFFA9';
const COPPER = '#b87948';
const finiteVector = (value, length = 3) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

// Deterministic, neutral studio radiance. The same analytic sky/panels are
// evaluated by render-scene.py; no unverified HDRI or material replacement is
// introduced. Narrow soft sources give glazing and metal a readable reflection.
function environmentTexture(spec) {
  const width = 256, height = 128, data = new Float32Array(width * height * 4);
  const sky = new THREE.Color(spec.sky), horizon = new THREE.Color(spec.horizon), ground = new THREE.Color(spec.ground);
  const panels = spec.panels.map(row => {
    const direction = new THREE.Vector3(...row.direction).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    if (right.lengthSq() < .001) right.set(1, 0, 0);
    return { ...row, direction, right, up: direction.clone().cross(right).normalize(), color: new THREE.Color(row.color) };
  });
  const direction = new THREE.Vector3(), value = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const theta = Math.PI * (1 - (y + .5) / height);
    for (let x = 0; x < width; x++) {
      const phi = 2 * Math.PI * ((x + .5) / width - .5);
      direction.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
      value.copy(horizon).lerp(direction.y >= 0 ? sky : ground, Math.sqrt(Math.abs(direction.y)));
      for (const panel of panels) {
        const facing = direction.dot(panel.direction);
        if (facing <= 0) continue;
        const a = Math.atan2(direction.dot(panel.right), facing) / panel.width;
        const b = Math.atan2(direction.dot(panel.up), facing) / panel.height;
        const weight = Math.exp(-2 * (a ** 4 + b ** 4)) * panel.intensity;
        value.r += panel.color.r * weight; value.g += panel.color.g * weight; value.b += panel.color.b * weight;
      }
      const offset = (y * width + x) * 4;
      data[offset] = value.r; data[offset + 1] = value.g; data[offset + 2] = value.b; data[offset + 3] = 1;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

// A quiet world-space sky gives distant geometry a readable silhouette. Its
// broad light stays in world space during orbit; it never follows the camera
// as a screen vignette or changes the authored material/reflection inputs.
function atmosphereTexture(spec) {
  // Half float supports linear filtering in WebGL2 without depending on the
  // optional float32-linear extension. Interpolation avoids horizon bands.
  const width = 256, height = 128, data = new Uint16Array(width * height * 4);
  const sky = new THREE.Color(spec.sky), horizon = new THREE.Color(spec.horizon), ground = new THREE.Color(spec.ground);
  const light = new THREE.Color(spec.light.color), lightDirection = new THREE.Vector3(...spec.light.direction).normalize();
  const direction = new THREE.Vector3(), value = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const theta = Math.PI * (1 - (y + .5) / height);
    for (let x = 0; x < width; x++) {
      const phi = 2 * Math.PI * ((x + .5) / width - .5);
      direction.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
      value.copy(horizon).lerp(direction.y >= 0 ? sky : ground, Math.sqrt(Math.abs(direction.y)));
      const weight = Math.max(0, direction.dot(lightDirection)) ** 8 * spec.light.intensity;
      const offset = (y * width + x) * 4;
      data[offset] = THREE.DataUtils.toHalfFloat(value.r + light.r * weight);
      data[offset + 1] = THREE.DataUtils.toHalfFloat(value.g + light.g * weight);
      data[offset + 2] = THREE.DataUtils.toHalfFloat(value.b + light.b * weight);
      data[offset + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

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
  // Custom presentation shaders must link successfully. A GPU compile failure
  // uses the existing verified fallback instead of silently omitting geometry.
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = () => { throw new Error('The comparison GPU shader could not compile.'); };
  let pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // Clear glazing needs the full-resolution opaque-scene transmission buffer.
  // The half-resolution trial obscured occupied-room detail; actual draw
  // uniforms and browser captures qualify this setting without material edits.
  renderer.transmissionResolutionScale = 1;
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
  const art = payload.artComposition ? createReferenceArt(THREE, payload.artComposition, payload.instances) : null;
  const declaredPointLights = [];
  const groups = { work: new THREE.Group(), economy: new THREE.Group(), event: new THREE.Group() };
  const workGlows = [];
  for (const [name, group] of Object.entries(groups)) { group.name = `review-${name}`; scene.add(group); }
  const ambient = new THREE.HemisphereLight('#d9dee3', '#14171c', 1);
  const key = new THREE.DirectionalLight('#f0e5d0', 2);
  const fill = new THREE.DirectionalLight('#97bfc5', 1);
  key.castShadow = true;
  scene.add(ambient, key, fill, key.target, fill.target);
  for (const row of payload.lights || []) {
    const light = new THREE.PointLight(row.color || '#ffd3a3', (row.intensity ?? 1) * (payload.artComposition?.fixturePolicy.pointIntensityScale ?? 1), row.distance ?? 0, row.decay ?? 2);
    light.name = row.id; light.position.fromArray(row.position); scene.add(light);
    declaredPointLights.push(light);
  }
  let currentView = 'world', disposed = false, ready = false, frame = 0, frameCount = 0, width = 1, height = 1;
  let instanceCount = 0;
  let excludedAssetLights = 0;
  let transmissiveMeshes = 0;
  const authoredGlassMaterials = new Map();
  const activePointLights = [];
  const routeEvidence = { routeCount: 0, pointCount: 0, maxCenterError: 0 };
  let resizeObserver;
  const environmentTargets = new Map();
  const atmosphereTextures = new Map();
  let lightingEvidence = {};
  let presentation;
  let shadowSignature = '', shadowConfigurations = 0, resizeChanges = 0, visible = false;
  let practicalLightMaterials, thinGlassMaterials;

  function schedule() {
    if (disposed || frame || document.hidden) return;
    frame = requestAnimationFrame(() => { frame = 0; render(); });
  }
  function render() {
    if (disposed || !ready || width < 1 || height < 1) return;
    const aspect = camera.aspect;
    const renderWidth = Math.min(width, height * aspect), renderHeight = renderWidth / aspect;
    renderer.setViewport((width - renderWidth) / 2, (height - renderHeight) / 2, renderWidth, renderHeight);
    for (const mesh of workGlows) configureWorkLinkGlow(mesh, presentation.workGlow, renderWidth, renderHeight, scene.fog?.density || 0);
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
    if (rect.width < 1 || rect.height < 1) { visible = false; return; }
    const becameVisible = !visible; visible = true;
    const nextWidth = Math.round(rect.width), nextHeight = Math.round(rect.height);
    const nextRatio = Math.min(devicePixelRatio || 1, 1.5);
    const sizeChanged = nextWidth !== width || nextHeight !== height;
    const ratioChanged = nextRatio !== pixelRatio;
    if (!sizeChanged && !ratioChanged) { if (becameVisible) schedule(); return; }
    width = nextWidth; height = nextHeight; pixelRatio = nextRatio;
    if (ratioChanged) renderer.setPixelRatio(pixelRatio);
    if (sizeChanged) renderer.setSize(width, height, false);
    resizeChanges++;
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
    const sourceLighting = { ...base, ...override, key: { ...base.key, ...override.key }, fill: { ...base.fill, ...override.fill } };
    presentation = resolveBrowserPresentation(currentView, sourceLighting);
    const config = presentation.lighting;
    const background = config.background || '#101c22';
    if (presentation.atmosphere) {
      const atmosphereKey = JSON.stringify(presentation.atmosphere);
      let texture = atmosphereTextures.get(atmosphereKey);
      if (!texture) { texture = atmosphereTexture(presentation.atmosphere); atmosphereTextures.set(atmosphereKey, texture); }
      scene.background = texture;
    } else scene.background = new THREE.Color(background);
    const density = Number.isFinite(config.fogDensity) ? config.fogDensity : .0015;
    scene.fog = density > 0 ? new THREE.FogExp2(config.fogColor || background, density) : null;
    if (typeof config.ambient === 'number') { ambient.intensity = config.ambient; ambient.color.set('#d9dee3'); ambient.groundColor.set('#14171c'); }
    else { ambient.intensity = config.ambient?.intensity ?? .7; ambient.color.set(config.ambient?.color || '#d9dee3'); ambient.groundColor.set(config.ambient?.ground || '#14171c'); }
    setLight(key, config.key, '#f3e7d6', 2.4, [-30, 80, 70]);
    setLight(fill, config.fill, '#86b1bc', .8, [80, 25, -40]);
    const shadow = config.key.shadow || {}, extent = shadow.extent ?? 130;
    const shadowSize = shadow.mapSize ?? 2048;
    const nextShadowSignature = JSON.stringify({
      position: key.position.toArray(), target: key.target.position.toArray(),
      extent, near: shadow.near ?? .1, far: shadow.far ?? 430, mapSize: shadowSize,
      bias: shadow.bias ?? -.00015, normalBias: shadow.normalBias ?? .06,
    });
    // Casting geometry is immutable after construction. Moving the review
    // camera or switching World/Room does not change this directional map.
    if (nextShadowSignature !== shadowSignature) {
      Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: shadow.near ?? .1, far: shadow.far ?? 430 });
      key.shadow.camera.updateProjectionMatrix();
      if (key.shadow.mapSize.x !== shadowSize) { key.shadow.map?.dispose(); key.shadow.map = null; }
      key.shadow.mapSize.set(shadowSize, shadowSize);
      key.shadow.bias = shadow.bias ?? -.00015;
      key.shadow.normalBias = shadow.normalBias ?? .06;
      renderer.shadowMap.needsUpdate = true;
      shadowSignature = nextShadowSignature; shadowConfigurations++;
    }
    if (config.environment) {
      const environmentKey = JSON.stringify(config.environment);
      let target = environmentTargets.get(environmentKey);
      if (!target) {
        const texture = environmentTexture(config.environment), generator = new THREE.PMREMGenerator(renderer);
        try { target = generator.fromEquirectangular(texture); environmentTargets.set(environmentKey, target); }
        finally { texture.dispose(); generator.dispose(); }
      }
      scene.environment = target.texture;
      scene.environmentIntensity = config.environment.intensity;
    } else { scene.environment = null; }
    renderer.toneMapping = presentation.toneMapping === 'AgX' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = config.exposure ?? 1;
    lightingEvidence = {
      shadows: true, shadowMapSize: shadowSize, shadowExtent: extent,
      environment: Boolean(scene.environment), environmentIntensity: scene.environmentIntensity,
      keyIntensity: key.intensity, fillIntensity: fill.intensity,
      ambientColor: `#${ambient.color.getHexString()}`, ambientIntensity: ambient.intensity,
      exposure: renderer.toneMappingExposure, fogColor: scene.fog ? `#${scene.fog.color.getHexString()}` : null,
      fogDensity: scene.fog?.density || 0, pointLights: [...activePointLights], excludedAssetLights,
    };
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
    art?.dispose();
    authoredGlassMaterials.clear();
    for (const target of environmentTargets.values()) target.dispose();
    environmentTargets.clear();
    for (const texture of atmosphereTextures.values()) texture.dispose();
    atmosphereTextures.clear();
    key.shadow.map?.dispose();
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
    practicalLightMaterials = createPracticalLightMaterialOptimizer();
    thinGlassMaterials = createThinGlassTransmissionOptimizer();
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
      copy.traverse(object => {
        // The comparison owns its declared light rig. Original master fixtures
        // have unbounded ranges and multiply with each placement, producing a
        // green wash. Disable lights only on these copies; retain original
        // nodes, geometry, authored materials and emissive practical surfaces.
        if (object.isLight) { object.visible = false; excludedAssetLights++; return; }
        if (!object.isMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const optimized = materials.map(material => thinGlassMaterials.optimize(practicalLightMaterials.optimize(art ? art.material(instance.assetId, object.name, material) : material), instance.assetId));
        object.material = Array.isArray(object.material) ? optimized : optimized[0];
        const materialPolicy = architecturalMaterialPolicy(optimized);
        object.castShadow = materialPolicy.castShadow;
        if (materialPolicy.transmissive) transmissiveMeshes++;
        const authoredGlass = optimized.filter(material => material?.name === 'Glass_thin_transmission_slate');
        for (const material of authoredGlass) {
          if (!authoredGlassMaterials.has(material)) authoredGlassMaterials.set(material, { assetIds: new Set(), lastDraw: null });
          authoredGlassMaterials.get(material).assetIds.add(instance.assetId);
        }
        if (authoredGlass.length || art) {
          const priorAfterRender = object.onAfterRender;
          object.onAfterRender = function (...args) {
            priorAfterRender.apply(this, args);
            const [activeRenderer, , activeCamera, , material] = args;
            if (activeRenderer !== renderer || activeCamera !== camera) return;
            const uniforms = renderer.properties.get(material).uniforms;
            art?.recordDraw(material, frameCount + 1, currentView, uniforms);
            const evidence = authoredGlassMaterials.get(material);
            if (!evidence) return;
            // Observe only an actual draw of this material. A compiled shader
            // left over from another camera is not current visibility evidence.
            const scalar = name => Number.isFinite(uniforms?.[name]?.value) ? uniforms[name].value : null;
            evidence.lastDraw = {
              frame: frameCount + 1, view: currentView,
              viewport: renderer.getCurrentViewport(new THREE.Vector4()).toArray(),
              drawingBufferSize: renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
              uniforms: {
                roughness: scalar('roughness'), transmission: scalar('transmission'),
                ior: scalar('ior'), thickness: scalar('thickness'),
                transmissionSamplerSize: uniforms?.transmissionSamplerSize?.value?.toArray() ?? null,
              },
            };
          };
        }
        object.receiveShadow = true;
      });
      // The chosen node may sit beneath authored parents. Retain their exact
      // world transform inside a separate, explicit scene-placement wrapper.
      copy.matrix.copy(source.matrixWorld); copy.matrixAutoUpdate = false;
      const placed = new THREE.Group(); placed.name = instance.id;
      placed.position.fromArray(instance.position || [0, 0, 0]);
      placed.rotation.set(...(instance.rotation || [0, 0, 0]));
      const scale = instance.scale ?? [1, 1, 1];
      placed.scale.fromArray(Array.isArray(scale) ? scale : [scale, scale, scale]);
      placed.add(copy); art?.roof(instance, placed); scene.add(placed); instanceCount++;
    }
    art?.endpoints(groups.work);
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
      if (kind === 'work') {
        // The physical tube keeps its authored radius. A one-pixel line on the
        // same exact samples preserves continuous distant visibility under
        // subpixel coverage; normal depth testing still hides occluded links.
        const lineGeometry = new THREE.BufferGeometry().setFromPoints(curve.points);
        const line = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({ color: route.color || GREEN, toneMapped: false, transparent: true, opacity: .72, depthWrite: false }));
        line.name = `${route.id}::continuous-core`;
        groups.work.add(line);
        const glow = createWorkLinkGlow(route.points, route.color || GREEN);
        glow.name = `${route.id}::soft-halo`;
        workGlows.push(glow); groups.work.add(glow);
      }
    }
    for (const plane of payload.eventPlanes || []) {
      const material = new THREE.MeshBasicMaterial({ color: plane.color || '#ff514d', transparent: true, opacity: plane.opacity ?? .1, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const geometry = new THREE.PlaneGeometry(...(plane.size || [3, 5]));
      const mesh = new THREE.Mesh(geometry, material); mesh.name = plane.id;
      mesh.position.fromArray(plane.position); mesh.rotation.set(...(plane.rotation || [0, 0, 0]));
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: plane.color || '#ff514d', transparent: true, opacity: .6, toneMapped: false }));
      mesh.add(edge); groups.event.add(mesh);
    }
    scene.traverseVisible(object => { if (object.isPointLight) activePointLights.push(object.name); });
    ready = true;
    host.dataset.instanceCount = String(instanceCount);
    host.dataset.assetCount = String(assetScenes.size);
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host);
    // Camera, size and initial layer state coalesce into one scheduled draw.
    setCamera('world'); resize();
    if (disposed) throw new DOMException('3D display switched to the exported view.', 'AbortError');
    onStatus('Interactive 3D scene');
    return {
      setCamera,
      setLayer(name, enabled) {
        if (groups[name] && !disposed && groups[name].visible !== Boolean(enabled)) {
          groups[name].visible = Boolean(enabled);
          // New physical fittings share the Work layer, including their shadows.
          if (name === 'work' && art) renderer.shadowMap.needsUpdate = true;
          schedule();
        }
      },
      reset() { setCamera(currentView); },
      zoom,
      resize,
      dispose,
      getFrameEvidence() {
        return {
          view: currentView, frameCount, instances: instanceCount, assetIds: [...assetScenes.keys()], assets: assetScenes.size,
          routes: { ...routeEvidence }, lighting: { ...lightingEvidence },
          presentation: {
            id: presentation.id,
            toneMapping: renderer.toneMapping === THREE.AgXToneMapping ? 'AgX' : 'ACESFilmic',
            background: scene.background?.isTexture ? 'world-space-atmosphere' : 'source-color',
            atmosphere: structuredClone(presentation.atmosphere),
            workGlow: { ...presentation.workGlow, routes: workGlows.length,
              visibleRoutes: groups.work.visible ? workGlows.filter(mesh => mesh.visible).length : 0 },
          },
          rendering: { shadowConfigurations, resizeChanges, transmissiveMeshes,
            transmissionResolutionScale: renderer.transmissionResolutionScale,
            transmissionFilter: thinGlassMaterials?.getEvidence(),
            viewport: renderer.getCurrentViewport(new THREE.Vector4()).toArray(),
            drawingBufferSize: renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
            authoredGlassMaterials: [...authoredGlassMaterials].map(([material, evidence]) => ({
              assetIds: [...evidence.assetIds].sort(), name: material.name,
              roughness: material.roughness, transmission: material.transmission,
              ior: material.ior, thickness: material.thickness,
              clearcoat: material.clearcoat, clearcoatRoughness: material.clearcoatRoughness,
              renderedInCurrentFrame: evidence.lastDraw?.frame === frameCount && evidence.lastDraw?.view === currentView,
              lastDraw: evidence.lastDraw ? structuredClone(evidence.lastDraw) : null,
            })),
            ...practicalLightMaterials?.getEvidence() },
          art: art ? { ...art.evidence(frameCount, currentView), practicalLights: declaredPointLights.map(light => ({ id: light.name, color: `#${light.color.getHexString()}`, intensity: light.intensity })) } : null,
          canvas: { width: canvas.width, height: canvas.height },
          camera: { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov, aspect: camera.aspect },
          layers: { work: groups.work.visible, economy: groups.economy.visible, event: groups.event.visible }, disposed,
        };
      },
    };
  } catch (error) { dispose(); throw error; }
}
