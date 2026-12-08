// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Immutable render inputs and separately scoped review evidence. No native authority.
import { validateArtComposition } from './reference-art-r6.js';
export const APPROVED_REFERENCES = Object.freeze({
  'ref-room': Object.freeze({ bytes: 157242, sha256: 'c0d0ed0a2322126fa99104f33989c542c5d4ba945687f7c781694d12bb766c79' }),
  'ref-world': Object.freeze({ bytes: 509261, sha256: 'b0f434b8804c4967f6d27c76ac888911f00e4cbe42cfbd4d03c451b4480ec78b' }),
});
export const ORIGINAL_MASTERS = Object.freeze({ bytes: 21328124, sha256: 'e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0' });
export const CAMERA_VIEWS = Object.freeze(['world', 'room', 'interior', 'neutral']);
const ROLES = new Set(['scene', 'model', 'model-part', 'ref-room', 'ref-world']);
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
function demand(ok, message) { if (!ok) throw new Error(`Reference integrity: ${message}`); }
function object(value, label) { demand(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`); }
function id(value, label) { demand(typeof value === 'string' && ID.test(value), `${label} is invalid`); }
function hash(value, label) { demand(typeof value === 'string' && HASH.test(value), `${label} must be a SHA-256`); }
function noProduction(value) { demand(value.productionApproved === false && value.installed === false, 'production approval and installation must remain false'); }
function noProductionClaim(value) { for (const key of ['productionApproved', 'installed']) demand(value[key] === undefined || value[key] === false, 'records cannot grant production approval or installation'); }
function finite(value, label) { demand(typeof value === 'number' && Number.isFinite(value), `${label} must be finite`); }
function vector(value, label, positive = false) {
  demand(Array.isArray(value) && value.length === 3, `${label} must have three coordinates`);
  for (const number of value) { finite(number, label); if (positive) demand(number > 0, `${label} must be positive`); }
}
function unique(values, label) { demand(new Set(values).size === values.length, `${label} contains a duplicate`); }
function sameSet(actual, expected, label) {
  unique(actual, label); demand(actual.length === expected.length && actual.every(value => expected.includes(value)), `${label} has missing or unknown entries`);
}
function safeURL(value) {
  demand(typeof value === 'string' && /^[A-Za-z0-9._/-]+$/.test(value) && !value.startsWith('/') && !value.includes('//') && value.split('/').every(part => part && part !== '.' && part !== '..'), 'file URL must be a safe path relative to the web root');
}
function bytes(value) {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  throw new Error('Reference integrity: reader must return bytes');
}
export function canonicalJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') { finite(value, 'canonical value'); return JSON.stringify(value); }
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  object(value, 'canonical value');
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`).join(',')}}`;
}
export async function sha256Hex(value) {
  const input = typeof value === 'string' ? encoder.encode(value) : bytes(value);
  demand(globalThis.crypto?.subtle, 'SHA-256 requires a secure browser context or supported Node.js');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', input)), item => item.toString(16).padStart(2, '0')).join('');
}
function fileRecord(file, { role = false } = {}) {
  object(file, 'file'); id(file.id, 'file ID'); safeURL(file.url); hash(file.sha256, `${file.id} hash`);
  demand(Number.isSafeInteger(file.bytes) && file.bytes > 0 && file.bytes <= 256 * 1024 * 1024, `${file.id} byte length is invalid`);
  demand(typeof file.mimeType === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(file.mimeType), `${file.id} MIME type is invalid`);
  if (role) demand(ROLES.has(file.role), `${file.id} role is invalid`);
}
function cameraRecord(camera, label) {
  object(camera, label); vector(camera.position, `${label} position`); vector(camera.target, `${label} target`);
  for (const field of ['fov', 'near', 'far']) finite(camera[field], `${label} ${field}`);
  demand(camera.fov > 0 && camera.fov < 180 && camera.near > 0 && camera.far > camera.near, `${label} projection is invalid`);
  demand(camera.position.some((v, i) => v !== camera.target[i]), `${label} position equals target`);
  if (camera.aspect !== undefined) { finite(camera.aspect, `${label} aspect`); demand(camera.aspect > 0, `${label} aspect must be positive`); }
  if (camera.up !== undefined) { vector(camera.up, `${label} up`); demand(camera.up.some(value => value !== 0), `${label} up vector is zero`); }
  if (camera.lighting !== undefined) lightingRecord(camera.lighting);
}
function color(value, label) { demand(typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value), `${label} must be an RGB hex color`); }
function nonnegative(value, label) { finite(value, label); demand(value >= 0, `${label} must not be negative`); }
function lightingRecord(lighting) {
  object(lighting, 'lighting');
  for (const key of ['background', 'fogColor']) if (lighting[key] !== undefined) color(lighting[key], key);
  for (const key of ['fogDensity', 'exposure']) if (lighting[key] !== undefined) nonnegative(lighting[key], key);
  if (lighting.ambient !== undefined) {
    if (typeof lighting.ambient === 'number') nonnegative(lighting.ambient, 'ambient');
    else { object(lighting.ambient, 'ambient'); nonnegative(lighting.ambient.intensity, 'ambient intensity'); for (const key of ['color', 'ground']) if (lighting.ambient[key] !== undefined) color(lighting.ambient[key], `ambient ${key}`); }
  }
  if (lighting.environment !== undefined) {
    const environment = lighting.environment; object(environment, 'environment');
    nonnegative(environment.intensity, 'environment intensity'); demand(environment.intensity <= 16, 'environment intensity exceeds supported range');
    for (const key of ['sky', 'horizon', 'ground']) color(environment[key], `environment ${key}`);
    demand(Array.isArray(environment.panels) && environment.panels.length <= 4, 'environment supports at most four reflection panels');
    for (const panel of environment.panels) {
      object(panel, 'reflection panel'); vector(panel.direction, 'reflection panel direction');
      demand(panel.direction.some(value => value !== 0), 'reflection panel direction is zero');
      for (const key of ['width', 'height']) { finite(panel[key], `reflection panel ${key}`); demand(panel[key] >= .02 && panel[key] <= 1.5, `reflection panel ${key} is invalid`); }
      color(panel.color, 'reflection panel color'); nonnegative(panel.intensity, 'reflection panel intensity'); demand(panel.intensity <= 64, 'reflection panel intensity exceeds supported range');
    }
  }
  for (const key of ['key', 'fill']) if (lighting[key] !== undefined) {
    const light = lighting[key]; object(light, `${key} light`); color(light.color, `${key} light color`); nonnegative(light.intensity, `${key} light intensity`); vector(light.position, `${key} light position`);
    if (light.target !== undefined) vector(light.target, `${key} light target`);
    if (light.shadow !== undefined) {
      demand(key === 'key', 'only the key light supports shadows'); const shadow = light.shadow; object(shadow, 'key shadow');
      for (const field of ['extent', 'near', 'far', 'bias', 'normalBias', 'mapSize']) finite(shadow[field], `key shadow ${field}`);
      demand(shadow.extent > 0 && shadow.extent <= 500 && shadow.near > 0 && shadow.far > shadow.near && shadow.far <= 2000, 'key shadow bounds are invalid');
      demand([512, 1024, 2048].includes(shadow.mapSize), 'key shadow map size is unsupported');
      demand(Math.abs(shadow.bias) <= .01 && shadow.normalBias >= 0 && shadow.normalBias <= 1, 'key shadow bias is invalid');
    }
  }
}
export async function computeCameraDigests(cameras) {
  object(cameras, 'cameras'); sameSet(Object.keys(cameras), CAMERA_VIEWS, 'camera views');
  return Object.fromEntries(await Promise.all(CAMERA_VIEWS.map(async name => {
    cameraRecord(cameras[name], `camera ${name}`);
    return [name, await sha256Hex(canonicalJSON(cameras[name]))];
  })));
}
export function verifyAssetManifest(manifest) {
  object(manifest, 'asset manifest'); demand(manifest.format === 'spawn-reference-assets/v1', 'unsupported asset manifest');
  id(manifest.id, 'candidate ID'); id(manifest.sceneId, 'scene ID'); noProduction(manifest);
  demand(Array.isArray(manifest.files) && manifest.files.length >= 3 && manifest.files.length <= 64, 'manifest file inventory is invalid');
  manifest.files.forEach(file => fileRecord(file, { role: true }));
  unique(manifest.files.map(f => f.id), 'manifest file IDs'); unique(manifest.files.map(f => f.url), 'manifest file URLs');
  const scenes = manifest.files.filter(file => file.role === 'scene');
  demand(scenes.length === 1 && scenes[0].id === manifest.sceneId && scenes[0].mimeType === 'application/json', 'manifest must identify one JSON scene');
  for (const [role, original] of Object.entries(APPROVED_REFERENCES)) {
    const files = manifest.files.filter(file => file.role === role);
    demand(files.length === 1, `exactly one ${role} is required`);
    demand(files[0].bytes === original.bytes && files[0].sha256 === original.sha256, `${role} approved reference changed`);
  }
  object(manifest.cameraDigests, 'camera digests'); sameSet(Object.keys(manifest.cameraDigests), CAMERA_VIEWS, 'camera digest views');
  Object.entries(manifest.cameraDigests).forEach(([name, digest]) => hash(digest, `camera ${name}`));
  return manifest;
}
function renderBinding(manifest) {
  return { format: 'spawn-reference-render-input/v1', id: manifest.id, sceneId: manifest.sceneId,
    files: manifest.files.map(({ id, role, bytes, sha256, mimeType }) => ({ id, role, bytes, sha256, mimeType })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), cameraDigests: manifest.cameraDigests };
}
export async function computeRenderInputDigest(manifest) {
  verifyAssetManifest(manifest); return sha256Hex(canonicalJSON(renderBinding(manifest)));
}
async function verifyFile(file, readBytes) {
  const data = bytes(await readBytes(file));
  demand(data.byteLength === file.bytes, `${file.id} byte length mismatch`);
  demand(await sha256Hex(data) === file.sha256, `${file.id} SHA-256 mismatch`);
  return data;
}
function parseJSON(data, label) {
  try { return JSON.parse(decoder.decode(data)); } catch { throw new Error(`Reference integrity: ${label} is not valid UTF-8 JSON`); }
}
function glbJSON(data, label) {
  demand(data.byteLength >= 20, `${label} GLB is truncated`);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  demand(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === data.byteLength, `${label} GLB header is invalid`);
  const jsonLength = view.getUint32(12, true);
  demand(view.getUint32(16, true) === 0x4e4f534a && jsonLength > 0 && jsonLength % 4 === 0 && 20 + jsonLength <= data.byteLength, `${label} GLB JSON chunk is invalid`);
  const gltf = parseJSON(data.subarray(20, 20 + jsonLength), `${label} GLB JSON`);
  demand(gltf.asset?.version === '2.0', `${label} glTF version is invalid`);
  for (const resource of [...(gltf.buffers || []), ...(gltf.images || [])]) {
    demand(resource.uri === undefined || (typeof resource.uri === 'string' && resource.uri.startsWith('data:')), `${label} GLB has an external dependency`);
  }
  let cursor = 20 + jsonLength;
  while (cursor < data.byteLength) {
    demand(cursor + 8 <= data.byteLength, `${label} GLB chunk is truncated`);
    const length = view.getUint32(cursor, true); demand(length % 4 === 0 && cursor + 8 + length <= data.byteLength, `${label} GLB chunk length is invalid`); cursor += 8 + length;
  }
  return gltf;
}
function validateScene(scene, manifest) {
  object(scene, 'scene'); demand(scene.format === 'spawn-reference-scene/v1' && scene.id === manifest.id, 'scene format or candidate identity mismatch');
  noProductionClaim(scene);
  demand(scene.coordinateSystem === 'glTF-Y-up', 'scene coordinate system must be glTF-Y-up');
  demand(Array.isArray(scene.dependencies), 'scene dependencies must be explicit');
  sameSet(scene.dependencies, manifest.files.filter(f => f.id !== manifest.sceneId).map(f => f.id), 'scene dependencies');
  demand(Array.isArray(scene.assets) && scene.assets.length > 0, 'scene assets are required');
  unique(scene.assets.map(asset => asset.id), 'asset IDs');
  const dependencies = new Map(manifest.files.map(file => [file.id, file])), used = [];
  for (const asset of scene.assets) {
    id(asset.id, 'asset ID'); demand(['glb', 'glb-parts'].includes(asset.type), `${asset.id} asset type is invalid`);
    if (asset.type === 'glb') { demand(dependencies.get(asset.dependencyId)?.role === 'model', `${asset.id} model dependency is missing`); used.push(asset.dependencyId); }
    else {
      demand(Array.isArray(asset.parts) && asset.parts.length > 0, `${asset.id} part list is empty`); unique(asset.parts, `${asset.id} parts`);
      for (const part of asset.parts) demand(dependencies.get(part)?.role === 'model-part', `${asset.id} model part is missing`);
      demand(Number.isSafeInteger(asset.bytes) && asset.bytes > 0, `${asset.id} assembled byte length is invalid`); hash(asset.sha256, `${asset.id} assembled hash`); used.push(...asset.parts);
    }
  }
  sameSet(used, manifest.files.filter(f => ['model', 'model-part'].includes(f.role)).map(f => f.id), 'used model dependencies');
  const masters = scene.assets.find(asset => asset.id === 'masters');
  demand(masters?.type === 'glb-parts' && masters.bytes === ORIGINAL_MASTERS.bytes && masters.sha256 === ORIGINAL_MASTERS.sha256, 'original architectural masters must remain unchanged');
  demand(Array.isArray(scene.instances) && scene.instances.length > 0, 'scene instances are required'); unique(scene.instances.map(item => item.id), 'instance IDs');
  for (const instance of scene.instances) {
    id(instance.id, 'instance ID'); demand(scene.assets.some(asset => asset.id === instance.assetId), `${instance.id} asset is missing`);
    vector(instance.position, `${instance.id} position`); vector(instance.rotation, `${instance.id} rotation`); vector(instance.scale, `${instance.id} scale`, true);
    if (instance.node !== undefined) demand(typeof instance.node === 'string' && instance.node.length > 0, `${instance.id} node is invalid`);
  }
  demand(Array.isArray(scene.routes), 'scene routes must be explicit'); unique(scene.routes.map(route => route.id), 'route IDs');
  for (const route of scene.routes) {
    id(route.id, 'route ID'); demand(['work', 'economy', 'event'].includes(route.kind), `${route.id} kind is invalid`);
    demand(Array.isArray(route.points) && route.points.length >= 2, `${route.id} needs at least two points`); route.points.forEach(point => vector(point, `${route.id} point`));
    finite(route.radius, `${route.id} radius`); demand(route.radius > 0, `${route.id} radius must be positive`);
  }
  lightingRecord(scene.lighting);
  if (scene.lights !== undefined) {
    demand(Array.isArray(scene.lights) && scene.lights.length <= 6, 'scene supports at most six practical lights'); unique(scene.lights.map(light => light.id), 'practical light IDs');
    for (const light of scene.lights) {
      id(light.id, 'practical light ID'); demand(light.type === 'point', 'practical lights must be point lights'); vector(light.position, `${light.id} position`); color(light.color, `${light.id} color`);
      nonnegative(light.intensity, `${light.id} intensity`); nonnegative(light.distance, `${light.id} distance`); demand(light.decay === 2, `${light.id} decay must remain two`);
    }
  }
  if (scene.revision === 6) demand(scene.artComposition !== undefined, 'revision 6 requires its shared art composition');
  if (scene.artComposition !== undefined) validateArtComposition(scene.artComposition, scene.instances, scene.routes);
}
export async function verifyScenePackage(manifest, readBytes) {
  verifyAssetManifest(manifest); demand(typeof readBytes === 'function', 'a byte reader is required');
  // Read and hash the exact scene bytes before parsing them; equivalent parsed
  // JSON or a second unverified URL fetch cannot replace this payload.
  const sceneFile = manifest.files.find(file => file.id === manifest.sceneId);
  const sceneBytes = await verifyFile(sceneFile, readBytes), scene = parseJSON(sceneBytes, 'scene');
  validateScene(scene, manifest);
  const cameraDigests = await computeCameraDigests(scene.cameras);
  demand(canonicalJSON(cameraDigests) === canonicalJSON(manifest.cameraDigests), 'scene camera binding mismatch');
  const files = new Map([[sceneFile.id, sceneBytes]]);
  await Promise.all(manifest.files.filter(file => file.id !== manifest.sceneId).map(async file => files.set(file.id, await verifyFile(file, readBytes))));
  const assets = new Map(), gltf = new Map();
  for (const asset of scene.assets) {
    let payload;
    if (asset.type === 'glb') payload = files.get(asset.dependencyId);
    else {
      const parts = asset.parts.map(part => files.get(part)), total = parts.reduce((sum, part) => sum + part.byteLength, 0);
      demand(total === asset.bytes, `${asset.id} assembled byte length mismatch`);
      payload = new Uint8Array(total); let offset = 0; for (const part of parts) { payload.set(part, offset); offset += part.byteLength; }
      demand(await sha256Hex(payload) === asset.sha256, `${asset.id} assembled SHA-256 mismatch`);
    }
    gltf.set(asset.id, glbJSON(payload, asset.id)); assets.set(asset.id, payload);
  }
  for (const instance of scene.instances) if (instance.node !== undefined) demand((gltf.get(instance.assetId).nodes || []).filter(node => node.name === instance.node).length === 1, `${instance.id} named node is missing or ambiguous`);
  return { scene, manifest, files, assets, cameraDigests, renderInputDigest: await computeRenderInputDigest(manifest) };
}
export async function verifyReviewImages(record, verified, readBytes) {
  object(record, 'review images'); demand(record.format === 'spawn-reference-review-images/v1', 'unsupported review image record');
  noProductionClaim(record);
  demand(record.approval === 'pending', 'render proofs cannot grant visual or production approval');
  demand(record.renderInputDigest === verified.renderInputDigest, 'render proof source is stale');
  demand(canonicalJSON(record.cameraDigests) === canonicalJSON(verified.cameraDigests), 'render proof camera set is stale');
  demand(Array.isArray(record.images), 'review image inventory is missing');
  sameSet(record.images.map(item => item.view), CAMERA_VIEWS, 'review image views'); unique(record.images.map(item => item.id), 'review image IDs'); unique(record.images.map(item => item.url), 'review image URLs');
  const result = new Map();
  await Promise.all(record.images.map(async row => {
    fileRecord(row); demand(row.mimeType.startsWith('image/'), `${row.id} must be an image`);
    demand(row.cameraDigest === verified.cameraDigests[row.view], `${row.id} camera is stale`);
    result.set(row.view, { record: row, bytes: await verifyFile(row, readBytes) });
  }));
  return result;
}
export async function computeBrowserInputDigest(record) {
  object(record, 'browser inputs'); demand(record.format === 'spawn-reference-browser-inputs/v1', 'unsupported browser input record'); hash(record.renderInputDigest, 'browser render binding');
  noProductionClaim(record);
  demand(Array.isArray(record.files) && record.files.length > 0, 'browser input files are required'); record.files.forEach(file => fileRecord(file));
  unique(record.files.map(file => file.id), 'browser file IDs'); unique(record.files.map(file => file.url), 'browser file URLs');
  demand(record.files.some(file => file.id === 'file-reference.html'), 'browser inputs require the exact frozen HTML entry');
  demand(record.files.every(file => !/(?:review-record|browser-inputs)\.json$/.test(file.url)), 'mutable review records and the browser receipt cannot hash themselves');
  for (const file of record.files) {
    // Managed hosts may inject their own controls into HTML. Verify the exact
    // committed entry through its frozen text snapshot; never strip host code
    // or pretend the transformed live document has the source byte identity.
    demand(!/\.html?$/i.test(file.url), 'HTML source must use its explicit frozen entry snapshot');
    if (file.sourceUrl !== undefined || file.role !== undefined || file.url === 'reference/entry-source.txt' || file.id === 'file-reference.html') {
      demand(file.id === 'file-reference.html' && file.url === 'reference/entry-source.txt' && file.sourceUrl === 'reference.html' && file.role === 'entry-source' && file.mimeType === 'text/plain', 'entry source snapshot mapping is invalid');
    }
  }
  return sha256Hex(canonicalJSON({ format: 'spawn-reference-browser-input/v1', renderInputDigest: record.renderInputDigest,
    files: record.files.map(({ id, url, bytes, sha256, mimeType, sourceUrl, role }) => ({ id, url, bytes, sha256, mimeType, ...(sourceUrl === undefined ? {} : { sourceUrl, role }) })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) }));
}
export async function verifyBrowserInputs(record, verified, readBytes) {
  const browserInputDigest = await computeBrowserInputDigest(record);
  demand(record.renderInputDigest === verified.renderInputDigest, 'browser render binding is stale');
  const files = new Map(); await Promise.all(record.files.map(async file => files.set(file.id, await verifyFile(file, readBytes))));
  return { browserInputDigest, files };
}
export function verifyReviewRecord(record, verified) {
  object(record, 'review record'); demand(record.format === 'spawn-reference-review/v1' && record.id === verified.manifest.id, 'review identity mismatch'); noProduction(record);
  demand(['pending', 'changes-requested', 'accepted'].includes(record.visualStatus), 'visual review status is invalid');
  for (const key of ['decisions', 'renderEvidence', 'browserEvidence']) demand(Array.isArray(record[key]), `${key} must be an array`);
  unique(record.renderEvidence.map(entry => entry.id), 'render evidence IDs'); unique(record.browserEvidence.map(entry => entry.id), 'browser evidence IDs');
  for (const entry of [...record.renderEvidence, ...record.browserEvidence]) {
    id(entry.id, 'evidence ID'); hash(entry.renderInputDigest, 'evidence render binding'); demand(['pass', 'fail'].includes(entry.result), 'evidence result must be pass or fail');
  }
  for (const entry of record.renderEvidence) { demand(CAMERA_VIEWS.includes(entry.view), 'render evidence view is invalid'); hash(entry.cameraDigest, 'render evidence camera binding'); }
  for (const entry of record.browserEvidence) hash(entry.browserInputDigest, 'browser evidence input binding');
  for (const decision of record.decisions) {
    demand(['room-fidelity', 'cluster-composition', 'interface'].includes(decision.scope), 'decision scope is invalid');
    demand(['pending', 'accepted', 'changes-requested'].includes(decision.outcome), 'decision outcome is invalid');
    hash(decision.renderInputDigest, 'decision render binding');
    if (decision.scope === 'interface') hash(decision.browserInputDigest, 'decision browser binding');
    demand(typeof decision.reviewer === 'string' && decision.reviewer.trim().length > 0, 'decision reviewer is required');
  }
  if (record.visualStatus === 'accepted') for (const scope of ['room-fidelity', 'cluster-composition']) demand(record.decisions.some(decision => decision.scope === scope && decision.outcome === 'accepted'), 'accepted visual status requires explicit room and cluster decisions');
  return record;
}
export function evidenceStatus(record, current) {
  verifyReviewRecord(record, { manifest: { id: record.id }, ...current });
  const render = record.renderEvidence.map(entry => ({ ...entry, current: entry.renderInputDigest === current.renderInputDigest && entry.cameraDigest === current.cameraDigests[entry.view] }));
  const browser = record.browserEvidence.map(entry => ({ ...entry, current: entry.renderInputDigest === current.renderInputDigest && entry.browserInputDigest === current.browserInputDigest }));
  const decisions = record.decisions.map(entry => ({ ...entry, current: entry.renderInputDigest === current.renderInputDigest && (entry.scope !== 'interface' || entry.browserInputDigest === current.browserInputDigest) }));
  const acceptedCurrent = ['room-fidelity', 'cluster-composition'].every(scope => decisions.some(entry => entry.scope === scope && entry.outcome === 'accepted' && entry.current));
  const visualStatus = record.visualStatus === 'accepted' && !acceptedCurrent ? 'pending' : record.visualStatus;
  return { render, browser, decisions, visualStatus, productionApproved: false, installed: false };
}
