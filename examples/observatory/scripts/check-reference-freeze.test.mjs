// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CAMERA_VIEWS, ORIGINAL_MASTERS, canonicalJSON, sha256Hex } from '../web/reference/integrity.js';
import { jpegDimensions, verifyRenderSources, verifyRenderReceipt, verifyMasterRenderAdaptation, verifyArtRenderEvidence } from './reference-render-receipts.mjs';
import { appendRenderEvidence } from './freeze-reference-package.mjs';

const hash = letter => letter.repeat(64), encode = text => new TextEncoder().encode(text);
// Small structural JPEG fixture tests metadata parsing only; browser qualification
// independently decodes the actual four committed proof images.
function jpeg(width = 1920, height = 1080) { return new Uint8Array([255,216,255,192,0,11,8,height >> 8,height & 255,width >> 8,width & 255,1,1,17,0,255,217]); }
const camera = { position: [2, 3, 4], target: [0, 1, 0], fov: 45, near: 0.1, far: 500, aspect: 16 / 9 };
const scene = { assets: [{ id: 'grain', dependencyId: 'grain-model' }, { id: 'kit', dependencyId: 'cluster-kit' }], cameras: Object.fromEntries(CAMERA_VIEWS.map(view => [view, camera])),
  renderPipeline: { blenderVersion: '4.3.2', engine: 'Cycles CPU', denoising: false, width: 1920, samples: { world:64, room:64, interior:256, neutral:64 }, rendererSHA256: hash('b'), masterDecoderSHA256: hash('c'), masterImageAdapterSHA256: hash('d'), artComposerSHA256:hash('6'), artSilhouettesSHA256:hash('7') } };
const verified = { scene, manifest: { id: 'grain-cluster-r3', sceneId: 'scene-r3', files: [{ id: 'scene-r3', sha256: hash('a') }, { id: 'grain-model', sha256: hash('e') }, { id: 'cluster-kit', sha256: hash('f') }] }, renderInputDigest: hash('1'), cameraDigests: Object.fromEntries(CAMERA_VIEWS.map(view => [view, hash('2')])) };
async function proof(view = 'world') {
  const imageBytes = jpeg(), image = { id: `proof-${view}`, view, url: `reference/proofs/${view}.jpg`, bytes: imageBytes.length, sha256: await sha256Hex(imageBytes), mimeType: 'image/jpeg', cameraDigest: hash('2') };
  const receipt = { format: 'spawn-reference-render-receipt/v1', view, inputs: { scene: hash('a'), renderer: hash('b'), grain: hash('e'), kit: hash('f'), masters: hash('3'),artComposer:hash('6'),artSilhouettes:hash('7') }, camera, blender: '4.3.2', engine: 'Cycles CPU', samples: scene.renderPipeline.samples[view], resolution: [1920,1080], denoising: false, output: `${view}.jpg`, bytes: image.bytes, sha256: image.sha256, status: 'rendered', visualAcceptance: 'pending' };
  const receiptBytes = encode(JSON.stringify(receipt)); image.receipt = { id:`receipt-${view}`, url:`reference/proofs/${view}.receipt.json`, bytes: receiptBytes.length, sha256: await sha256Hex(receiptBytes), mimeType:'application/json' };
  return { receipt, image, imageBytes, receiptBytes };
}

