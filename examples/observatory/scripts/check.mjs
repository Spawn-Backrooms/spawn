/** Verify the committed distribution without installing build dependencies. */
import assert from 'node:assert/strict';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Matrix4, Quaternion, Vector3 } from '../web/vendor/three.module.js';
import { MeshoptDecoder } from '../web/vendor/meshopt_decoder.module.js';
import { checkProductionPack } from './check-production-pack.mjs';
import { checkWorldCoverage } from './check-world-coverage.mjs';
import { checkOwnership } from './check-ownership.mjs';
import { checkWorldContract } from './check-world-contract.mjs';
import { checkCreativeFixture } from './check-creative-fixture.mjs';
import { checkJourney } from './check-journey.mjs';
import { checkCatalogAssets } from './check-catalog-assets.mjs';
import { checkCatalogMapping } from './check-catalog-mapping.mjs';
import { checkReferencePackage } from './check-reference-package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = path.join(root, 'web');
const load = name => readFile(path.join(root, name), 'utf8');
const json = async name => JSON.parse(await load(name));
const report = { status: 'PASS', scope: 'Committed distribution; no browser or GPU verification' };

async function localFile(base, reference) {
  const clean = reference.split(/[?#]/, 1)[0];
  const file = path.resolve(base, clean);
  assert.ok(file.startsWith(`${web}${path.sep}`), `Reference escapes web/: ${reference}`);
  assert.ok((await stat(file)).isFile(), `Missing local file: ${reference}`);
  return file;
}

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(file));
    else files.push(file);
  }
  return files;
}

const runtimeFiles = await walk(web);
const syntaxFiles = [
  ...runtimeFiles.filter(file => file.endsWith('.js')),
  ...(await walk(path.join(root, 'scripts'))).filter(file => file.endsWith('.mjs')),
];
for (const file of syntaxFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(result.status, 0, `${path.relative(root, file)}: ${result.stderr || result.error || 'syntax failure'}`);
}
report.syntax = { modulesChecked: syntaxFiles.length };

