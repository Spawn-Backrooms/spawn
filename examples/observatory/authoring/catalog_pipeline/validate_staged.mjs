// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Validate a fresh complete catalog without changing its retained generator,
// delivered manifest, source pins, or browser projection.
import assert from 'node:assert/strict';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkCatalogAssets } from '../../scripts/check-catalog-assets.mjs';
import { validateCatalogMapping } from '../../scripts/check-catalog-mapping.mjs';
import {
  CATALOG_PATH, MAPPING_PATH, PLAN_PATH, digest, loadMappingSources,
} from '../catalog_work/plan_catalog.mjs';

const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));
const FORMAT = 'spawn-catalog-pipeline-validation/v1';
const fail = (code, message) => Object.assign(new Error(message), { code });

async function safeRead(root, relative) {
  if (typeof relative !== 'string' || !relative || /[\\\u0000-\u001f\u007f:]/.test(relative)
      || relative.split('/').some(part => !part || part === '.' || part === '..')) {
    throw fail('PATH_INVALID', `Unsafe comparison path: ${relative}`);
  }
  let cursor = root;
  for (const segment of relative.split('/')) {
    cursor = path.join(cursor, segment);
    if ((await lstat(cursor)).isSymbolicLink()) throw fail('SYMLINK_UNSUPPORTED', `Symlink input: ${relative}`);
  }
  if (!(await lstat(cursor)).isFile()) throw fail('FILE_REQUIRED', `Regular input required: ${relative}`);
  return readFile(cursor);
}

function identity(bytes) {
  return { bytes: bytes.length, sha256: digest(bytes) };
}

async function comparedFile(directory, baselineDirectory, relative, baselineRecord) {
  const [actualBytes, baselineBytes] = await Promise.all([
    safeRead(directory, relative), safeRead(baselineDirectory, relative),
  ]);
  const actual = identity(actualBytes), baseline = identity(baselineBytes);
  if (baselineRecord && (baseline.bytes !== baselineRecord.bytes || baseline.sha256 !== baselineRecord.sha256)) {
    throw fail('BASELINE_DIGEST', `Delivered baseline differs from its retained manifest: ${relative}`);
  }
  return { path: relative, actual, baseline, byteIdentical: actualBytes.equals(baselineBytes) };
}

function summarizeComparisons(files) {
  return {
    compared: files.length,
    byteIdentical: files.filter(file => file.byteIdentical).length,
    different: files.filter(file => !file.byteIdentical).map(file => file.path),
    files,
  };
}

async function compareDelivery(directory, catalog, packageRoot, baselineBytes) {
  const baselineDirectory = path.join(packageRoot, path.dirname(CATALOG_PATH));
  const baseline = JSON.parse(baselineBytes);
  assert.equal(baseline.format, catalog.format, 'Retained catalog format');
  assert.equal(baseline.revision, catalog.revision, 'Retained catalog revision');
  assert.equal(baseline.completeSourceCohort, true, 'Retained complete catalog required');
  const baselineAssets = new Map(baseline.assets.map(asset => [asset.sourceAssetId, asset]));
  assert.equal(baselineAssets.size, baseline.assets.length, 'Unique retained candidate identities');
  assert.deepEqual(new Set(baselineAssets.keys()), new Set(catalog.assets.map(asset => asset.sourceAssetId)),
    'Reproduction comparison requires the exact retained candidate scope');
  const models = [], proofs = [], missingBaselineProofs = [], extraProofs = [];
  for (const asset of catalog.assets) {
    const retained = baselineAssets.get(asset.sourceAssetId);
    assert.deepEqual(retained.lods.map(lod => lod.level), [0, 1, 2], 'Retained LOD identities');
    for (const lod of asset.lods) {
      const previous = retained.lods.find(item => item.level === lod.level);
      assert.equal(previous.path, lod.path, 'Retained model path');
      models.push(await comparedFile(directory, baselineDirectory, lod.path, previous));
    }
    const currentProofs = new Map((asset.proofs ?? []).map(proof => [proof.path, proof]));
    const oldProofs = new Map((retained.proofs ?? []).map(proof => [proof.path, proof]));
    for (const [relative, previous] of oldProofs) {
      if (currentProofs.has(relative)) proofs.push(await comparedFile(directory, baselineDirectory, relative, previous));
      else missingBaselineProofs.push(relative);
    }
    for (const relative of currentProofs.keys()) {
      if (!oldProofs.has(relative)) extraProofs.push({ path: relative, ...identity(await safeRead(directory, relative)) });
    }
  }
  return {
    scope: 'Actual bytes compared with the retained delivered catalog. Geometry validation does not imply byte-identical regeneration, render parity, or visual acceptance.',
    baselineManifest: { path: CATALOG_PATH, ...identity(baselineBytes) },
    models: summarizeComparisons(models),
    manifest: await comparedFile(directory, baselineDirectory, 'catalog.json'),
    proofs: {
      ...summarizeComparisons(proofs),
      notGenerated: missingBaselineProofs,
      additional: extraProofs,
      note: 'Unrequested proof images are not reproduced; absence is not a byte-identity claim.',
    },
    editableSources: { compared: 0, note: 'The retained catalog has no delivered .blend comparison baseline.' },
  };
}

export async function validateStaged(directory, { packageRoot = PACKAGE } = {}) {
  const requested = path.resolve(directory);
  if ((await lstat(requested)).isSymbolicLink()) throw fail('SYMLINK_UNSUPPORTED', 'Catalog directory cannot be a symlink');
  const resolved = await realpath(requested);
  const root = await realpath(packageRoot);
  // This unchanged reader requires a complete 40-model/120-LOD manifest and an
  // exact file inventory, and independently checks binary geometry/materials.
  const geometry = await checkCatalogAssets(root, { directory: resolved });
  const [catalogBytes, planBytes, mappingBytes, baselineBytes, sources] = await Promise.all([
    safeRead(resolved, 'catalog.json'), safeRead(root, PLAN_PATH), safeRead(root, MAPPING_PATH),
    safeRead(root, CATALOG_PATH), loadMappingSources(root),
  ]);
  const catalog = JSON.parse(catalogBytes);
  // The full mapping export accepts this staged manifest. Its old CLI binds the
  // committed delivery and browser projection, which are deliberately untouched.
  const mapping = validateCatalogMapping(JSON.parse(planBytes), JSON.parse(mappingBytes), sources, { catalog });
  const reproduction = await compareDelivery(resolved, catalog, root, baselineBytes);
  return {
    format: FORMAT,
    status: 'PASS',
    directory: resolved,
    toolchain: { node: process.version },
    geometry,
    mapping: { ...mapping, browserProjectionChecked: false },
    sourceInputs: [
      { path: PLAN_PATH, ...identity(planBytes) },
      { path: MAPPING_PATH, ...identity(mappingBytes) },
      ...sources.pins,
    ],
    reproduction,
    productionApproved: false,
    installed: false,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 || args[0] !== '--directory' || !args[1]) {
      throw fail('USAGE', 'Usage: node validate_staged.mjs --directory <complete staged catalog directory>');
    }
    console.log(JSON.stringify(await validateStaged(args[1]), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ format: FORMAT, status: 'FAIL', code: error.code ?? 'VALIDATION_FAILED', error: error.message }));
    process.exitCode = 1;
  }
}
