// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Freeze immutable inputs/output bindings. Review decisions remain separate and untouched.
import assert from 'node:assert/strict';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMERA_VIEWS, canonicalJSON, computeCameraDigests, sha256Hex, verifyScenePackage, verifyReviewImages, verifyReviewRecord, verifyBrowserInputs } from '../web/reference/integrity.js';
import { readWebFile, buildBrowserInputs, checkReferencePackage } from './check-reference-package.mjs';
import { defaultSourceRoot, verifyRenderReceipts } from './reference-render-receipts.mjs';

const encodeJSON = value => new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n');
const defaultWeb = fileURLToPath(new URL('../web/', import.meta.url));
const inventory = [
  ['scene-r3', 'reference/scene-r3.json', 'scene', 'application/json'],
  ['grain-model', 'assets/reference-r3/grain-room-r3.glb', 'model', 'model/gltf-binary'],
  ['cluster-kit', 'assets/reference-r3/cluster-kit-r3.glb', 'model', 'model/gltf-binary'],
  ...[1, 2, 3].map(part => [`masters-part0${part}`, `assets/cluster-02-web.part0${part}.bin`, 'model-part', 'application/octet-stream']),
  ['ref-room', 'reference/approved-room.webp', 'ref-room', 'image/webp'],
  ['ref-world', 'reference/approved-world.jpg', 'ref-world', 'image/jpeg'],
];
async function descriptor(webRoot, id, url, mimeType) {
  const bytes = await readWebFile(webRoot, url); return { id, url, bytes: bytes.length, sha256: await sha256Hex(bytes), mimeType };
}
async function previousBytes(file) { try { return new Uint8Array(await readFile(file)); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
async function replaceIfChanged(file, bytes) {
  const old = await previousBytes(file); if (old && Buffer.from(old).equals(Buffer.from(bytes))) return false;
  const temporary = `${file}.freeze-${process.pid}`;
  try { await writeFile(temporary, bytes, { flag: 'wx' }); await rename(temporary, file); } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return true;
}

export function appendRenderEvidence(record, verified, images) {
  verifyReviewRecord(record, verified); const result = structuredClone(record);
  for (const view of CAMERA_VIEWS) {
    const image = images.get(view).record;
    const evidence = { id: `render-${view}-${verified.renderInputDigest.slice(0, 16)}-${image.sha256.slice(0, 12)}`, result: 'pass', view,
      renderInputDigest: verified.renderInputDigest, cameraDigest: verified.cameraDigests[view], imageSHA256: image.sha256, receiptSHA256: image.receipt.sha256,
      scope: 'Exact rendered output, camera and source receipt verified; visual acceptance remains a separate decision.' };
    const existing = result.renderEvidence.find(item => item.id === evidence.id);
    if (existing) assert.equal(canonicalJSON(existing), canonicalJSON(evidence), `Conflicting existing evidence: ${evidence.id}`);
    else result.renderEvidence.push(evidence);
  }
  verifyReviewRecord(result, verified); return result;
}

export async function freezeReferencePackage(webRoot = defaultWeb, sourceRoot = defaultSourceRoot(webRoot)) {
  const sceneBytes = await readWebFile(webRoot, 'reference/scene-r3.json'), scene = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(sceneBytes));
  const files = [];
  for (const [id, url, role, mime] of inventory) files.push({ ...await descriptor(webRoot, id, url, mime), role });
  const manifest = { format: 'spawn-reference-assets/v1', id: scene.id, sceneId: 'scene-r3', productionApproved: false, installed: false, files, cameraDigests: await computeCameraDigests(scene.cameras) };
  const read = file => readWebFile(webRoot, file.url), verified = await verifyScenePackage(manifest, read);
  const imageRecord = { format: 'spawn-reference-review-images/v1', renderInputDigest: verified.renderInputDigest, cameraDigests: verified.cameraDigests, images: [], approval: 'pending' };
  for (const view of CAMERA_VIEWS) imageRecord.images.push({ ...await descriptor(webRoot, `proof-${view}`, `reference/proofs/${view}.jpg`, 'image/jpeg'), view, cameraDigest: verified.cameraDigests[view],
    receipt: await descriptor(webRoot, `receipt-${view}`, `reference/proofs/${view}.receipt.json`, 'application/json') });
  const images = await verifyReviewImages(imageRecord, verified, read);
  await verifyRenderReceipts({ verified, images, readBytes: read, sourceRoot });
  const reviewPath = path.join(webRoot, 'reference/review-record.json'), oldReviewBytes = await previousBytes(reviewPath);
  const oldReview = oldReviewBytes ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(oldReviewBytes)) : { format: 'spawn-reference-review/v1', id: scene.id, productionApproved: false, installed: false, visualStatus: 'pending', decisions: [], renderEvidence: [], browserEvidence: [] };
  const review = appendRenderEvidence(oldReview, verified, images);
  const reviewBytes = oldReviewBytes && canonicalJSON(oldReview) === canonicalJSON(review) ? oldReviewBytes : encodeJSON(review);
  const imageBytes = encodeJSON(imageRecord), entrySourceBytes = await readWebFile(webRoot, 'reference.html');
  const browser = await buildBrowserInputs(webRoot, verified.renderInputDigest, imageBytes, entrySourceBytes);
  // The generated inventory is validated in memory before any output file changes.
  await verifyBrowserInputs(browser, verified, file => file.url === 'reference/review-images.json' ? imageBytes : file.url === 'reference/entry-source.txt' ? entrySourceBytes : read(file));
  const outputs = new Map([['asset-manifest.json', encodeJSON(manifest)], ['review-images.json', imageBytes], ['review-record.json', reviewBytes], ['entry-source.txt', entrySourceBytes], ['browser-inputs.json', encodeJSON(browser)]]), changed = [];
  for (const [name, bytes] of outputs) if (await replaceIfChanged(path.join(webRoot, 'reference', name), bytes)) changed.push(name);
  const check = await checkReferencePackage(webRoot, sourceRoot);
  return { ...check, generatedFiles: [...outputs.keys()], changedFiles: changed, reviewDecisionsPreserved: true };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), options = {};
  while (args.length) { const key = args.shift(); assert.ok(['--web-root', '--source-root'].includes(key) && args[0], 'Usage: node freeze-reference-package.mjs [--web-root <directory>] [--source-root <directory>]'); options[key] = path.resolve(args.shift()); }
  console.log(JSON.stringify(await freezeReferencePackage(options['--web-root'] || defaultWeb, options['--source-root']), null, 2));
}