const html = await load('web/index.html');
const ids = [...html.matchAll(/\sid=(['"])(.*?)\1/g)].map(match => match[2]);
assert.equal(new Set(ids).size, ids.length, 'HTML IDs must be unique');
let referenceCount = 0;
for (const [, , reference] of html.matchAll(/\b(?:src|href)=(['"])(.*?)\1/g)) {
  if (reference.startsWith('#')) {
    assert.ok(ids.includes(reference.slice(1)), `Missing HTML fragment: ${reference}`);
  } else if (!reference.startsWith('data:')) {
    assert.ok(reference.startsWith('./'), `Unexpected remote or root-relative HTML resource: ${reference}`);
    await localFile(web, reference);
    referenceCount++;
  }
}
let moduleReferenceCount = 0;
for (const file of runtimeFiles.filter(file => file.endsWith('.js'))) {
  const source = await readFile(file, 'utf8');
  // Ignore JSDoc examples, which document npm imports rather than using them.
  const executable = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const refs = [
    ...executable.matchAll(/^\s*(?:import|export)\b[\w\s*$,{}]*?\bfrom\s*['"]([^'"]+)['"]/gm),
    ...executable.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm),
    ...executable.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g),
  ].map(match => match[1]);
  for (const reference of refs) {
    assert.match(reference, /^\.\.?\//, `Unbundled module import in ${path.basename(file)}: ${reference}`);
    await localFile(path.dirname(file), reference);
    moduleReferenceCount++;
  }
  for (const [, reference] of source.matchAll(/['"](\.\/assets\/[^'"]+)['"]/g)) {
    await localFile(web, reference);
    referenceCount++;
  }
}
const app = await load('web/app.js');
const requiredIds = [...app.matchAll(/(?<!\$)\$\(['"]([^'"]+)['"]\)/g)].map(match => match[1]);
// These two text affordances are explicitly optional in renderPlayback().
const optionalIds = ['demo-detail', 'play-label'];
for (const id of optionalIds) assert.ok(app.includes(`if ($('${id}'))`), `Optional control must remain guarded: #${id}`);
for (const id of requiredIds) assert.ok(ids.includes(id) || optionalIds.includes(id), `Missing app control: #${id}`);
report.localReferences = { htmlIds: ids.length, appControlReferences: requiredIds.length, optionalControls: optionalIds, moduleImports: moduleReferenceCount, assets: referenceCount };

const world = await json('web/assets/world.json');
const projection = await json('web/assets/diagram-projection.json');
const preservation = await json('qa/asset-validation.json');
for (const reference of [world.model.url, world.model.poster, projection.image]) await localFile(web, reference);
assert.equal(world.legend.work.color, '#4CFFA9');
assert.equal(world.legend.selection.color, '#4CFFA9');
assert.match(world.evidence, /Illustrative.*no live task, permission, balance or payment data/);
assert.match(world.legend.economic.meaning, /no amount or transfer rate encoded/);
assert.match(html, /speed and number do not encode real throughput or value/);
assert.match(app, /do not encode payments or balances/);
for (const file of ['web/scene.js', 'web/diagram.js', 'web/style.css']) {
  assert.match(await load(file), /(?:0x|#)4cffa9/i, `Missing canonical green in ${file}`);
}

const deliveryFile = await localFile(web, world.model.url);
const delivery = JSON.parse(await readFile(deliveryFile, 'utf8'));
assert.equal(delivery.format, 'spawn-model-parts/v1', 'Model delivery format');
assert.ok(Array.isArray(delivery.parts) && delivery.parts.length > 0, 'Committed model parts');
assert.equal(new Set(delivery.parts.map(part => part.file)).size, delivery.parts.length, 'Unique model part files');
const parts = [];
for (const part of delivery.parts) {
  assert.equal(path.basename(part.file), part.file, 'Part file must be a local basename');
  const bytes = await readFile(await localFile(path.dirname(deliveryFile), part.file));
  assert.equal(bytes.length, part.byteLength, `Part size: ${part.file}`);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), part.sha256, `Part checksum: ${part.file}`);
  parts.push(bytes);
}
const model = Buffer.concat(parts);
assert.equal(model.length, delivery.byteLength, 'Reassembled model bytes');
assert.equal(model.readUInt32LE(0), 0x46546c67, 'GLB magic');
assert.equal(model.readUInt32LE(4), 2, 'GLB version');
assert.equal(model.readUInt32LE(8), model.length, 'GLB declared length');
assert.equal(model.length, world.model.bytes, 'world.json model bytes');
assert.equal(model.length, preservation.output.bytes, 'preservation report model bytes');
const sha256 = createHash('sha256').update(model).digest('hex');
assert.equal(sha256, delivery.sha256, 'Reassembled GLB checksum');
assert.equal(sha256, preservation.output.sha256, 'Committed GLB must match the asset preservation receipt');
const jsonLength = model.readUInt32LE(12);
assert.equal(model.readUInt32LE(16), 0x4e4f534a, 'GLB JSON chunk type');
const gltf = JSON.parse(model.subarray(20, 20 + jsonLength).toString('utf8'));
const binHeader = 20 + jsonLength;
assert.equal(model.readUInt32LE(binHeader + 4), 0x004e4942, 'GLB BIN chunk type');
const bin = model.subarray(binHeader + 8, binHeader + 8 + model.readUInt32LE(binHeader));
assert.equal(binHeader + 8 + bin.length, model.length, 'Complete binary chunk');
assert.equal(world.model.sourceSHA256, preservation.source.sha256, 'Source receipt identity');

const nodeIndices = new Map(gltf.nodes.map((node, index) => [node.name, index]));
assert.equal(nodeIndices.size, gltf.nodes.length, 'Authored node names must be unique');
const parents = new Map();
gltf.nodes.forEach((node, index) => (node.children || []).forEach(child => {
  assert.ok(!parents.has(child), `Node ${child} has multiple parents`);
  parents.set(child, index);
}));
const matrices = new Map();
function worldMatrix(index) {
  if (matrices.has(index)) return matrices.get(index);
  const node = gltf.nodes[index];
  const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
    new Vector3().fromArray(node.translation || [0, 0, 0]),
    new Quaternion().fromArray(node.rotation || [0, 0, 0, 1]),
    new Vector3().fromArray(node.scale || [1, 1, 1]),
  );
  const result = parents.has(index) ? worldMatrix(parents.get(index)).clone().multiply(local) : local;
  matrices.set(index, result);
  return result;
}
function meshTriangles(meshIndex) {
  if (meshIndex === undefined) return 0;
  return gltf.meshes[meshIndex].primitives.reduce((sum, primitive) => {
    assert.equal(primitive.mode ?? 4, 4, 'Expected triangle primitives');
    const count = gltf.accessors[primitive.indices ?? primitive.attributes.POSITION].count;
    assert.equal(count % 3, 0, 'Complete triangle list');
    return sum + count / 3;
  }, 0);
}
function subtreeTriangles(index) {
  const node = gltf.nodes[index];
  return meshTriangles(node.mesh) + (node.children || []).reduce((sum, child) => sum + subtreeTriangles(child), 0);
}
function near(a, b, epsilon, message) {
  assert.equal(a.length, b.length, message);
  assert.ok(a.every((value, i) => Number.isFinite(value) && Math.abs(value - b[i]) <= epsilon), `${message}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}
const triangles = gltf.scenes[gltf.scene || 0].nodes.reduce((sum, index) => sum + subtreeTriangles(index), 0);
assert.equal(triangles, world.model.triangles);
assert.equal(triangles, preservation.output.triangles);
assert.equal(world.buildings.length, 4);
assert.deepEqual(projection.buildings.map(building => building.id), world.buildings.map(building => building.id));
const buildings = new Map(world.buildings.map(building => [building.id, building]));
let anchors = 0;
for (const building of world.buildings) {
  assert.ok(nodeIndices.has(building.node) && nodeIndices.has(building.surfaceNode), `Missing model instance: ${building.id}`);
  assert.equal(subtreeTriangles(nodeIndices.get(building.node)), building.triangles, `Building triangle receipt: ${building.id}`);
  assert.deepEqual(Object.keys(building.ports).sort(), ['ECON', 'GOV', 'IN', 'OUT']);
  for (const [key, port] of Object.entries(building.ports)) {
    assert.ok(nodeIndices.has(port.node), `Missing anchor: ${port.node}`);
    const position = new Vector3().setFromMatrixPosition(worldMatrix(nodeIndices.get(port.node))).toArray();
    near(position, port.position, 0.00001, `World anchor position: ${port.node}`);
    assert.ok(projection.buildings.find(item => item.id === building.id).ports[key], `Missing projected port: ${building.id} ${key}`);
    anchors++;
  }
}
assert.equal(anchors, preservation.geometry.anchorCount);
assert.equal(gltf.nodes.filter(node => /::Anchor_(IN|OUT|ECON|GOV)$/.test(node.name)).length, anchors);
assert.equal(world.workRoutes.length, 3);
assert.equal(world.economicLinks.length, 3);
for (const route of world.workRoutes) {
  assert.ok(nodeIndices.has(route.node), `Missing work route mesh: ${route.node}`);
  assert.equal(route.sourcePort, 'OUT');
  assert.equal(route.targetPort, 'IN');
  assert.equal(route.points.length, 4);
  near(route.points[0], buildings.get(route.source).ports.OUT.position, 0.00001, `${route.id} source attachment`);
  near(route.points[3], buildings.get(route.target).ports.IN.position, 0.00001, `${route.id} target attachment`);
  assert.ok(projection.workRoutes.some(item => item.id === route.id), `Missing projected route: ${route.id}`);
}
let cableCount = 0;
for (const link of world.economicLinks) {
  assert.equal(link.sourcePort, 'ECON');
  assert.equal(link.targetPort, 'ECON');
  assert.equal(link.curves.length, 3);
  assert.match(link.evidence, /Illustrative; no balances, payment amounts or settlement claims/);
  for (const curve of link.curves) {
    assert.ok(nodeIndices.has(curve.node), `Missing economic cable: ${curve.node}`);
    assert.equal(curve.points.length, 4);
    cableCount++;
  }
  // The center strand attaches directly; side strands are intentionally offset.
  near(link.curves[1].points[0], buildings.get(link.source).ports.ECON.position, 0.00001, `${link.id} source attachment`);
  near(link.curves[1].points[3], buildings.get(link.target).ports.ECON.position, 0.00001, `${link.id} target attachment`);
  const flatLink = projection.economicLinks.find(item => item.id === link.id);
  assert.equal(flatLink?.curves.length, link.curves.length, `Projected cable count: ${link.id}`);
}
const copper = gltf.materials.filter(material => /Copper/.test(material.name));
assert.ok(copper.length > 0);
for (const material of copper) assert.ok((material.emissiveFactor || [0, 0, 0]).every(value => value === 0), 'Copper must be nonemissive');
const green = gltf.materials.filter(material => /SPAWN_4CFFA9_Emitter/.test(material.name));
assert.ok(green.length > 0);
const linear = value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
for (const material of green) near(material.emissiveFactor, [76, 255, 169].map(value => linear(value / 255)), 0.000001, 'Canonical green emission');
report.asset = { bytes: model.length, sha256, deliveryParts: delivery.parts.length, partChecksumsVerified: true, triangles, buildings: buildings.size, anchors, workRoutes: world.workRoutes.length, economicLinks: world.economicLinks.length, copperCables: cableCount, canonicalGreen: '#4CFFA9', copperEmissive: false };

assert.equal(world.playback.duration, Number(app.match(/const DURATION = ([\d.]+)/)?.[1]));
const stageBlock = app.match(/const stages = \[([\s\S]*?)\n\];/)?.[1];
assert.ok(stageBlock, 'App stage declarations');
const stagePositions = [...stageBlock.matchAll(/\bat:\s*([\d.]+)/g)].map(match => Number(match[1]));
assert.deepEqual(stagePositions, world.playback.stages.map(stage => stage.at), 'App and metadata stage boundaries');
for (const file of ['web/scene.js', 'web/diagram.js']) {
  const source = await load(file);
  const windows = JSON.parse(source.match(/const ROUTE_WINDOWS = (\[.*?\]);/)?.[1]);
  assert.deepEqual(windows, world.playback.routeWindows.map(window => [window.start, window.end]), `${file} route windows`);
}
report.playback = { durationSeconds: world.playback.duration, stageCount: stagePositions.length, routeWindowsMatch: true, illustrativeDisclosure: true };

await MeshoptDecoder.ready;
let views = 0;
let decodedBytes = 0;
const decodedHash = createHash('sha256');
for (const view of gltf.bufferViews) {
  const compressed = view.extensions?.EXT_meshopt_compression;
  if (!compressed) continue;
  assert.equal(compressed.buffer, 0, 'Compressed data must reside in the embedded GLB buffer');
  const start = compressed.byteOffset || 0;
  assert.ok(start + compressed.byteLength <= bin.length, 'Compressed view fits the binary chunk');
  const decoded = new Uint8Array(compressed.count * compressed.byteStride);
  assert.equal(decoded.length, view.byteLength, 'Decoded view size');
  MeshoptDecoder.decodeGltfBuffer(decoded, compressed.count, compressed.byteStride, bin.subarray(start, start + compressed.byteLength), compressed.mode, compressed.filter);
  decodedHash.update(decoded);
  views++;
  decodedBytes += decoded.length;
}
assert.ok(views > 0, 'The shipped Meshopt decoder must decode the actual model');
report.decoder = { compressedBufferViews: views, decodedBytes, decodedViewsSHA256: decodedHash.digest('hex'), source: 'Committed vendor/meshopt_decoder.module.js' };

report.productionPack = await checkProductionPack(root);
report.worldCoverage = await checkWorldCoverage();
report.ownership = await checkOwnership();
report.worldContract = await checkWorldContract();
report.creativeFixture = checkCreativeFixture();
report.journey = await checkJourney();
const catalogGeometry = await checkCatalogAssets(root);
report.catalogGeometry = { status: catalogGeometry.status, candidates: catalogGeometry.candidates,
  lodFiles: catalogGeometry.lodFiles, sourcePins: catalogGeometry.sourcePins, bytes: catalogGeometry.bytes,
  socketDefinitions: catalogGeometry.socketDefinitions, socketFramesAcrossLODs: catalogGeometry.socketFramesAcrossLODs,
  scope: 'Independent binary payload, transform, footprint, budget and exact output validation; authored candidates only' };
report.catalogMapping = await checkCatalogMapping(root);
const catalogTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['check-catalog-assets.test.mjs', 'check-catalog-mapping.test.mjs'].map(name => path.join(root, 'scripts', name))], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(catalogTests.status, 0, `Candidate geometry and source mapping tests:\n${catalogTests.stdout}\n${catalogTests.stderr}`);
const catalogTestCount = Number(catalogTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(catalogTestCount > 0, 'Catalog tests executed');
report.catalogTests = { tests: catalogTestCount, result: 'PASS', scope: 'Actual binary geometry and exact source-to-candidate mappings; browser and visual qualification recorded separately' };
const journeyTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['check-journey-data.test.mjs', 'check-journey-atlas.test.mjs', 'check-journey-layout.test.mjs'].map(name => path.join(root, 'scripts', name))], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(journeyTests.status, 0, `Journey delivery, preview, atlas and layout tests:\n${journeyTests.stdout}\n${journeyTests.stderr}`);
const journeyTestCount = Number(journeyTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(journeyTestCount > 0, 'Journey tests executed');
report.journeyTests = { tests: journeyTestCount, result: 'PASS', scope: 'Pinned browser delivery, current-cursor media access, complete atlas and proposed layout; browser interaction qualified separately' };
const atlasTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['check-atlas-world.test.mjs', 'check-atlas-navigation.test.mjs', 'check-atlas-catalog.test.mjs'].map(name => path.join(root, 'scripts', name))], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(atlasTests.status, 0, `Atlas projection, public classification and stable navigation tests:\n${atlasTests.stdout}\n${atlasTests.stderr}`);
const atlasTestCount = Number(atlasTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(atlasTestCount > 0, 'Atlas world tests executed');
report.atlasWorldTests = { tests: atlasTestCount, result: 'PASS', scope: 'Exact public source joins, typed definitions/native references/request declarations, fixed proposed placement and directed diagram geometry; browser interaction qualified separately' };
const worldTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['check-world-contract.test.mjs', 'check-ownership.test.mjs', 'check-creative-fixture.test.mjs'].map(name => path.join(root, 'scripts', name))], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(worldTests.status, 0, `World contract, ownership and fixture tests:\n${worldTests.stdout}\n${worldTests.stderr}`);
const worldTestCount = Number(worldTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(worldTestCount > 0, 'World contract tests executed');
report.worldContractTests = { tests: worldTestCount, result: 'PASS', scope: 'Shared projection, atomic scope/revision handling, public ownership guard and deterministic creative artifacts/events' };
const coverageTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', path.join(root, 'scripts/check-world-coverage.test.mjs')], { encoding: 'utf8' });
assert.equal(coverageTests.status, 0, `World coverage tests:\n${coverageTests.stdout}\n${coverageTests.stderr}`);
const coverageTestCount = Number(coverageTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(coverageTestCount > 0, 'World coverage tests executed');
report.worldCoverageTests = { tests: coverageTestCount, result: 'PASS', scope: 'Registered source coverage, identity separation, issue ownership and drift rejection; no installation or live qualification claim' };
const contractTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', path.join(root, 'scripts/check-production-pack.test.mjs'), path.join(root, 'scripts/validate-room-asset.test.mjs')], { encoding: 'utf8' });
assert.equal(contractTests.status, 0, `Reference and geometry contract tests:\n${contractTests.stdout}\n${contractTests.stderr}`);
const contractTestCount = Number(contractTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(contractTestCount > 0, 'Reference and geometry contract tests executed');
report.assetContractTests = { tests: contractTestCount, result: 'PASS', scope: 'Source preservation, scene graph, geometric sockets and triangle metadata; no renderer or production gate claim' };

const referenceAssets = spawnSync('python3', [path.join(root, 'scripts/check-reference-assets.py'),
  '--asset-dir', path.join(web, 'assets/reference-r3'),
  '--metadata', path.join(root, 'source/reference-r3/asset-metadata-r3.json'),
  '--builder', path.join(root, 'source/reference-r3/build_assets.py')], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(referenceAssets.status, 0, `Authored reference export contract:\n${referenceAssets.stdout}\n${referenceAssets.stderr}`);
const referenceAssetReceipt = JSON.parse(referenceAssets.stdout);
assert.equal(referenceAssetReceipt.status, 'pass');
const referenceAssetTests = spawnSync('python3', [path.join(root, 'scripts/check-reference-assets.test.py')], { encoding: 'utf8' });
assert.equal(referenceAssetTests.status, 0, `Reference export rejection tests:\n${referenceAssetTests.stdout}\n${referenceAssetTests.stderr}`);
report.referenceAssets = { result: 'PASS', models: referenceAssetReceipt.models.length,
  sockets: referenceAssetReceipt.models.reduce((total, model) => total + model.sockets.length, 0),
  checkerSHA256: referenceAssetReceipt.checkerSHA256, scope: referenceAssetReceipt.scope };

report.referencePackage = await checkReferencePackage(web);
const referenceTests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['check-reference-integrity.test.mjs', 'check-reference-freeze.test.mjs', 'check-reference-lighting.test.mjs', 'check-reference-presentation.test.mjs', 'check-reference-glow.test.mjs', 'check-reference-transmission.test.mjs', 'check-reference-art.test.mjs'].map(name => path.join(root, 'scripts', name))], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
assert.equal(referenceTests.status, 0, `Reference scene, preservation and scoped-evidence tests:\n${referenceTests.stdout}\n${referenceTests.stderr}`);
const referenceTestCount = Number(referenceTests.stdout.match(/^# tests (\d+)$/m)?.[1]);
assert.ok(referenceTestCount > 0, 'Reference integrity tests executed');
report.referenceTests = { tests: referenceTestCount, result: 'PASS', scope: 'Exact scene/asset/camera hashes, retained originals, independent render/browser evidence and no production approval' };

const serverTests = spawnSync(process.execPath, ['--test', path.join(root, 'scripts/check-package.test.mjs')], { encoding: 'utf8' });
assert.equal(serverTests.status, 0, `HTTP preview smoke tests:\n${serverTests.stdout}\n${serverTests.stderr}`);
report.httpPreview = { tests: 5, result: 'PASS', checks: ['real assets and MIME', 'HEAD metadata', 'malformed paths', 'traversal rejection', 'method rejection', 'directory isolation', 'symlink confinement', 'runtime model reassembly', 'corrupted part rejection'] };

const output = path.join(root, 'qa/package-validation.json');
if (process.argv.includes('--write-report')) await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(`PASS: ${triangles.toLocaleString('en-US')} triangles, ${anchors} anchors, ${views} Meshopt views, ${syntaxFiles.length} modules and 5 HTTP/asset smoke tests.`);
console.log(`PASS: ${report.productionPack.preservedFiles} preserved production-pack files, ${report.productionPack.proposedAssets} asset proposals, ${report.productionPack.deliveredMasters} delivered master bindings and ${contractTestCount} reference/geometry regression tests.`);
console.log(`PASS: source-pinned whole-world coverage and ${coverageTestCount} coverage regression tests.`);
console.log(`PASS: shared world contract, package ownership and complete creative fixture with ${worldTestCount} regression tests.`);
console.log(`PASS: five-place journey delivery, media boundaries, full atlas and proposed layout with ${journeyTestCount} regression tests.`);
console.log(`PASS: district-aware atlas projection, fixed anchors and directed navigation with ${atlasTestCount} regression tests.`);
console.log(`PASS: ${catalogGeometry.candidates} authored model candidates, ${catalogGeometry.lodFiles} actual GLBs, 100 source-preserving mappings and ${catalogTestCount} catalog regression tests.`);
console.log('No browser, GPU, touch-device or live-economic behavior is asserted by these checks.');
if (process.argv.includes('--write-report')) console.log('Wrote qa/package-validation.json');
