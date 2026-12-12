// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectReferenceRuntimeFiles, buildBrowserInputs } from './check-reference-package.mjs';
import {
  APPROVED_REFERENCES, ORIGINAL_MASTERS, CAMERA_VIEWS, canonicalJSON, sha256Hex,
  computeCameraDigests, verifyAssetManifest, computeRenderInputDigest,
  verifyScenePackage, verifyReviewImages, computeBrowserInputDigest,
  verifyBrowserInputs, verifyReviewRecord, evidenceStatus,
} from '../web/reference/integrity.js';

const encode = value => new TextEncoder().encode(value);
const clone = value => structuredClone(value);
function glb(gltf = { asset: { version: '2.0' }, nodes: [{ name: 'fixture-node' }], scenes: [{ nodes: [0] }], scene: 0 }) {
  const json = encode(JSON.stringify(gltf)), size = Math.ceil(json.length / 4) * 4;
  const data = new Uint8Array(20 + size), header = new DataView(data.buffer);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, data.length, true);
  header.setUint32(12, size, true); header.setUint32(16, 0x4e4f534a, true); data.fill(32, 20); data.set(json, 20); return data;
}
const retained = new Map();
for (const [id, path] of [
  ['ref-room', 'reference/approved-room.webp'], ['ref-world', 'reference/approved-world.jpg'],
  ['masters-part01', 'assets/cluster-02-web.part01.bin'], ['masters-part02', 'assets/cluster-02-web.part02.bin'], ['masters-part03', 'assets/cluster-02-web.part03.bin'],
]) retained.set(id, new Uint8Array(await readFile(new URL(`../web/${path}`, import.meta.url))));

