// Build the private studio frontend around its prebuilt local assets.
// node scripts/constellation-release.mjs PATH/TO/F01-World
import assert from 'node:assert/strict';
import {readStudyManifest} from '../web/constellation/studies.js';
import {verifyPropBundle} from './constellation-prop-bundle.mjs';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access, copyFile, lstat, mkdir, open, readFile, readdir, realpath, rename, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const project = path.dirname(path.resolve(web));
const here = path.dirname(fileURLToPath(import.meta.url));

async function json(file) { return JSON.parse(await readFile(file, 'utf8')); }

async function exists(file) {
  try { await access(file); return true; }
  catch (err) { if (err.code === 'ENOENT') return false; throw err; }
}

async function digest(file) {
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(file)) sha.update(chunk);
  return sha.digest('hex');
}

async function verifyFile(file, bytes, expected) {
  assert.match(expected, /^[a-f\d]{64}$/);
  const info = await lstat(file);
  assert(info.isFile() && info.size === bytes, 'File length/type mismatch: ' + file);
  assert.equal(await digest(file), expected, 'SHA-256 mismatch: ' + file);
}

async function glbHeader(file) {
  const stream = await open(file, 'r');
  try {
    const head = Buffer.alloc(20);
    assert.equal((await stream.read(head, 0, head.length, 0)).bytesRead, head.length);
    assert.equal(head.toString('ascii', 0, 4), 'glTF');
    assert.equal(head.readUInt32LE(4), 2);
    assert.equal(head.readUInt32LE(8), (await stream.stat()).size);
    const size = head.readUInt32LE(12);
    assert(size % 4 === 0 && size <= head.readUInt32LE(8) - 20);
    assert.equal(head.toString('ascii', 16), 'JSON');
    const bytes = Buffer.alloc(size);
    assert.equal((await stream.read(bytes, 0, size, 20)).bytesRead, size);
    return JSON.parse(bytes.toString('utf8'));
  } finally { await stream.close(); }
}

function sameKeys(actual, expected, context) {
  assert.deepEqual([...actual].sort(), [...expected].sort(), context);
}

async function verifyStudio(studio) {
  const assets = path.join(studio, 'assets');
  const [registry, detail, overview] = await Promise.all([
    json(path.join(web, 'constellation/registry.json')),
    json(path.join(assets, 'rooms.json')),
    json(path.join(assets, 'overview-index.json')),
  ]);
  const registryOriginals = path.join(project, 'authoring/shells-f01/tripo-originals.csv');
  assert.equal(await digest(registryOriginals), registry.sources.tripo.sha256, 'The registry is detached from the original delivery register');
  assert.equal(await digest(path.join(web, 'fixtures/bull-atlas.v1.json')), registry.sources.atlas.sha256, 'Atlas fixture differs from registry');
  const ids = registry.rooms.map(room => room.id);
  const campusNumber = new Map(registry.campuses.map(campus => [campus.id, String(campus.number).padStart(2, '0')]));
  assert.equal(new Set(ids).size, 111);
  assert.equal(campusNumber.size, 11);
  sameKeys(Object.keys(detail), ids, 'Detail site coverage');
  sameKeys(Object.keys(overview.rooms), ids, 'Campus site coverage');
  sameKeys(Object.keys(overview.campuses), campusNumber.values(), 'Campus model coverage');
  sameKeys(await readdir(path.join(assets, 'rooms')), ids.map(id => id + '.glb'), 'Unexpected room library');
  const campusRooms = new Map();
  const originals = path.dirname(studio);
  // A studio may be relocated without the protected raw deliveries. When those
  // siblings are present, verify every original as well as both reviewed LODs.
  const originalsPresent = await exists(path.join(originals, ids[0], 'Tripo-model', ids[0] + '.glb'));
  let detailBytes = 0, overviewBytes = 0;
  for (const entry of registry.rooms) {
    const id = entry.id;
    assert.match(id, /^[A-Za-z0-9][A-Za-z0-9 -]*$/);
    const info = detail[id];
    const far = overview.rooms[id];
    const number = campusNumber.get(entry.campusId);
    assert(number && far.campus === number && far.node === id && far.file === 'campus-' + number + '.glb', id + ' campus assignment');
    assert.equal(info.file, 'rooms/' + encodeURIComponent(id) + '.glb', id + ' local file');
    assert.equal(info.original_sha256, entry.tripo.sha256, id + ' original digest');
    assert.equal(info.original_triangles, entry.tripo.triangles, id + ' source triangle count');
    assert.equal(far.sourceSha256, entry.tripo.sha256, id + ' overview provenance');
    assert.equal(far.closeSha256, info.sha256, id + ' overview and close LOD relationship');
    const glb = path.join(assets, 'rooms', id + '.glb');
    await verifyFile(glb, info.bytes, info.sha256);
    const detailModel = await glbHeader(glb);
    const primitive = detailModel.meshes[0].primitives[0];
    assert.equal(detailModel.accessors[primitive.indices].count, 3 * info.triangles, id + ' detail triangles');
    assert.equal(detailModel.images.length, 3, id + ' PBR maps');
    if (originalsPresent) await verifyFile(path.join(originals, id, 'Tripo-model', id + '.glb'), entry.tripo.bytes, entry.tripo.sha256);
    if (!campusRooms.has(number)) campusRooms.set(number, []);
    campusRooms.get(number).push(id);
    detailBytes += info.bytes;
  }
  for (const [number, info] of Object.entries(overview.campuses)) {
    assert.equal(info.file, 'campus-' + number + '.glb');
    const glb = path.join(assets, info.file);
    await verifyFile(glb, info.bytes, info.sha256);
    const model = await glbHeader(glb);
    const idsInFile = model.nodes.map(node => {
      const id = node.name;
      assert.equal(node.extras?.roomId, id);
      assert.equal(model.meshes[node.mesh].name, id);
      const primitive = model.meshes[node.mesh].primitives[0];
      assert.equal(model.accessors[primitive.indices].count, 3 * overview.rooms[id].triangles);
      return id;
    });
    sameKeys(idsInFile, campusRooms.get(number), 'Overview geometry room nodes in campus ' + number);
    overviewBytes += info.bytes;
  }
  const props = await verifyPropBundle(path.join(assets,'props'),new Set(ids));
  const sourceHashes = new Map(Object.entries(detail)
    .map(([id,room]) => [id, room.original_sha256]));
  const studies = await verifyPropBundle(path.join(assets,'studies'),sourceHashes,readStudyManifest);
  return {studies, rooms: ids.length, campuses: campusRooms.size, originalFilesRehashed: originalsPresent ? ids.length : 0, detailBytes, overviewBytes, props};
}