test('JPEG dimensions come from file bytes and truncated or non-JPEG proofs fail', () => {
  assert.deepEqual(jpegDimensions(jpeg()), [1920,1080]);
  assert.throws(() => jpegDimensions(jpeg().slice(0,-2)), /complete JPEG/);
  assert.throws(() => jpegDimensions(encode('not a jpeg')), /complete JPEG/);
});
test('final render receipt binds exact scene models renderer camera output and settings', async () => {
  const p = await proof(); assert.equal(await verifyRenderReceipt(p.receipt, { verified, view:'world', ...p }), p.receipt);
});
test('stale receipt inputs camera settings dimensions and output cannot be frozen', async () => {
  const p = await proof();
  const changes = [
    [receipt => receipt.inputs.scene = hash('9'), /scene input is stale/],
    [receipt => receipt.inputs.grain = hash('9'), /grain input is stale/],
    [receipt => receipt.inputs.kit = hash('9'), /kit input is stale/],
    [receipt => receipt.inputs.renderer = hash('9'), /renderer input is stale/],
    [receipt => receipt.inputs.artComposer = hash('9'), /artComposer input is stale/],
    [receipt => receipt.inputs.artSilhouettes = hash('9'), /artSilhouettes input is stale/],
    [receipt => receipt.camera.fov = 70, /camera differs/],
    [receipt => receipt.samples = 8, /sample count differs/],
    [receipt => receipt.resolution = [1280,720], /dimensions differ/],
    [receipt => receipt.sha256 = hash('9'), /SHA-256 differs/],
    [receipt => receipt.visualAcceptance = 'accepted', /cannot grant visual acceptance/],
    [receipt => receipt.productionApproved = true, /cannot grant production approval/],
  ];
  for (const [mutate, match] of changes) { const changed = structuredClone(p.receipt); mutate(changed); await assert.rejects(verifyRenderReceipt(changed, { verified, view:'world', image:p.image, imageBytes:p.imageBytes }), match); }
  await assert.rejects(verifyRenderReceipt(p.receipt, { verified, view:'world', image:p.image, imageBytes:jpeg(1280,720) }), /JPEG dimensions differ/);
});
test('render source files must match the exact pipeline pins', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'reference-source-'));
  try {
    const candidate = structuredClone(scene);
    const pins=[['render-scene.py','rendererSHA256'],['decode-masters.mjs','masterDecoderSHA256'],['png-render-copy.py','masterImageAdapterSHA256'],['art_composition.py','artComposerSHA256'],['art-silhouettes-r6.json','artSilhouettesSHA256']];
    for (const [name, field] of pins) {
      const bytes = encode(`fixture source ${name}\n`); await writeFile(path.join(root,name),bytes); candidate.renderPipeline[field] = await sha256Hex(bytes);
    }
    assert.equal(Object.keys(await verifyRenderSources(candidate, root)).length, 5);
    for (const [name] of pins) {
      await writeFile(path.join(root,name),'changed source\n');
      await assert.rejects(verifyRenderSources(candidate, root), /Render source changed/);
      await writeFile(path.join(root,name),encode(`fixture source ${name}\n`));
    }
  } finally { await rm(root,{recursive:true,force:true}); }
});
test('master render adaptation must retain original bytes and the exact pinned adapters', () => {
  const record = { format:'spawn-master-render-adaptation/v1',sourceSHA256:ORIGINAL_MASTERS.sha256,sourceBytes:ORIGINAL_MASTERS.bytes,decodedSHA256:hash('4'),renderCopySHA256:hash('3'),decoderSHA256:hash('c'),imageAdapterSHA256:hash('d'),decodedViews:178,pixelChecks:[{image:0,size:[1536,1536],pixelsSHA256:hash('5')}],reproducedByteIdentically:true };
  assert.equal(verifyMasterRenderAdaptation(record,scene),record);
  for (const [field,value,match] of [['sourceSHA256',hash('9'),/unchanged original/],['decoderSHA256',hash('9'),/decoder differs/],['imageAdapterSHA256',hash('9'),/image adapter differs/],['reproducedByteIdentically',false,/independently reproduced/]]) assert.throws(() => verifyMasterRenderAdaptation({...record,[field]:value},scene),match);
});
test('adding technical evidence preserves separate accepted decisions and is idempotent', async () => {
  const images = new Map(); for (const view of CAMERA_VIEWS) { const p = await proof(view); images.set(view,{record:p.image,bytes:p.imageBytes}); }
  const review = { format:'spawn-reference-review/v1',id:'grain-cluster-r3',productionApproved:false,installed:false,visualStatus:'accepted',
    decisions:['room-fidelity','cluster-composition'].map(scope => ({scope,outcome:'accepted',reviewer:'Explicit test reviewer',renderInputDigest:hash('1')})),renderEvidence:[],browserEvidence:[] };
  const before = canonicalJSON(review), after = appendRenderEvidence(review, verified, images);
  assert.equal(canonicalJSON(review),before); assert.equal(after.visualStatus,'accepted'); assert.deepEqual(after.decisions,review.decisions); assert.equal(after.renderEvidence.length,4);
  assert.equal(canonicalJSON(appendRenderEvidence(after,verified,images)),canonicalJSON(after)); assert.equal(after.productionApproved,false); assert.equal(after.installed,false);
  const pending = { ...review,visualStatus:'pending',decisions:[] }; assert.equal(appendRenderEvidence(pending,verified,images).visualStatus,'pending');
});
test('same evidence ID cannot silently overwrite a previous review record', async () => {
  const images = new Map(); for (const view of CAMERA_VIEWS) { const p = await proof(view); images.set(view,{record:p.image,bytes:p.imageBytes}); }
  const review = { format:'spawn-reference-review/v1',id:'grain-cluster-r3',productionApproved:false,installed:false,visualStatus:'pending',decisions:[],renderEvidence:[],browserEvidence:[] };
  const prior = appendRenderEvidence(review, verified, images); prior.renderEvidence[0].result = 'fail';
  assert.throws(() => appendRenderEvidence(prior, verified, images), /Conflicting existing evidence/); assert.equal(prior.renderEvidence[0].result,'fail');
});

