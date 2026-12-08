// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { CAMERA_VIEWS, ORIGINAL_MASTERS, canonicalJSON, sha256Hex } from '../web/reference/integrity.js';

const HASH = /^[a-f0-9]{64}$/;
const SOURCE_PINS = { 'render-scene.py': 'rendererSHA256', 'decode-masters.mjs': 'masterDecoderSHA256', 'png-render-copy.py': 'masterImageAdapterSHA256',
  'art_composition.py': 'artComposerSHA256', 'art-silhouettes-r6.json': 'artSilhouettesSHA256' };
export const defaultSourceRoot = webRoot => path.resolve(webRoot, '../source/reference-r3');

// Read SOF dimensions from the actual JPEG, independently of a render receipt.
export function jpegDimensions(bytes) {
  assert.ok(bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9, 'Proof must be a complete JPEG');
  let cursor = 2;
  while (cursor < bytes.length - 2) {
    assert.equal(bytes[cursor++], 0xff, 'Invalid JPEG marker');
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = (bytes[cursor] << 8) | bytes[cursor + 1];
    assert.ok(length >= 2 && cursor + length <= bytes.length, 'Truncated JPEG segment');
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      assert.ok(length >= 8, 'Invalid JPEG frame');
      const height = (bytes[cursor + 3] << 8) | bytes[cursor + 4], width = (bytes[cursor + 5] << 8) | bytes[cursor + 6];
      assert.ok(width > 0 && height > 0, 'Invalid JPEG dimensions'); return [width, height];
    }
    cursor += length;
  }
  throw new Error('JPEG has no supported frame header');
}

export async function verifyRenderSources(scene, sourceRoot) {
  const pipeline = scene.renderPipeline; assert.ok(pipeline && typeof pipeline === 'object', 'Scene must bind its render pipeline');
  assert.ok(pipeline.denoising === false, 'Proof pipeline must retain the qualified denoising setting');
  assert.ok(Number.isSafeInteger(pipeline.width) && pipeline.width > 0, 'Invalid proof width');
  const root = await realpath(sourceRoot), result = {};
  for (const [file, field] of Object.entries(SOURCE_PINS)) {
    assert.match(pipeline[field] || '', HASH, `Missing render source hash: ${field}`);
    const location = await realpath(path.join(root, file)); assert.ok(location.startsWith(root + path.sep), `Render source escapes root: ${file}`);
    const bytes = new Uint8Array(await readFile(location)), actual = await sha256Hex(bytes);
    assert.equal(actual, pipeline[field], `Render source changed: ${file}`); result[file] = { bytes: bytes.length, sha256: actual };
  }
  return result;
}

export function verifyMasterRenderAdaptation(adaptation, scene) {
  assert.equal(adaptation.format, 'spawn-master-render-adaptation/v1');
  assert.equal(adaptation.sourceSHA256, ORIGINAL_MASTERS.sha256, 'Adaptation source must be unchanged original masters');
  assert.equal(adaptation.sourceBytes, ORIGINAL_MASTERS.bytes, 'Adaptation source size differs from original masters');
  assert.equal(adaptation.decoderSHA256, scene.renderPipeline.masterDecoderSHA256, 'Adaptation decoder differs from scene');
  assert.equal(adaptation.imageAdapterSHA256, scene.renderPipeline.masterImageAdapterSHA256, 'Adaptation image adapter differs from scene');
  assert.match(adaptation.decodedSHA256 || '', HASH); assert.match(adaptation.renderCopySHA256 || '', HASH);
  assert.equal(adaptation.reproducedByteIdentically, true, 'Master render adaptation must be independently reproduced');
  assert.ok(Number.isSafeInteger(adaptation.decodedViews) && adaptation.decodedViews > 0, 'Adaptation decoded views are missing');
  assert.ok(Array.isArray(adaptation.pixelChecks) && adaptation.pixelChecks.length > 0, 'Adaptation image pixel checks are missing');
  assert.equal(new Set(adaptation.pixelChecks.map(item => item.image)).size, adaptation.pixelChecks.length, 'Duplicate adaptation image checks');
  for (const item of adaptation.pixelChecks) {
    assert.ok(Number.isSafeInteger(item.image) && item.image >= 0); assert.ok(Array.isArray(item.size) && item.size.length === 2 && item.size.every(value => Number.isSafeInteger(value) && value > 0)); assert.match(item.pixelsSHA256 || '', HASH);
  }
  return adaptation;
}