async function copyAtomic(src, dest) {
  const info = await lstat(src);
  assert(info.isFile(), 'Expected ordinary source file: ' + src);
  await mkdir(path.dirname(dest), {recursive: true});
  const temporary = dest + '.pending-' + process.pid;
  await copyFile(src, temporary);
  await rename(temporary, dest);
}

async function copyTree(source, destination, excluded = new Set()) {
  for (const entry of await readdir(source, {withFileTypes: true})) {
    if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) await copyTree(from, to, excluded);
    else await copyAtomic(from, to);
  }
}

async function release() {
  assert(process.argv.length === 3, 'Usage: node scripts/constellation-release.mjs PATH/TO/F01-World');
  const studio = await realpath(process.argv[2]);
  assert(!studio.startsWith(path.resolve(web) + path.sep) && studio !== path.resolve(web), 'Choose the standalone studio output');
  const verified = await verifyStudio(studio);
  assert(!await exists(path.join(studio, 'constellation/overview-geometry.glb')), 'The private studio directory already contains an unwanted public fallback');
  await copyTree(path.join(web, 'constellation'), path.join(studio, 'constellation'), new Set(['overview-geometry.glb']));
  await copyTree(path.join(web, 'vendor'), path.join(studio, 'vendor'));
  for (const file of ['journey/atlas.js', 'contracts/sha256.js', 'contracts/world-contract.js', 'fixtures/bull-atlas.v1.json']) {
    await copyAtomic(path.join(web, file), path.join(studio, file));
  }
  await copyAtomic(path.join(here, 'constellation-studio-serve.mjs'), path.join(studio, 'serve.mjs'));
  const source = await readFile(path.join(web, 'constellation.html'), 'utf8');
  const tags = source.match(/<html\b[^>]*>/gi) ?? [];
  assert.equal(tags.length, 1, 'Expected one root html element');
  const hasDirectory = await exists(path.join(studio,'assets/directory.json'));
  const flags = ['data-edition="studio"'];
  if (hasDirectory) flags.push('data-directory="snapshot"');
  if (verified.studies?.instances) flags.push('data-studies="installed"');
  if (verified.props?.instances) flags.push('data-props="installed"');
  const rootTag = tags[0].replace(/\sdata-edition\s*=\s*(?:"[^"]*"|'[^']*')/i, '').replace(/>$/, ' ' + flags.join(' ') + '>');
  const markup = source.replace(tags[0], rootTag);
  for (const file of ['constellation.html', 'index.html']) {
    const destination = path.join(studio, file);
    const temporary = destination + '.pending-' + process.pid;
    await writeFile(temporary, markup);
    await rename(temporary, destination);
  }
  const hasClient = await exists(path.join(studio, 'constellation/app.js'));
  console.log(JSON.stringify({...verified, studioEntryPresent: hasClient}));
  if (!hasClient) console.log('The assets are staged. Rerun after the constellation client entry exists.');
  console.log('To serve the finished private studio on 0.0.0.0:3000, run node ' + JSON.stringify(path.join(studio, 'serve.mjs')));
}

await release();
