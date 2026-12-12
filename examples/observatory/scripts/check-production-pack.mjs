/** Check reference-source preservation and geometric asset bindings; no build or network effects. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRoomAsset } from './validate-room-asset.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const hashPattern = /^[a-f0-9]{64}$/;

function relativePath(value) {
  assert.equal(typeof value, 'string', 'Expected a relative file path');
  assert.ok(value.length > 0 && !value.includes('\\') && !value.includes('\0'), 'Invalid relative path');
  assert.ok(!path.posix.isAbsolute(value) && !/^[a-z]+:/i.test(value), 'Absolute/URL paths are not allowed');
  assert.ok(value.split('/').every(part => part && part !== '.' && part !== '..'), 'Path traversal is not allowed');
  return value;
}

async function localFile(root, reference) {
  const clean = relativePath(reference);
  const base = await realpath(root);
  let cursor = base;
  for (const segment of clean.split('/')) {
    cursor = path.join(cursor, segment);
    assert.ok(!(await lstat(cursor)).isSymbolicLink(), `Symlink not allowed: ${reference}`);
  }
  assert.ok((await lstat(cursor)).isFile(), `Expected file: ${reference}`);
  assert.ok((await realpath(cursor)).startsWith(`${base}${path.sep}`), `Escaping reference: ${reference}`);
  return readFile(cursor);
}

async function filesUnder(root) {
  const files = [];
  async function walk(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      assert.ok(!entry.isSymbolicLink(), `Symlink in preserved source: ${relative}`);
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), `${relative}/`);
      else {
        assert.ok(entry.isFile(), `Unsupported source entry: ${relative}`);
        files.push(relative);
      }
    }
  }
  await walk(root);
  return files.sort();
}

/** Verifies the bytes actually retained; excluded caches are accounted for, never claimed re-read. */
export async function checkReferenceInventory(importRoot) {
  const manifest = JSON.parse((await localFile(importRoot, 'import-manifest.json')).toString('utf8'));
  assert.equal(manifest.format, 'spawn-observatory-reference-import/v1');
  assert.match(manifest.sourceArchive.sha256, hashPattern);
  assert.ok(Number.isSafeInteger(manifest.sourceArchive.byteLength) && manifest.sourceArchive.byteLength > 0);
  assert.ok(Array.isArray(manifest.files) && manifest.files.length > 0);
  const entries = new Map();
  for (const entry of manifest.files) {
    relativePath(entry.path);
    assert.ok(!entries.has(entry.path), `Duplicate source path: ${entry.path}`);
    assert.match(entry.sha256, hashPattern);
    assert.ok(Number.isSafeInteger(entry.byteLength) && entry.byteLength >= 0, `Invalid source size: ${entry.path}`);
    assert.ok(['preserved', 'excluded'].includes(entry.disposition), `Unknown disposition: ${entry.path}`);
    if (entry.disposition === 'excluded') {
      assert.ok(entry.path.includes('/__pycache__/') && entry.path.endsWith('.pyc'), 'Only supplied interpreter caches are excluded');
      assert.ok(typeof entry.reason === 'string' && entry.reason.length > 0, 'Excluded entries need a reason');
    }
    entries.set(entry.path, entry);
  }
  const kept = manifest.files.filter(entry => entry.disposition === 'preserved');
  const excluded = manifest.files.filter(entry => entry.disposition === 'excluded');
  assert.equal(manifest.sourceEntryCount, entries.size);
  assert.equal(manifest.importedEntryCount, kept.length);
  assert.equal(manifest.excludedEntryCount, excluded.length);
  assert.equal(manifest.sourceUncompressedBytes, manifest.files.reduce((sum, entry) => sum + entry.byteLength, 0));
  assert.deepEqual(await filesUnder(path.join(importRoot, 'source')), kept.map(entry => entry.path).sort(), 'Exact source import file set');
  for (const entry of kept) {
    const bytes = await localFile(importRoot, `source/${entry.path}`);
    assert.equal(bytes.length, entry.byteLength, `Source size changed: ${entry.path}`);
    assert.equal(sha256(bytes), entry.sha256, `Source digest changed: ${entry.path}`);
  }
  const checksums = (await localFile(importRoot, 'source/SHA256SUMS.txt')).toString('utf8').trimEnd().split('\n');
  const listed = new Set();
  for (const line of checksums) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    assert.ok(match, 'Malformed source checksum line');
    const [, expected, name] = match;
    relativePath(name);
    assert.ok(!listed.has(name), `Duplicate checksum path: ${name}`);
    assert.equal(entries.get(name)?.sha256, expected, `Checksum inventory mismatch: ${name}`);
    listed.add(name);
  }
  assert.deepEqual([...entries.keys()].filter(name => !listed.has(name)), ['SHA256SUMS.txt']);
  assert.equal(manifest.checksumVerification.listedEntries, listed.size);
  assert.equal(manifest.checksumVerification.matchedEntries, listed.size);
  assert.deepEqual(manifest.checksumVerification.unlistedEntries, ['SHA256SUMS.txt']);
  return { preservedFiles: kept.length, excludedBytecodeFiles: excluded.length, sourceChecksumEntries: listed.size, archiveSHA256: manifest.sourceArchive.sha256 };
}