export function verifyArtRenderEvidence(evidence, verified) {
  const { scene } = verified, art = scene.artComposition;
  if (!art) return;
  assert.ok(evidence && typeof evidence === 'object', 'Shared art requires actual CPU assembly evidence');
  for (const [field, expected] of Object.entries({ roofGroups: art.roofs.length,
    roofBoxes: art.roofs.reduce((sum, roof) => sum + roof.boxes.length, 0),
    fittings: art.fittings.length, fittingSegments: art.fittings.reduce((sum, fitting) => sum + fitting.segments.length
      + (fitting.branches ?? []).reduce((sub, branch) => sub + branch.segments.length, 0), 0) })) {
    assert.equal(evidence[field], expected, `CPU art ${field} differs from the shared composition`);
  }
  assert.equal(evidence.pointIntensityScale, art.fixturePolicy.pointIntensityScale, 'CPU art practical-light scale differs');
  assert.equal(evidence.mintColor, art.fixturePolicy.color, 'CPU art mint color differs');
  assert.equal(evidence.mintDiffuseEmission, false, 'CPU mint presentation must not add diffuse emission');

  // Independently count the targeted imported material slots from the already
  // verified GLB bytes. Blender merges a mesh's primitives into slots indexed
  // by distinct source material; duplicate primitive use does not add a slot.
  const models = new Map(), expected = new Map(), observed = new Map();
  const key = (instanceId, assetId, material) => JSON.stringify([instanceId, assetId, material]);
  const increment = (map, name) => map.set(name, (map.get(name) || 0) + 1);
  for (const instance of scene.instances) {
    if (!art.fixturePolicy.assetIds.includes(instance.assetId)) continue;
    if (!models.has(instance.assetId)) {
      const data = verified.assets?.get(instance.assetId);
      assert.ok(data instanceof Uint8Array && data.byteLength >= 20, 'CPU art verification requires its verified source model');
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength), length = view.getUint32(12, true);
      assert.ok(20 + length <= data.byteLength, 'CPU art source JSON is truncated');
      models.set(instance.assetId, JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(20, 20 + length))));
    }
    const model = models.get(instance.assetId), roots = model.nodes.map((node, index) => node.name === instance.node ? index : -1).filter(index => index >= 0);
    assert.equal(roots.length, 1, 'CPU art source root must remain unambiguous');
    const pending = [...roots], visited = new Set();
    while (pending.length) {
      const index = pending.pop(); assert.ok(!visited.has(index), 'CPU art source subtree cannot repeat a node'); visited.add(index);
      const node = model.nodes[index]; assert.ok(node, 'CPU art source subtree contains an invalid node');
      pending.push(...(node.children || []));
      if (node.mesh === undefined) continue;
      const slots = new Set(model.meshes[node.mesh].primitives.map(primitive => primitive.material));
      for (const material of slots) {
        const name = model.materials?.[material]?.name;
        if (art.fixturePolicy.materialNames.includes(name)) increment(expected, key(instance.id, instance.assetId, name));
      }
    }
  }
  assert.ok(Array.isArray(evidence.fixtureMaterials), 'CPU art requires its actual fixture material inventory');
  assert.equal(evidence.diffusers, [...expected.values()].reduce((sum, count) => sum + count, 0), 'CPU mint assignment count differs from source models');
  assert.equal(evidence.fixtureMaterials.length, evidence.diffusers, 'CPU mint assignment inventory is incomplete');
  const objects = new Set(), instances = new Map(scene.instances.map(instance => [instance.id, instance]));
  for (const row of evidence.fixtureMaterials) {
    const instance = instances.get(row.instanceId), identity = JSON.stringify([row.instanceId, row.object, row.sourceMaterial]);
    assert.ok(instance && instance.assetId === row.assetId && art.fixturePolicy.assetIds.includes(row.assetId), 'CPU mint assignment crosses asset ownership');
    assert.ok(art.fixturePolicy.materialNames.includes(row.sourceMaterial), 'CPU mint assignment replaces an unselected material');
    assert.ok(typeof row.object === 'string' && row.object.startsWith(`${row.instanceId}::`) && !objects.has(identity), 'CPU mint object inventory is invalid or duplicated');
    objects.add(identity); increment(observed, key(row.instanceId, row.assetId, row.sourceMaterial));
  }
  assert.equal(canonicalJSON([...observed].sort()), canonicalJSON([...expected].sort()), 'CPU mint assignments differ from the verified model material slots');
}

