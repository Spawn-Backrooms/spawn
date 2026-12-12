// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJSON, sha256Hex, verifyScenePackage, verifyReviewImages, verifyReviewRecord, verifyBrowserInputs, evidenceStatus } from '../web/reference/integrity.js';
import { defaultSourceRoot, verifyRenderReceipts } from './reference-render-receipts.mjs';

const defaultWeb = fileURLToPath(new URL('../web/', import.meta.url));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const sort = files => [...files].sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);

export async function readWebFile(webRoot, relative) {
  assert.equal(typeof relative, 'string');
  assert.ok(relative && !relative.startsWith('/') && !relative.includes('\\') && !relative.includes(':') && relative.split('/').every(part => part && part !== '.' && part !== '..'), `Unsafe web path: ${relative}`);
  const root = await realpath(webRoot), file = await realpath(path.join(root, relative));
  assert.ok(file.startsWith(root + path.sep), `Web resource escapes root: ${relative}`);
  return new Uint8Array(await readFile(file));
}
function resolveResource(from, relative) {
  assert.ok(typeof relative === 'string' && !relative.startsWith('/') && !/^[a-z]+:/i.test(relative), `Remote or root-absolute runtime resource: ${relative}`);
  const clean = relative.split(/[?#]/, 1)[0], resolved = path.posix.normalize(path.posix.join(path.posix.dirname(from), clean));
  assert.ok(clean && !resolved.startsWith('../') && !resolved.includes('\\'), `Runtime resource escapes root: ${relative}`); return resolved;
}
async function binding(webRoot, url) {
  const data = await readWebFile(webRoot, url);
  return { id: `file-${url.replace(/[^a-zA-Z0-9_.-]/g, '-')}`, url, bytes: data.length, sha256: await sha256Hex(data), mimeType: MIME[path.extname(url)] || 'application/octet-stream' };
}
export async function collectReferenceRuntimeFiles(webRoot = defaultWeb) {
  const pending = ['reference.html'], visited = new Set();
  while (pending.length) {
    const relative = pending.shift(); if (visited.has(relative)) continue; visited.add(relative);
    const payload = await readWebFile(webRoot, relative), extension = path.extname(relative), references = [];
    const source = ['.html', '.js', '.css'].includes(extension) ? new TextDecoder('utf-8', { fatal: true }).decode(payload) : '';
    if (extension === '.html') {
      for (const match of source.matchAll(/<script\b[^>]*\bsrc\s*=\s*(['"])(.*?)\1[^>]*>/gi)) references.push(match[2]);
      for (const match of source.matchAll(/<link\b[^>]*>/gi)) if (/\brel\s*=\s*(['"])(?:stylesheet|modulepreload)\1/i.test(match[0])) {
        const href = match[0].match(/\bhref\s*=\s*(['"])(.*?)\1/i); if (href) references.push(href[2]);
      }
    } else if (extension === '.js') {
      const executable = source.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const expression of [/^\s*(?:import|export)\b[\w\s*$,{}]*?\bfrom\s*['"]([^'"]+)['"]/gm, /^\s*import\s*['"]([^'"]+)['"]/gm, /\bimport\s*\(\s*['"]([^'"]+)['"]/g]) for (const match of executable.matchAll(expression)) references.push(match[1]);
    } else if (extension === '.css') {
      for (const match of source.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/g)) if (!match[1].startsWith('data:')) references.push(match[1]);
      for (const match of source.matchAll(/@import\s+['"]([^'"]+)['"]/g)) references.push(match[1]);
    }
    for (const reference of references) pending.push(resolveResource(relative, reference));
  }
  return sort(await Promise.all([...visited].map(url => binding(webRoot, url))));
}
export async function buildBrowserInputs(webRoot, renderInputDigest, reviewImagesBytes, entrySourceBytes) {
  const files = await collectReferenceRuntimeFiles(webRoot);
  const entry = files.find(file => file.url === 'reference.html'); assert.ok(entry, 'Reference HTML entry is required');
  const actualEntry = await readWebFile(webRoot, 'reference.html'), snapshot = entrySourceBytes || await readWebFile(webRoot, 'reference/entry-source.txt');
  assert.ok(Buffer.from(actualEntry).equals(Buffer.from(snapshot)), 'Frozen entry snapshot differs from committed reference.html');
  Object.assign(entry, { url: 'reference/entry-source.txt', sourceUrl: 'reference.html', role: 'entry-source', mimeType: 'text/plain' });
  const inventoryBytes = reviewImagesBytes || await readWebFile(webRoot, 'reference/review-images.json');
  const reviewImages = JSON.parse(new TextDecoder().decode(inventoryBytes));
  assert.equal(reviewImages.renderInputDigest, renderInputDigest, 'Proof inventory belongs to another rendered scene');
  files.push({ id: 'file-reference-review-images.json', url: 'reference/review-images.json', bytes: inventoryBytes.length, sha256: await sha256Hex(inventoryBytes), mimeType: 'application/json' });
  for (const image of reviewImages.images) {
    const actual = await binding(webRoot, image.url); assert.equal(actual.bytes, image.bytes); assert.equal(actual.sha256, image.sha256);
    files.push(actual);
    if (image.receipt) { const receipt = await binding(webRoot, image.receipt.url); assert.equal(receipt.bytes, image.receipt.bytes); assert.equal(receipt.sha256, image.receipt.sha256); files.push(receipt); }
  }
  return { format: 'spawn-reference-browser-inputs/v1', renderInputDigest, files: sort(files) };
}
export async function checkReferencePackage(webRoot = defaultWeb, sourceRoot = defaultSourceRoot(webRoot)) {
  const load = async relative => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readWebFile(webRoot, relative)));
  const manifest = await load('reference/asset-manifest.json');
  const verified = await verifyScenePackage(manifest, file => readWebFile(webRoot, file.url));
  const images = await verifyReviewImages(await load('reference/review-images.json'), verified, file => readWebFile(webRoot, file.url));
  const renders = await verifyRenderReceipts({ verified, images, readBytes: file => readWebFile(webRoot, file.url), sourceRoot });
  const record = verifyReviewRecord(await load('reference/review-record.json'), verified);
  const browserRecord = await load('reference/browser-inputs.json'), expectedBrowserRecord = await buildBrowserInputs(webRoot, verified.renderInputDigest);
  assert.equal(canonicalJSON(sort(browserRecord.files)), canonicalJSON(expectedBrowserRecord.files), 'Browser inventory must cover the frozen HTML source, complete runtime import closure and exact proof outputs');
  const browser = await verifyBrowserInputs(browserRecord, verified, file => readWebFile(webRoot, file.url));
  const evidence = evidenceStatus(record, { ...verified, browserInputDigest: browser.browserInputDigest });
  return { status: 'PASS', scope: 'Exact immutable source and evidence bindings; no browser/GPU/visual approval implied', id: manifest.id,
    renderInputDigest: verified.renderInputDigest, browserInputDigest: browser.browserInputDigest, cameraDigests: verified.cameraDigests,
    verifiedFiles: verified.files.size, verifiedAssets: [...verified.assets.keys()], proofViews: [...images.keys()].sort(), browserFiles: browser.files.size,
    entrySourceVerified: true, hostDocumentVerified: false,
    verifiedRenderSources: renders.sources, decodedMastersSHA256: renders.receipts.get('world').inputs.masters,
    visualStatus: evidence.visualStatus, productionApproved: false, installed: false,
    currentRenderEvidence: evidence.render.filter(item => item.current).length, currentBrowserEvidence: evidence.browser.filter(item => item.current).length };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), options = {};
  while (args.length) { const key = args.shift(); assert.ok(['--web-root', '--source-root'].includes(key) && args[0], 'Usage: node check-reference-package.mjs [--web-root <directory>] [--source-root <directory>]'); options[key] = path.resolve(args.shift()); }
  console.log(JSON.stringify(await checkReferencePackage(options['--web-root'] || defaultWeb, options['--source-root']), null, 2));
}