// This immutable supplied CSV uses plain, unquoted cells. Refuse a new dialect rather than misparse it.
function readSuppliedCatalogue(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  assert.ok(lines.every(line => !line.includes('"')), 'A revised CSV dialect requires an explicit importer update');
  const header = lines.shift().split(',');
  assert.equal(new Set(header).size, header.length);
  return lines.map(line => {
    const cells = line.split(',');
    assert.equal(cells.length, header.length, 'Catalogue column count');
    return Object.fromEntries(header.map((key, i) => [key, cells[i]]));
  });
}

export async function checkProductionPack(root = packageRoot) {
  const json = async relative => JSON.parse((await localFile(root, relative)).toString('utf8'));
  const importPath = 'production-pack/v2.0';
  const inventory = await checkReferenceInventory(path.join(root, importPath));
  const registry = await json('authoring/asset-registry.json');
  assert.equal(registry.format, 'spawn-observatory-asset-registry/v1');
  assert.deepEqual(registry.coordinateConvention, { upAxis: 'Y', handedness: 'right', units: 'metres' });
  assert.equal(registry.referenceImport, `${importPath}/import-manifest.json`);
  const cataloguePath = `${importPath}/source/01-3D-ART-AND-MODELING/asset-catalog.csv`;
  const catalogue = readSuppliedCatalogue((await localFile(root, cataloguePath)).toString('utf8'));
  assert.equal(new Set(catalogue.map(row => row.asset_id)).size, catalogue.length, 'Unique proposal asset IDs');
  assert.equal(registry.proposedAssets.length, catalogue.length);
  assert.equal(new Set(registry.proposedAssets.map(asset => asset.proposalId)).size, catalogue.length);
  for (let i = 0; i < catalogue.length; i++) {
    const row = catalogue[i], proposed = registry.proposedAssets[i];
    assert.equal(proposed.proposalId, `production-pack-v2/${row.asset_id}`);
    assert.equal(proposed.sourceAssetId, row.asset_id);
    assert.equal(proposed.sourceCatalogue, cataloguePath);
    assert.equal(proposed.deliveryStatus, 'not-supplied', 'References cannot silently become delivered models');
    for (const [field, column] of Object.entries({ tier: 'tier', category: 'category', districtLabel: 'district', sourceReferenceStatus: 'turnaround_status', sourceGate: 'gate' })) assert.equal(proposed[field], row[column]);
    assert.deepEqual(proposed.proposedTriangleBudgets, Object.fromEntries([0, 1, 2].map(lod => [`lod${lod}`, Number(row[`lod${lod}_tris_max`])])));
  }
  const slice = await json(`${importPath}/source/04-RUST-WASM-AND-PROTOCOL/schemas/vertical-slice-gate3-manifests.json`);
  assert.equal(new Set(slice.rooms.map(room => room.room_id)).size, slice.rooms.length);
  const referenced = slice.rooms.flatMap(room => Object.values(room.lods).map(relativePath));
  const imported = await json(`${importPath}/import-manifest.json`);
  const preservedPaths = new Set(imported.files.filter(entry => entry.disposition === 'preserved').map(entry => entry.path));
  const missing = referenced.filter(reference => !preservedPaths.has(reference));
  assert.equal(missing.length, referenced.length, 'New source asset delivery needs a reviewed inventory and registry update');

  const world = await json('web/assets/world.json');
  const delivery = await json(registry.modelDelivery.manifest);
  assert.equal(registry.modelDelivery.manifest, 'web/assets/model-parts.json');
  assert.equal(registry.modelDelivery.sha256, delivery.sha256);
  assert.equal(registry.modelDelivery.byteLength, delivery.byteLength);
  assert.equal(registry.modelDelivery.triangles, world.model.triangles);
  const buffers = [];
  for (const part of delivery.parts) {
    assert.equal(path.basename(part.file), part.file);
    const bytes = await localFile(root, `web/assets/${part.file}`);
    assert.equal(bytes.length, part.byteLength);
    assert.equal(sha256(bytes), part.sha256);
    buffers.push(bytes);
  }
  const model = Buffer.concat(buffers);
  assert.equal(model.length, delivery.byteLength);
  assert.equal(sha256(model), delivery.sha256);
  assert.equal(registry.deliveredAssets.length, world.buildings.length);
  assert.equal(new Set(registry.deliveredAssets.map(asset => asset.assetId)).size, world.buildings.length);
  const assetResults = [];
  for (const [index, asset] of registry.deliveredAssets.entries()) {
    const building = world.buildings[index];
    assert.equal(asset.assetId, `observatory-master/${building.id}`);
    assert.equal(asset.architecturalLabel, building.id);
    assert.equal(asset.runtimeAvailability, 'bundled');
    assert.equal(asset.contract.rootNode, building.node);
    assert.equal(asset.contract.coordinateSpace, 'scene-world');
    assert.equal(asset.contract.tolerance, 0.00001);
    assert.equal(asset.contract.maxTriangles, building.triangles);
    assert.equal(asset.expectedTriangles, building.triangles);
    assert.deepEqual(asset.contract.anchors, ['IN', 'OUT', 'ECON', 'GOV'].map(role => ({ name: building.ports[role].node, expectedPosition: building.ports[role].position })));
    const result = validateRoomAsset(model, asset.contract);
    assert.ok(result.ok, `${asset.assetId}: ${JSON.stringify(result.diagnostics)}`);
    assert.equal(result.metrics.triangles, asset.expectedTriangles);
    assetResults.push({ assetId: asset.assetId, ...result.metrics });
  }
  return { scope: 'Reference byte preservation and geometry-only asset bindings; no production gate or renderer qualification', ...inventory, referencePNGs: imported.files.filter(entry => entry.path.endsWith('.png')).length, proposedAssets: catalogue.length, deliveredMasters: assetResults.length, sourceFixtureRooms: slice.rooms.length, unavailableReferencedLODs: missing.length, assetResults };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await checkProductionPack();
  console.log(`PASS: ${result.preservedFiles} preserved source files, ${result.referencePNGs} reference PNGs, ${result.proposedAssets} proposals and ${result.deliveredMasters} delivered master bindings.`);
  console.log(`${result.unavailableReferencedLODs} proposed LOD files remain unavailable in the supplied pack. No production gate, GPU or live capability is asserted.`);
}