export async function verifyRenderReceipt(receipt, { verified, view, image, imageBytes }) {
  const pipeline = verified.scene.renderPipeline, camera = verified.scene.cameras[view];
  assert.equal(receipt.format, 'spawn-reference-render-receipt/v1'); assert.equal(receipt.view, view, 'Receipt view mismatch');
  assert.equal(receipt.status, 'rendered', 'Receipt is not a completed render'); assert.equal(receipt.visualAcceptance, 'pending', 'A renderer cannot grant visual acceptance');
  for (const field of ['productionApproved', 'installed']) assert.ok(receipt[field] === undefined || receipt[field] === false, 'A render receipt cannot grant production approval');
  assert.ok(receipt.inputs && typeof receipt.inputs === 'object', 'Receipt input hashes are required');
  const scene = verified.manifest.files.find(file => file.id === verified.manifest.sceneId);
  const assetHash = id => { const asset = verified.scene.assets.find(item => item.id === id); return verified.manifest.files.find(file => file.id === asset?.dependencyId)?.sha256; };
  for (const [key, expected] of Object.entries({ scene: scene.sha256, grain: assetHash('grain'), kit: assetHash('kit'), renderer: pipeline.rendererSHA256,
    artComposer: pipeline.artComposerSHA256, artSilhouettes: pipeline.artSilhouettesSHA256 })) {
    assert.match(expected || '', HASH, `Missing ${key} input binding`); assert.equal(receipt.inputs[key], expected, `Receipt ${key} input is stale`);
  }
  assert.match(receipt.inputs.masters || '', HASH, 'Missing decoded masters input hash');
  if (pipeline.masterRenderCopySHA256) assert.equal(receipt.inputs.masters, pipeline.masterRenderCopySHA256, 'Decoded masters input is stale');
  assert.equal(canonicalJSON(receipt.camera), canonicalJSON(camera), 'Receipt camera differs from scene');
  assert.equal(receipt.blender, pipeline.blenderVersion, 'Receipt Blender version differs from scene');
  assert.equal(receipt.engine, pipeline.engine, 'Receipt render engine differs from scene');
  assert.equal(receipt.denoising, pipeline.denoising, 'Receipt denoising differs from scene');
  assert.equal(receipt.samples, pipeline.samples[view], 'Receipt sample count differs from scene');
  verifyArtRenderEvidence(receipt.artComposition, verified);
  const dimensions = jpegDimensions(imageBytes), expectedHeight = Math.round(pipeline.width / camera.aspect);
  assert.deepEqual(dimensions, [pipeline.width, expectedHeight], 'JPEG dimensions differ from fixed camera output');
  assert.deepEqual(receipt.resolution, dimensions, 'Receipt dimensions differ from JPEG');
  assert.equal(receipt.output, path.posix.basename(image.url), 'Receipt output filename differs from image');
  assert.equal(receipt.bytes, imageBytes.length, 'Receipt output byte length differs from JPEG'); assert.equal(receipt.bytes, image.bytes, 'Receipt output size differs from image inventory');
  const hash = await sha256Hex(imageBytes); assert.equal(receipt.sha256, hash, 'Receipt output SHA-256 differs from JPEG'); assert.equal(image.sha256, hash, 'Proof inventory SHA-256 differs from JPEG');
  return receipt;
}

export async function verifyRenderReceipts({ verified, images, readBytes, sourceRoot }) {
  const sources = await verifyRenderSources(verified.scene, sourceRoot), receipts = new Map();
  const root = await realpath(sourceRoot), adaptationPath = await realpath(path.join(root, 'master-render-adaptation.json'));
  assert.ok(adaptationPath.startsWith(root + path.sep), 'Master adaptation receipt escapes source root');
  const adaptationBytes = new Uint8Array(await readFile(adaptationPath)), adaptation = verifyMasterRenderAdaptation(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(adaptationBytes)), verified.scene);
  sources['master-render-adaptation.json'] = { bytes: adaptationBytes.length, sha256: await sha256Hex(adaptationBytes) };
  for (const view of CAMERA_VIEWS) {
    const { record: image, bytes: imageBytes } = images.get(view), descriptor = image.receipt;
    assert.ok(descriptor && descriptor.mimeType === 'application/json' && descriptor.url === `reference/proofs/${view}.receipt.json`, `Missing exact ${view} render receipt`);
    const bytes = await readBytes(descriptor); assert.equal(bytes.length, descriptor.bytes, `${view} receipt byte length mismatch`);
    assert.equal(await sha256Hex(bytes), descriptor.sha256, `${view} receipt SHA-256 mismatch`);
    const receipt = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    await verifyRenderReceipt(receipt, { verified, view, image, imageBytes }); receipts.set(view, receipt);
    assert.equal(receipt.inputs.masters, adaptation.renderCopySHA256, `${view} decoded masters differ from reproduced adaptation`);
  }
  assert.equal(new Set([...receipts.values()].map(receipt => receipt.inputs.masters)).size, 1, 'The four proofs used different decoded masters');
  return { sources, receipts };
}