function artFixture() {
  const model = { asset: { version: '2.0' }, nodes: [{ name: 'fixture-root', children: [1] }, { name: 'diffuser', mesh: 0 }],
    meshes: [{ primitives: [{ material: 0 }, { material: 0 }, { material: 1 }] }],
    materials: [{ name: 'Practical_warm_amber' }, { name: 'Preserved_stone' }] };
  const text = JSON.stringify(model), data = Buffer.alloc(20 + Math.ceil(Buffer.byteLength(text) / 4) * 4, 0x20);
  data.writeUInt32LE(0x46546c67, 0); data.writeUInt32LE(2, 4); data.writeUInt32LE(data.length, 8);
  data.writeUInt32LE(data.length - 20, 12); data.writeUInt32LE(0x4e4f534a, 16); data.write(text, 20);
  const current = { ...verified, assets: new Map([['grain', data]]), scene: { ...scene,
    instances: [{ id: 'authored-grain', assetId: 'grain', node: 'fixture-root' }],
    artComposition: { roofs: [{ boxes: [{}, {}] }], fittings: [{ segments: [{}, {}] }],
      fixturePolicy: { assetIds: ['grain', 'kit'], materialNames: ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical'], pointIntensityScale: .58, color: '#4CFFA9' } } } };
  const evidence = { roofGroups: 1, roofBoxes: 2, fittings: 1, fittingSegments: 2, diffusers: 1,
    pointIntensityScale: .58, mintColor: '#4CFFA9', mintDiffuseEmission: false,
    fixtureMaterials: [{ instanceId: 'authored-grain', assetId: 'grain', object: 'authored-grain::diffuser', sourceMaterial: 'Practical_warm_amber' }] };
  return { current, evidence };
}

test('CPU art receipt counts actual primitives and fixture assignments from verified model bytes', async () => {
  const { current, evidence } = artFixture();
  verifyArtRenderEvidence(evidence, current);
  const p = await proof(); p.receipt.artComposition = evidence;
  assert.equal(await verifyRenderReceipt(p.receipt, { verified: current, view: 'world', ...p }), p.receipt);
  delete p.receipt.artComposition;
  await assert.rejects(verifyRenderReceipt(p.receipt, { verified: current, view: 'world', ...p }), /actual CPU assembly evidence/);
});

test('CPU art evidence rejects incomplete geometry, source-slot substitutions and mint spill', () => {
  const { current, evidence } = artFixture();
  const mutations = [value => value.roofGroups++, value => value.roofBoxes++, value => value.fittings++, value => value.fittingSegments++,
    value => value.diffusers++, value => value.fixtureMaterials.pop(), value => value.fixtureMaterials[0].assetId = 'masters',
    value => value.fixtureMaterials[0].sourceMaterial = 'Preserved_stone', value => value.fixtureMaterials[0].instanceId = 'unknown',
    value => value.fixtureMaterials[0].object = 'wrong-instance::diffuser', value => value.mintColor = '#00ffff',
    value => value.pointIntensityScale = 1, value => value.mintDiffuseEmission = true];
  for (const mutate of mutations) { const changed = structuredClone(evidence); mutate(changed); assert.throws(() => verifyArtRenderEvidence(changed, current), /CPU/); }
  const changed = structuredClone(current); changed.assets.delete('grain');
  assert.throws(() => verifyArtRenderEvidence(evidence, changed), /verified source model/);
});

test('CPU receipt must count every shared junction branch cylinder', () => {
  const { current, evidence } = artFixture();
  current.scene.artComposition.fittings[0].branches = [{ segments: [{}, {}] }, { segments: [{}, {}] }];
  verifyArtRenderEvidence({ ...evidence, fittingSegments: 6 }, current);
  assert.throws(() => verifyArtRenderEvidence(evidence, current), /CPU art fittingSegments/);
});