async function descriptor(id, url, data, role, mimeType) { return { id, url, bytes: data.length, sha256: await sha256Hex(data), role, mimeType }; }
const defaultCamera = { position: [20, 14, 30], target: [0, 4, 0], fov: 45, near: 0.1, far: 1000 };
async function fixture() {
  const data = new Map(retained); data.set('grain-model', glb()); data.set('cluster-kit', glb());
  const files = [];
  for (const [id, payload] of data) {
    const role = id.startsWith('ref-') ? id : id.startsWith('masters-') ? 'model-part' : 'model';
    const url = id === 'ref-room' ? 'reference/approved-room.webp' : id === 'ref-world' ? 'reference/approved-world.jpg' : id.startsWith('masters-') ? `assets/cluster-02-web.${id.slice(8)}.bin` : `assets/reference-r3/${id}.glb`;
    const mime = role === 'model' ? 'model/gltf-binary' : role === 'model-part' ? 'application/octet-stream' : id === 'ref-room' ? 'image/webp' : 'image/jpeg';
    files.push(await descriptor(id, url, payload, role, mime));
  }
  const scene = {
    format: 'spawn-reference-scene/v1', id: 'grain-cluster-r3', coordinateSystem: 'glTF-Y-up', dependencies: files.map(f => f.id),
    assets: [{ id: 'grain', type: 'glb', dependencyId: 'grain-model' }, { id: 'kit', type: 'glb', dependencyId: 'cluster-kit' }, { id: 'masters', type: 'glb-parts', parts: ['masters-part01', 'masters-part02', 'masters-part03'], ...ORIGINAL_MASTERS }],
    instances: [{ id: 'grain-room', assetId: 'grain', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, { id: 'originals', assetId: 'masters', position: [40, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    cameras: Object.fromEntries(CAMERA_VIEWS.map(view => [view, clone(defaultCamera)])), routes: [], lighting: { background: '#101717', ambient: 1, fogDensity: 0.003, key: { color: '#ffffff', intensity: 2, position: [10, 20, 30] } },
  };
  const manifest = { format: 'spawn-reference-assets/v1', id: scene.id, sceneId: 'scene-r3', productionApproved: false, installed: false, files, cameraDigests: await computeCameraDigests(scene.cameras) };
  const result = { scene, manifest, data, read: async file => { assert.ok(result.data.has(file.id), `Unexpected fetch ${file.id}`); return result.data.get(file.id); } };
  await rebindScene(result); return result;
}
async function rebindScene(f) {
  const payload = encode(JSON.stringify(f.scene, null, 2) + '\n'); f.data.set('scene-r3', payload);
  const row = await descriptor('scene-r3', 'reference/scene-r3.json', payload, 'scene', 'application/json');
  f.manifest.files = [...f.manifest.files.filter(file => file.id !== 'scene-r3'), row];
  f.manifest.cameraDigests = await computeCameraDigests(f.scene.cameras);
}
const initial = await fixture(), verified = await verifyScenePackage(initial.manifest, initial.read);
const runtime = encode('export const revision = 1;\n');
const runtimeRow = await descriptor('app', 'reference/app.js', runtime, undefined, 'text/javascript'); delete runtimeRow.role;
const entrySource = encode('<!doctype html><script type="module" src="./reference/app.js"></script>\n');
const entryRow = { id:'file-reference.html',url:'reference/entry-source.txt',sourceUrl:'reference.html',role:'entry-source',mimeType:'text/plain',bytes:entrySource.length,sha256:await sha256Hex(entrySource) };
const browserInputs = { format: 'spawn-reference-browser-inputs/v1', renderInputDigest: verified.renderInputDigest, files: [runtimeRow,entryRow] };
const browserInputDigest = await computeBrowserInputDigest(browserInputs);
const current = { ...verified, browserInputDigest };
function review() {
  return { format: 'spawn-reference-review/v1', id: initial.scene.id, productionApproved: false, installed: false, visualStatus: 'pending', decisions: [],
    renderEvidence: CAMERA_VIEWS.map(view => ({ id: `render-${view}`, result: 'pass', view, renderInputDigest: verified.renderInputDigest, cameraDigest: verified.cameraDigests[view] })),
    browserEvidence: [{ id: 'browser-qa', result: 'pass', renderInputDigest: verified.renderInputDigest, browserInputDigest }] };
}

test('frozen HTML entry remains exact source bytes and corruption fails before use', async () => {
  const data = encode('<!doctype html><title>Frozen entry</title>\n');
  const row = { id:'file-reference.html',url:'reference/entry-source.txt',sourceUrl:'reference.html',role:'entry-source',mimeType:'text/plain',bytes:data.length,sha256:await sha256Hex(data) };
  const record = {format:'spawn-reference-browser-inputs/v1',renderInputDigest:verified.renderInputDigest,files:[row]};
  const correct = await verifyBrowserInputs(record,verified,async()=>data); assert.equal(correct.files.size,1);
  const corrupt = new Uint8Array(data);corrupt[0]^=1;await assert.rejects(verifyBrowserInputs(record,verified,async()=>corrupt),/SHA-256 mismatch/);
  await assert.rejects(computeBrowserInputDigest({...record,files:[{...row,sourceUrl:'another.html'}]}),/snapshot mapping is invalid/);
  await assert.rejects(computeBrowserInputDigest({...record,files:[{...row,url:'reference.html'}]}),/explicit frozen entry snapshot/);
});
test('removing the entire frozen entry descriptor cannot bypass mandatory source verification', async () => {
  const record = clone(browserInputs);record.files = record.files.filter(file=>file.id!=='file-reference.html');
  let reads=0;await assert.rejects(verifyBrowserInputs(record,verified,async()=>{reads++;return runtime;}),/require the exact frozen HTML entry/);
  assert.equal(reads,0);
});
test('runtime inventory derives imports from HTML and refuses a stale entry snapshot', async () => {
  const root=await mkdtemp(path.join(os.tmpdir(),'reference-entry-'));
  try {
    await mkdir(path.join(root,'reference'));
    const source=encode('<!doctype html><script type="module" src="./reference/app.js"></script>\n');
    await writeFile(path.join(root,'reference.html'),source);await writeFile(path.join(root,'reference/entry-source.txt'),source);
    await writeFile(path.join(root,'reference/app.js'),'export const frozen = true;\n');
    const proofs=encode(JSON.stringify({renderInputDigest:verified.renderInputDigest,images:[]}));await writeFile(path.join(root,'reference/review-images.json'),proofs);
    const actual=await buildBrowserInputs(root,verified.renderInputDigest),entry=actual.files.find(file=>file.id==='file-reference.html');
    assert.equal(entry.url,'reference/entry-source.txt');assert.equal(entry.sourceUrl,'reference.html');assert.equal(entry.role,'entry-source');assert.equal(entry.sha256,await sha256Hex(source));
    assert.ok(actual.files.some(file=>file.url==='reference/app.js'));assert.ok(actual.files.every(file=>file.url!=='reference.html'));
    await writeFile(path.join(root,'reference/entry-source.txt'),'stale snapshot\n');
    await assert.rejects(buildBrowserInputs(root,verified.renderInputDigest),/snapshot differs from committed/);
    const staged=await buildBrowserInputs(root,verified.renderInputDigest,proofs,source);assert.equal(canonicalJSON(staged),canonicalJSON(actual));
    await writeFile(path.join(root,'reference/entry-source.txt'),source);await writeFile(path.join(root,'reference.html'),Buffer.concat([source,Buffer.from('<!-- changed authoring input -->')]));
    await assert.rejects(buildBrowserInputs(root,verified.renderInputDigest),/snapshot differs from committed/);
  } finally {await rm(root,{recursive:true,force:true});}
});

test('valid package mounts exact masters and approved reference bytes without a second fetch', async () => {
  assert.equal(verified.assets.get('masters').length, ORIGINAL_MASTERS.bytes);
  assert.equal(await sha256Hex(verified.assets.get('masters')), ORIGINAL_MASTERS.sha256);
  for (const [id, pin] of Object.entries(APPROVED_REFERENCES)) assert.equal(await sha256Hex(verified.files.get(id)), pin.sha256);
  const counts = new Map(); await verifyScenePackage(initial.manifest, async file => { counts.set(file.id, (counts.get(file.id) || 0) + 1); return initial.read(file); });
  assert.ok([...counts.values()].every(count => count === 1)); assert.equal(counts.size, initial.manifest.files.length);
});
test('raw scene whitespace changes fail the exact-byte binding', async () => {
  const f = await fixture(); f.data.set('scene-r3', encode(JSON.stringify(f.scene))); await assert.rejects(verifyScenePackage(f.manifest, f.read), /byte length mismatch|SHA-256 mismatch/);
});
test('same-length corrupt scene data fails SHA-256 before JSON interpretation', async () => {
  const f = await fixture(), corrupt = new Uint8Array(f.data.get('scene-r3')); corrupt[0] ^= 1; f.data.set('scene-r3', corrupt);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /scene-r3 SHA-256 mismatch/);
});
test('hash-bound malformed JSON is rejected instead of treated as a scene', async () => {
  const f = await fixture(), corrupt = encode('not JSON'); f.data.set('scene-r3', corrupt);
  Object.assign(f.manifest.files.find(x => x.id === 'scene-r3'), { bytes: corrupt.length, sha256: await sha256Hex(corrupt) });
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /not valid UTF-8 JSON/);
});
test('wrong model bytes fail even when the scene bytes are correct', async () => {
  const f = await fixture(), corrupt = new Uint8Array(f.data.get('grain-model')); corrupt[24] ^= 1; f.data.set('grain-model', corrupt);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /grain-model SHA-256 mismatch/);
});
test('duplicate manifest IDs and duplicate URLs are refused', async () => {
  const f = await fixture(); f.manifest.files.push(clone(f.manifest.files[0])); assert.throws(() => verifyAssetManifest(f.manifest), /duplicate/);
  f.manifest.files.at(-1).id = 'duplicate-url'; assert.throws(() => verifyAssetManifest(f.manifest), /URLs contains a duplicate/);
});
test('scene dependency list rejects duplicates missing and unknown dependencies', async t => {
  for (const mode of ['duplicate', 'missing', 'unknown']) await t.test(mode, async () => {
    const f = await fixture(); if (mode === 'duplicate') f.scene.dependencies.push(f.scene.dependencies[0]); else if (mode === 'missing') f.scene.dependencies.pop(); else f.scene.dependencies.push('unlisted-dependency');
    await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /scene dependencies/);
  });
});
test('unused or missing model dependencies cannot be hidden in a valid manifest', async () => {
  const f = await fixture(); f.scene.assets[0].dependencyId = 'missing-model'; await rebindScene(f);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /model dependency is missing/);
  f.scene.assets[0].dependencyId = 'grain-model'; f.scene.assets = f.scene.assets.filter(x => x.id !== 'kit'); await rebindScene(f);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /used model dependencies/);
});
test('duplicate assembly parts and changed masters authority are refused', async () => {
  const f = await fixture(), master = f.scene.assets.find(x => x.id === 'masters'); master.parts.push(master.parts[0]); await rebindScene(f);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /parts contains a duplicate/);
  master.parts.pop(); master.sha256 = 'a'.repeat(64); await rebindScene(f);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /architectural masters must remain unchanged/);
});
test('corrupt masters part with a new per-part hash still fails the preserved assembled digest', async () => {
  const f = await fixture(), part = new Uint8Array(f.data.get('masters-part03')); part[part.length - 1] ^= 1; f.data.set('masters-part03', part);
  f.manifest.files.find(x => x.id === 'masters-part03').sha256 = await sha256Hex(part);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /masters assembled SHA-256 mismatch/);
});
test('approved reference hashes cannot be silently replaced', async () => {
  const f = await fixture(); f.manifest.files.find(x => x.id === 'ref-room').sha256 = '0'.repeat(64);
  assert.throws(() => verifyAssetManifest(f.manifest), /approved reference changed/);
});
test('approved reference delivery bytes must actually match their retained hashes', async () => {
  const f = await fixture(), payload = new Uint8Array(f.data.get('ref-world')); payload[10] ^= 1; f.data.set('ref-world', payload);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /ref-world SHA-256 mismatch/);
});
test('camera metadata is bound to the parsed scene independently of the scene file hash', async () => {
  const f = await fixture(); f.manifest.cameraDigests.world = 'f'.repeat(64); await assert.rejects(verifyScenePackage(f.manifest, f.read), /camera binding mismatch/);
});
test('camera identity cannot be missing or use invalid projection parameters', async () => {
  const cameras = clone(initial.scene.cameras); delete cameras.neutral; await assert.rejects(computeCameraDigests(cameras), /camera views/);
  cameras.neutral = clone(defaultCamera); cameras.room.near = 0; await assert.rejects(computeCameraDigests(cameras), /projection is invalid/);
});
test('external resource URIs inside an otherwise hash-bound GLB are rejected', async () => {
  const f = await fixture(), payload = glb({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.invalid/hidden.bin', byteLength: 4 }] });
  f.data.set('grain-model', payload); Object.assign(f.manifest.files.find(x => x.id === 'grain-model'), { bytes: payload.length, sha256: await sha256Hex(payload) });
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /external dependency/);
});
test('instance node bindings cannot silently fall back to another asset', async () => {
  const f = await fixture(); f.scene.instances[0].node = 'not-the-requested-node'; await rebindScene(f);
  await assert.rejects(verifyScenePackage(f.manifest, f.read), /named node is missing or ambiguous/);
});
test('paths cannot escape the served root or fetch a remote dependency', async () => {
  for (const url of ['../private.json', '/absolute.json', 'https://example.com/a', 'reference/%2e%2e/secret', 'reference//scene.json', 'reference/a.json?token=x']) {
    const f = await fixture(); f.manifest.files[0].url = url; assert.throws(() => verifyAssetManifest(f.manifest), /safe path/);
  }
});
test('manifest source and review records cannot grant production approval', async () => {
  const f = await fixture(); f.manifest.productionApproved = true; assert.throws(() => verifyAssetManifest(f.manifest), /remain false/);
  const r = review(); r.installed = true; assert.throws(() => verifyReviewRecord(r, current), /remain false/);
  f.manifest.productionApproved = false; f.scene.productionApproved = true; await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /cannot grant/);
});
test('recording review changes leaves the exact render input digest unchanged', async () => {
  const before = canonicalJSON(initial.manifest), digest = await computeRenderInputDigest(initial.manifest), r = review();
  r.visualStatus = 'changes-requested'; r.decisions.push({ scope: 'room-fidelity', outcome: 'changes-requested', reviewer: 'owner', renderInputDigest: digest });
  verifyReviewRecord(r, current); assert.equal(canonicalJSON(initial.manifest), before); assert.equal(await computeRenderInputDigest(initial.manifest), digest);
  assert.ok(evidenceStatus(r, current).render.every(e => e.current));
});
test('a runtime-only correction invalidates browser evidence and interface decisions only', async () => {
  const r = review(); r.decisions = ['room-fidelity', 'cluster-composition', 'interface'].map(scope => ({ scope, outcome: 'accepted', reviewer: 'owner', renderInputDigest: verified.renderInputDigest, ...(scope === 'interface' ? { browserInputDigest } : {}) }));
  const changed = clone(browserInputs), payload = encode('export const revision = 2;\n'); changed.files[0].sha256 = await sha256Hex(payload);
  const next = await computeBrowserInputDigest(changed); assert.notEqual(next, browserInputDigest);
  const result = evidenceStatus(r, { ...current, browserInputDigest: next });
  assert.ok(result.render.every(e => e.current)); assert.ok(result.browser.every(e => !e.current));
  assert.deepEqual(result.decisions.map(x => x.current), [true, true, false]);
  assert.equal(await computeRenderInputDigest(initial.manifest), verified.renderInputDigest);
});
test('geometry or camera change invalidates both render and browser evidence', async () => {
  const f = await fixture(); f.scene.cameras.world.position[0] += 1; await rebindScene(f);
  const next = await verifyScenePackage(f.manifest, f.read); assert.notEqual(next.renderInputDigest, verified.renderInputDigest);
  const result = evidenceStatus(review(), { ...next, browserInputDigest }); assert.ok(result.render.every(e => !e.current)); assert.ok(result.browser.every(e => !e.current));
});
test('an accepted visual label requires explicit decisions and stale decisions become pending', () => {
  const r = review(); r.visualStatus = 'accepted'; assert.throws(() => verifyReviewRecord(r, current), /explicit room and cluster/);
  r.decisions = ['room-fidelity', 'cluster-composition'].map(scope => ({ scope, outcome: 'accepted', reviewer: 'owner', renderInputDigest: verified.renderInputDigest }));
  const accepted = evidenceStatus(r, current); assert.equal(accepted.visualStatus, 'accepted'); assert.equal(accepted.productionApproved, false);
  assert.equal(evidenceStatus(r, { ...current, renderInputDigest: '0'.repeat(64) }).visualStatus, 'pending');
});
test('failed evidence remains failed even with matching hashes', () => {
  const r = review(); r.browserEvidence[0].result = 'fail'; const result = evidenceStatus(r, current);
  assert.equal(result.browser[0].current, true); assert.equal(result.browser[0].result, 'fail'); assert.equal(result.visualStatus, 'pending');
});
test('proof images verify exact bytes and camera bindings without entering the render digest', async () => {
  const payload = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const images = await Promise.all(CAMERA_VIEWS.map(async view => ({ ...await descriptor(`proof-${view}`, `assets/reference-r3/proof-${view}.png`, payload, undefined, 'image/png'), view, cameraDigest: verified.cameraDigests[view] })));
  images.forEach(row => delete row.role);
  const record = { format: 'spawn-reference-review-images/v1', approval: 'pending', renderInputDigest: verified.renderInputDigest, cameraDigests: verified.cameraDigests, images };
  assert.equal((await verifyReviewImages(record, verified, async () => payload)).size, 4);
  const original = await computeRenderInputDigest(initial.manifest);
  const stale = clone(record); stale.images[0].cameraDigest = '0'.repeat(64); await assert.rejects(verifyReviewImages(stale, verified, async () => payload), /camera is stale/);
  await assert.rejects(verifyReviewImages(record, verified, async () => new Uint8Array(payload.length)), /SHA-256 mismatch/);
  const wrong = clone(record); wrong.renderInputDigest = '0'.repeat(64); await assert.rejects(verifyReviewImages(wrong, verified, async () => payload), /source is stale/);
  const missing = clone(record); missing.images.pop(); await assert.rejects(verifyReviewImages(missing, verified, async () => payload), /review image views/);
  assert.equal(await computeRenderInputDigest(initial.manifest), original);
});
test('browser inventory verifies runtime bytes and excludes review/self hashing cycles', async () => {
  const result = await verifyBrowserInputs(browserInputs, verified, async file => file.id === 'file-reference.html' ? entrySource : runtime); assert.equal(result.browserInputDigest, browserInputDigest);
  await assert.rejects(verifyBrowserInputs(browserInputs, verified, async () => encode('wrong runtime')), /mismatch/);
  for (const name of ['review-record', 'browser-inputs']) {
    const record = clone(browserInputs); record.files[0].url = `reference/${name}.json`; await assert.rejects(computeBrowserInputDigest(record), /cannot hash themselves/);
  }
  const proofBinding = clone(browserInputs); proofBinding.files[0].url = 'reference/review-images.json';
  assert.match(await computeBrowserInputDigest(proofBinding), /^[a-f0-9]{64}$/);
});
test('digest generation is deterministic across manifest file ordering and JSON key ordering', async () => {
  const reordered = clone(initial.manifest); reordered.files.reverse(); assert.equal(await computeRenderInputDigest(reordered), verified.renderInputDigest);
  assert.equal(canonicalJSON({ b: 2, a: 1 }), canonicalJSON({ a: 1, b: 2 }));
  assert.throws(() => canonicalJSON({ camera: Number.NaN }), /finite/);
});
test('practical lights are bounded and cannot change to invalid or unbounded sources', async () => {
  const f = await fixture(); f.scene.lights = Array.from({ length: 7 }, (_, index) => ({ id: `light-${index}`, type: 'point', position: [0, 1, 0], color: '#4CFFA9', intensity: 2, distance: 5, decay: 2 }));
  await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /at most six/);
  f.scene.lights = f.scene.lights.slice(0, 1); f.scene.lights[0].intensity = -1; await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /must not be negative/);
});
test('reflection and shadow inputs are bounded before allocating GPU resources', async () => {
  const f = await fixture();
  f.scene.lighting.environment = { intensity: .25, sky: '#8B96A2', horizon: '#47505B', ground: '#131820', panels: [{ direction: [-.5,.75,.45], width: .5, height: .1, color: '#EDF2F5', intensity: 6 }] };
  f.scene.lighting.key.shadow = { extent: 130, near: .1, far: 430, bias: -.00015, normalBias: .06, mapSize: 2048 };
  await rebindScene(f); await verifyScenePackage(f.manifest, f.read);
  f.scene.lighting.key.shadow.mapSize = 32768;
  await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /shadow map size is unsupported/);
  f.scene.lighting.key.shadow.mapSize = 2048; f.scene.lighting.environment.panels[0].direction = [0,0,0];
  await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /direction is zero/);
  f.scene.lighting.environment.panels[0].direction = [0,1,0]; f.scene.lighting.environment.panels[0].height = 0;
  await rebindScene(f); await assert.rejects(verifyScenePackage(f.manifest, f.read), /panel height is invalid/);
});
test('runtime inventory follows nested modules and binary font dependencies and fails on missing imports', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'spawn-reference-closure-')); t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['reference', 'vendor', 'fonts']) await mkdir(path.join(root, dir));
  await writeFile(path.join(root, 'reference.html'), '<link rel="stylesheet" href="./reference/review.css"><script type="module" src="./reference/app.js"></script>');
  await writeFile(path.join(root, 'reference/app.js'), "import './scene.js';\n");
  await writeFile(path.join(root, 'reference/scene.js'), "export { merge } from '../vendor/BufferGeometryUtils.js';\n");
  await writeFile(path.join(root, 'vendor/BufferGeometryUtils.js'), 'export const merge = () => {};\n');
  await writeFile(path.join(root, 'reference/review.css'), '@font-face { font-family: test; src: url(../fonts/test.woff2); }');
  await writeFile(path.join(root, 'fonts/test.woff2'), new Uint8Array([255, 254, 253, 128]));
  const files = await collectReferenceRuntimeFiles(root);
  assert.deepEqual(files.map(file => file.url), ['fonts/test.woff2', 'reference.html', 'reference/app.js', 'reference/review.css', 'reference/scene.js', 'vendor/BufferGeometryUtils.js']);
  await rm(path.join(root, 'vendor/BufferGeometryUtils.js')); await assert.rejects(collectReferenceRuntimeFiles(root), /ENOENT/);
});
test('changed fallback proof bytes invalidate browser evidence without invalidating rendered geometry', async () => {
  const before = await computeRenderInputDigest(initial.manifest), record = clone(browserInputs);
  record.files.push({ id: 'proof-world', url: 'assets/reference-r3/proof-world.png', bytes: 10, sha256: 'a'.repeat(64), mimeType: 'image/png' });
  const first = await computeBrowserInputDigest(record); record.files.at(-1).sha256 = 'b'.repeat(64);
  assert.notEqual(await computeBrowserInputDigest(record), first); assert.equal(await computeRenderInputDigest(initial.manifest), before);
});
