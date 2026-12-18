// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validateStaged } from './validate_staged.mjs';

const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));
const BASELINE = path.join(PACKAGE, 'web/assets/catalog-v1');

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-staged-validator-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'catalog');
  await cp(BASELINE, directory, { recursive: true, errorOnExist: true, force: false });
  return { root, directory, catalog: JSON.parse(await readFile(path.join(directory, 'catalog.json'), 'utf8')) };
}

test('an external full geometry-only build joins the source mappings without requiring the old browser projection', async t => {
  const { directory, catalog } = await fixture(t);
  const oldProofs = catalog.assets.flatMap(asset => asset.proofs ?? []);
  for (const asset of catalog.assets) {
    for (const proof of asset.proofs ?? []) await rm(path.join(directory, proof.path));
    delete asset.proofs;
  }
  await writeFile(path.join(directory, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);
  const result = await validateStaged(directory);
  assert.equal(result.status, 'PASS');
  assert.equal(result.geometry.candidates, 40);
  assert.equal(result.geometry.lodFiles, 120);
  assert.equal(result.geometry.socketFramesAcrossLODs, 51);
  assert.equal(result.mapping.actualCandidateManifestChecked, true);
  assert.equal(result.mapping.deliveredCandidates, 40);
  assert.equal(result.mapping.blueprints, 100);
  assert.equal(result.mapping.browserProjectionChecked, false);
  assert.equal(result.reproduction.models.compared, 120);
  assert.equal(result.reproduction.models.byteIdentical, 120);
  assert.deepEqual(result.reproduction.models.different, []);
  assert.equal(result.reproduction.manifest.byteIdentical, false);
  assert.equal(result.reproduction.proofs.compared, 0);
  assert.equal(result.reproduction.proofs.notGenerated.length, oldProofs.length);
  assert.equal(result.reproduction.editableSources.compared, 0);
  assert.equal(result.productionApproved, false);
  assert.equal(result.installed, false);
});

test('a deliberate partial manifest never qualifies as a complete catalog', async t => {
  const { directory, catalog } = await fixture(t);
  catalog.completeSourceCohort = false;
  catalog.assets = catalog.assets.slice(0, 1);
  await writeFile(path.join(directory, 'catalog.json'), JSON.stringify(catalog));
  await assert.rejects(validateStaged(directory), { code: 'CATALOG_HEADER' });
  await rm(path.join(directory, 'catalog.json'));
  await writeFile(path.join(directory, 'catalog.partial.json'), JSON.stringify(catalog));
  await assert.rejects(validateStaged(directory), { code: 'ENOENT' });
});

test('a changed actual GLB fails before a reproduction claim', async t => {
  const { directory, catalog } = await fixture(t);
  const file = path.join(directory, catalog.assets[0].lods[0].path);
  const bytes = await readFile(file);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(file, bytes);
  await assert.rejects(validateStaged(directory), { code: 'DELIVERY_DIGEST' });
});

test('a stale or unregistered file is rejected by exact inventory validation', async t => {
  const { directory } = await fixture(t);
  await writeFile(path.join(directory, 'catalog.partial.json'), '{}\n');
  await assert.rejects(validateStaged(directory), { code: 'DELIVERY_INVENTORY' });
});

test('the catalog root and referenced model files must not be symlinks', async t => {
  const { root, directory, catalog } = await fixture(t);
  const alias = path.join(root, 'alias');
  await symlink(directory, alias);
  await assert.rejects(validateStaged(alias), { code: 'SYMLINK_UNSUPPORTED' });
  const relative = catalog.assets[0].lods[0].path;
  await rm(path.join(directory, relative));
  await symlink(path.join(BASELINE, relative), path.join(directory, relative));
  await assert.rejects(validateStaged(directory), { code: 'SYMLINK_UNSUPPORTED' });
});

test('CLI errors are machine-readable diagnostics and a nonzero exit', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./validate_staged.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const diagnostic = JSON.parse(result.stderr);
  assert.equal(diagnostic.status, 'FAIL');
  assert.equal(diagnostic.code, 'USAGE');
});
