import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DIRECTORY, validateDirectory } from './validate.mjs';
import { SOURCE_PINS, validateManifest, validateTexture, validateGLB, sha256 } from '../../web/texture-specimen/profile.js';

// Real checked-in encoder outputs exercise the static contract. Mutations below
// are synthetic corruption fixtures, not evidence of GPU decode/visual quality.
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const originalManifest = JSON.parse(await readFile(path.join(DEFAULT_DIRECTORY, 'specimen.json'), 'utf8'));
const sourceFiles = await Promise.all(SOURCE_PINS.lods.map(pin => readFile(path.join(PACKAGE, 'web/assets', pin.uri.slice(3)))));
const modelFiles = await Promise.all(originalManifest.lods.map(lod => Promise.all(['png', 'ktx2']
  .map(variant => readFile(path.join(DEFAULT_DIRECTORY, lod.variants[variant].uri))))));
const textureFiles = await Promise.all(originalManifest.textures.map(entry => Promise.all(['png', 'ktx2']
  .map(variant => readFile(path.join(DEFAULT_DIRECTORY, entry[variant].uri))))));
const clone = value => structuredClone(value);
const code = expected => error => error?.code === expected;

async function identity(bytes, uri) { return { uri, bytes: bytes.length, sha256: await sha256(bytes) }; }
function parse(bytes) {
  const length = bytes.readUInt32LE(12);
  return { document: JSON.parse(bytes.subarray(20, 20 + length).toString()), binChunk: bytes.subarray(20 + length) };
}
function encode(document, binChunk) {
  const json = Buffer.from(JSON.stringify(document));
  const padding = Buffer.alloc((4 - json.length % 4) % 4, 32), header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + json.length + padding.length + binChunk.length, 8);
  header.writeUInt32LE(json.length + padding.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, json, padding, binChunk]);
}
async function mutatedModel(change, { level = 0, variant = 'ktx2', manifestChange } = {}) {
  const manifest = clone(originalManifest), { document, binChunk } = parse(modelFiles[level][variant === 'png' ? 0 : 1]);
  change(document);
  const bytes = encode(document, binChunk);
  manifest.lods[level].variants[variant] = await identity(bytes, `${variant}-lod${level}.glb`);
  if (manifestChange) manifestChange(manifest);
  return { bytes, manifest, level, variant };
}
async function checkMutation(change, error, options) {
  const fixture = await mutatedModel(change, options);
  await assert.rejects(validateGLB(fixture.bytes, fixture.manifest, fixture.level, fixture.variant,
    { sourceBytes: sourceFiles[fixture.level] }), code(error));
}
async function mutatedTexture(index, variant, change) {
  const entry = clone(originalManifest.textures[index]);
  let bytes = Buffer.from(textureFiles[index][variant === 'png' ? 0 : 1]);
  bytes = change(bytes) ?? bytes;
  entry[variant] = await identity(bytes, entry[variant].uri);
  return { bytes, entry };
}
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function repairPNGCRC(bytes, offset) {
  const length = bytes.readUInt32BE(offset);
  bytes.writeUInt32BE(crc32(bytes.subarray(offset + 4, offset + 8 + length)), offset + 8 + length);
}
async function withTemporaryDirectory(action) {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'observatory-texture-profile-'));
  const directory = path.join(parent, 'payload');
  try {
    await cp(DEFAULT_DIRECTORY, directory, { recursive: true });
    const manifest = clone(originalManifest);
    // A temporary fixture is assembled from current source identities. This
    // allows focused failure tests while the generator is being developed; it
    // does not modify the delivered manifest or stand in for its qualification.
    for (const key of ['recipe', 'generator']) {
      const descriptor = manifest.authoring[key];
      manifest.authoring[key] = await identity(await readFile(path.join(PACKAGE, descriptor.uri)), descriptor.uri);
    }
    const recipe = JSON.parse(await readFile(path.join(PACKAGE, manifest.authoring.recipe.uri), 'utf8'));
    manifest.authoring.channels = recipe.channels;
    manifest.acceptance = recipe.acceptance;
    manifest.palette = recipe.palette;
    manifest.encoder = JSON.parse(await readFile(path.join(PACKAGE, 'authoring/texture_specimen/encoder-toolchain.json'), 'utf8'));
    await writeFile(path.join(directory, 'specimen.json'), JSON.stringify(manifest));
    await action(directory, manifest, parent);
  } finally { await rm(parent, { recursive: true, force: true }); }
}

test('manifest pins three unchanged source LODs, fourteen ordered maps and candidate status', () => {
  assert.equal(validateManifest(originalManifest), originalManifest);
  for (const [change, expected] of [
    [m => { m.productionApproved = true; }, 'SPECIMEN_STATUS'],
    [m => { m.installed = true; }, 'SPECIMEN_STATUS'],
    [m => { m.source.baseCommit = '0'.repeat(40); }, 'SOURCE_PROFILE'],
    [m => { m.source.catalog.sha256 = '0'.repeat(64); }, 'SOURCE_PIN'],
    [m => { m.lods[1].source.sha256 = '0'.repeat(64); }, 'SOURCE_PIN'],
    [m => { m.source.catalog.uri = '../../catalog.json'; }, 'SOURCE_PIN'],
    [m => { m.palette.green = '#00FF00'; }, 'PALETTE_PROFILE'],
    [m => { m.textures.pop(); }, 'TEXTURE_COUNT'],
    [m => { m.textures[0].role = 'unknown'; }, 'TEXTURE_PROFILE'],
    [m => { m.textures[1].colorSpace = 'srgb'; }, 'TEXTURE_PROFILE'],
    [m => { m.textures[0].width = 8192; }, 'TEXTURE_DIMENSIONS'],
    [m => { m.textures[0].png.uri = 'https://example.invalid/map.png'; }, 'FILE_DESCRIPTOR'],
    [m => { m.lods.pop(); }, 'LOD_PROFILE'],
    [m => { m.lods[0].bindings.push(clone(m.lods[0].bindings[0])); }, 'BINDINGS_PROFILE'],
  ]) {
    const manifest = clone(originalManifest); change(manifest);
    assert.throws(() => validateManifest(manifest), code(expected));
  }
});

test('all real PNG and KTX2 maps have correct role interpretation and full allocation metadata', async () => {
  for (const [index, entry] of originalManifest.textures.entries()) {
    const png = await validateTexture(textureFiles[index][0], entry, 'png');
    const ktx = await validateTexture(textureFiles[index][1], entry, 'ktx2');
    assert.equal(png.physicalMipLevels, 1); assert.equal(png.gpuMipLevels, 9);
    assert.equal(png.rgba8FullMipBytes, 349524);
    assert.equal(ktx.physicalMipLevels, 9); assert.equal(ktx.uastcBlockBytes, 87408);
    assert.deepEqual(ktx.levels.map(level => level.width), [256, 128, 64, 32, 16, 8, 4, 2, 1]);
    assert.equal(ktx.colorSpace, entry.colorSpace);
    assert.equal(ktx.decoded, false, 'Static header checks must not claim a pixel/GPU decode');
  }
});

test('file size and hash mismatches fail before decoding', async () => {
  const entry = originalManifest.textures[0], bytes = Buffer.from(textureFiles[0][0]);
  await assert.rejects(validateTexture(bytes.subarray(0, -1), entry, 'png'), code('FILE_SIZE'));
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(validateTexture(bytes, entry, 'png'), code('FILE_HASH'));
});

test('PNG rejects corrupted CRC, truncated chunks, wrong dimensions and wrong transfer', async () => {
  for (const [change, expected] of [
    [b => { b[55] ^= 1; }, 'PNG_CRC'],
    [b => b.subarray(0, -5), 'PNG_RANGE'],
    [b => { b.writeUInt32BE(4096, 16); repairPNGCRC(b, 8); }, 'PNG_DIMENSIONS'],
  ]) {
    const fixture = await mutatedTexture(0, 'png', change);
    await assert.rejects(validateTexture(fixture.bytes, fixture.entry, 'png'), code(expected));
  }
  const entry = clone(originalManifest.textures[0]), bytes = textureFiles[1][0];
  entry.png = await identity(bytes, entry.png.uri);
  await assert.rejects(validateTexture(bytes, entry, 'png'), code('PNG_COLOR_SPACE'));
});

test('KTX2 rejects unsupported formats, dimensions, cube/array shapes and incomplete mips', async () => {
  for (const [offset, value] of [[12, 37], [20, 8192], [28, 2], [32, 1], [36, 6], [40, 8], [44, 1]]) {
    const fixture = await mutatedTexture(0, 'ktx2', b => { b.writeUInt32LE(value, offset); });
    await assert.rejects(validateTexture(fixture.bytes, fixture.entry, 'ktx2'), code('KTX_PROFILE'));
  }
});

test('KTX2 rejects incorrect color spaces, premultiplied alpha and changed orientation', async () => {
  for (const [offset, value, expected] of [[309, 0, 'KTX_COLOR_SPACE'], [310, 1, 'KTX_COLOR_SPACE'], [311, 1, 'KTX_DFD']]) {
    const fixture = await mutatedTexture(0, 'ktx2', b => { b[offset] = value; });
    await assert.rejects(validateTexture(fixture.bytes, fixture.entry, 'ktx2'), code(expected));
  }
  const data = await mutatedTexture(1, 'ktx2', b => { b[309] = 1; });
  await assert.rejects(validateTexture(data.bytes, data.entry, 'ktx2'), code('KTX_COLOR_SPACE'));
  const orientation = await mutatedTexture(0, 'ktx2', b => { b[b.indexOf(Buffer.from('KTXorientation\0rd')) + 15] = 117; });
  await assert.rejects(validateTexture(orientation.bytes, orientation.entry, 'ktx2'), code('KTX_METADATA'));
});

test('KTX2 rejects truncated, overlapping, overflowing and dishonest mip allocations', async () => {
  for (const [change, expected] of [
    [b => b.subarray(0, -1), 'KTX_LEVEL_RANGE'],
    [b => { b.writeBigUInt64LE(b.readBigUInt64LE(104), 80); }, 'KTX_LEVEL_RANGE'],
    [b => { b.writeBigUInt64LE(2n ** 63n, 80); }, 'KTX_RANGE'],
    [b => { b.writeBigUInt64LE(4n, 96); }, 'KTX_LEVEL_RANGE'],
    [b => { b[Number(b.readBigUInt64LE(80))] = 0; }, 'KTX_ZSTD'],
  ]) {
    const fixture = await mutatedTexture(0, 'ktx2', change);
    await assert.rejects(validateTexture(fixture.bytes, fixture.entry, 'ktx2'), code(expected));
  }
});

test('all six models preserve original BIN, hierarchy, identity and explicit UV exclusions', async () => {
  for (const level of [0, 1, 2]) for (const [index, variant] of ['png', 'ktx2'].entries()) {
    const result = await validateGLB(modelFiles[level][index], originalManifest, level, variant, { sourceBytes: sourceFiles[level] });
    assert.equal(result.geometryPreserved, true);
    const missing = result.exclusions.filter(binding => binding.reason === 'missing-uv0').flatMap(binding => binding.nodes).sort();
    assert.deepEqual(missing, ['Buttress_-1', 'Buttress_1', 'Foundation_Chamfered']);
    const original = parse(sourceFiles[level]).document;
    assert.deepEqual(result.document.materials.slice(0, original.materials.length), original.materials);
    for (const excluded of result.exclusions) assert.equal(excluded.material, excluded.sourceMaterial);
  }
});

test('a changed source cannot be authorized by replacing its manifest hash', async () => {
  const bytes = Buffer.from(sourceFiles[0]); bytes[bytes.length - 1] ^= 1;
  await assert.rejects(validateGLB(modelFiles[0][0], originalManifest, 0, 'png', { sourceBytes: bytes }), code('FILE_HASH'));
  const manifest = clone(originalManifest); manifest.lods[0].source.sha256 = await sha256(bytes);
  await assert.rejects(validateGLB(modelFiles[0][0], manifest, 0, 'png', { sourceBytes: bytes }), code('SOURCE_PIN'));
});

test('candidate binary geometry mutation is rejected after updating its own hash', async () => {
  const bytes = Buffer.from(modelFiles[0][0]); bytes[bytes.length - 1] ^= 1;
  const manifest = clone(originalManifest); manifest.lods[0].variants.png = await identity(bytes, 'png-lod0.glb');
  await assert.rejects(validateGLB(bytes, manifest, 0, 'png', { sourceBytes: sourceFiles[0] }), code('GEOMETRY_CHANGED'));
});

test('candidate node names, transforms, IDs and UV references remain exact', async () => {
  for (const change of [
    doc => { doc.nodes[0].name += '_changed'; },
    doc => { doc.nodes[0].translation = [1, 2, 3]; },
    doc => { doc.nodes.find(node => node.name === 'Root_backroom_01_workshop').extras.installed = true; },
    doc => { const primitive = doc.meshes.flatMap(mesh => mesh.primitives).find(p => p.attributes.TEXCOORD_0 !== undefined);
      delete primitive.attributes.TEXCOORD_0; },
  ]) await checkMutation(change, 'SOURCE_STRUCTURE_CHANGED');
});

test('external image references, incorrect MIME types and out-of-range texture indices fail after rehashing', async () => {
  await checkMutation(doc => { doc.images[0].uri = 'https://example.invalid/unverified.ktx2'; }, 'IMAGE_REFERENCES');
  await checkMutation(doc => { doc.images[0].mimeType = 'image/jpeg'; }, 'IMAGE_REFERENCES');
  await checkMutation(doc => { doc.textures[0].extensions.KHR_texture_basisu.source = 999; }, 'TEXTURE_REFERENCES');
  await checkMutation(doc => { doc.textures[0].source = 0; }, 'TEXTURE_REFERENCES');
  await checkMutation(doc => { delete doc.extensionsRequired; }, 'EXTENSION_PROFILE');
  await checkMutation(doc => { doc.samplers[0].minFilter = 9729; }, 'SAMPLER_PROFILE');
});

test('material clones require complete role-correct maps and non-emissive copper', async () => {
  const cloneFor = (doc, set) => doc.materials.find(material => material.extras?.texture_set === set);
  for (const change of [
    doc => { delete cloneFor(doc, 'concrete').normalTexture; },
    doc => { cloneFor(doc, 'copper').emissiveFactor = [1, 1, 1]; },
    doc => { cloneFor(doc, 'green').emissiveFactor = [0, 1, 0]; },
    doc => { cloneFor(doc, 'concrete').pbrMetallicRoughness.metallicRoughnessTexture.index = 1; },
    doc => { cloneFor(doc, 'panel').alphaMode = 'BLEND'; },
    doc => { doc.materials[0].pbrMetallicRoughness.roughnessFactor = 0.1; },
  ]) await checkMutation(change, 'MATERIAL_PROFILE');
});

test('UV-less and lettering exclusions cannot be reassigned by editing both model and binding manifest', async () => {
  const excluded = originalManifest.lods[0].bindings.find(binding => binding.reason === 'missing-uv0');
  const replacement = originalManifest.lods[0].bindings.find(binding => binding.textureSet === 'concrete');
  await checkMutation(doc => { doc.meshes[excluded.mesh].primitives[excluded.primitive].material = replacement.material; },
    'BINDINGS_CHANGED', { manifestChange: manifest => {
      const binding = manifest.lods[0].bindings.find(item => item.mesh === excluded.mesh && item.primitive === excluded.primitive);
      binding.material = replacement.material; binding.textureSet = 'concrete'; binding.reason = 'usable-uv0';
    } });
});

test('an external specimen directory resolves source pins against the retained package catalog', async () => {
  await withTemporaryDirectory(async directory => {
    const report = await validateDirectory(directory);
    assert.equal(report.status, 'PASS'); assert.equal(report.totals.textureFiles, 28); assert.equal(report.totals.models, 6);
    assert.deepEqual(report.source.lods.map(lod => lod.triangles), [12440, 3848, 844]);
    assert.equal(report.productionApproved, false); assert.equal(report.installed, false);
    assert.ok(report.textures.filter(item => item.variant === 'ktx2').every(item => item.zstdDecompressed && !item.decoded));
  });
});

test('missing and symlinked resource files fail before a specimen can be accepted', async () => {
  await withTemporaryDirectory(async (directory, manifest) => {
    const filename = path.join(directory, manifest.textures[0].png.uri);
    await rm(filename);
    await assert.rejects(validateDirectory(directory), code('FILE_MISSING'));
    await symlink(path.join(DEFAULT_DIRECTORY, manifest.textures[0].png.uri), filename);
    await assert.rejects(validateDirectory(directory), code('SYMLINK_UNSUPPORTED'));
  });
});

test('directory aliases and escaped authoring metadata are refused', async () => {
  await withTemporaryDirectory(async (directory, manifest, parent) => {
    const alias = path.join(parent, 'alias'); await symlink(directory, alias);
    await assert.rejects(validateDirectory(alias), code('SYMLINK_UNSUPPORTED'));
    manifest.authoring.generator.uri = '../../unverified-generator.py';
    await writeFile(path.join(directory, 'specimen.json'), JSON.stringify(manifest));
    await assert.rejects(validateDirectory(directory), code('AUTHORING_PROFILE'));
  });
});

test('the isolated delivery contains exactly its 35 declared regular files', async () => {
  await withTemporaryDirectory(async directory => {
    await writeFile(path.join(directory, 'unlisted.bin'), 'unqualified payload');
    await assert.rejects(validateDirectory(directory), code('FILE_UNLISTED'));
  });
});

test('corrupt Zstd data is rejected even when header and recomputed file hash remain valid', async () => {
  await withTemporaryDirectory(async (directory, manifest) => {
    const entry = manifest.textures[0], filename = path.join(directory, entry.ktx2.uri), bytes = await readFile(filename);
    const start = Number(bytes.readBigUInt64LE(80)), length = Number(bytes.readBigUInt64LE(88));
    bytes.fill(0, start + 4, start + length);
    entry.ktx2 = await identity(bytes, entry.ktx2.uri);
    await validateTexture(bytes, entry, 'ktx2');
    await writeFile(filename, bytes); await writeFile(path.join(directory, 'specimen.json'), JSON.stringify(manifest));
    await assert.rejects(validateDirectory(directory), code('KTX_ZSTD_DECODE'));
  });
});

test('authoring source and encoder metadata drift fail closed', async () => {
  await withTemporaryDirectory(async (directory, manifest) => {
    manifest.authoring.generator.sha256 = '0'.repeat(64);
    await writeFile(path.join(directory, 'specimen.json'), JSON.stringify(manifest));
    await assert.rejects(validateDirectory(directory), code('FILE_HASH'));
    manifest.authoring.generator = await identity(await readFile(path.join(PACKAGE, manifest.authoring.generator.uri)), manifest.authoring.generator.uri);
    manifest.encoder.version = 'unqualified';
    await writeFile(path.join(directory, 'specimen.json'), JSON.stringify(manifest));
    await assert.rejects(validateDirectory(directory), code('ENCODER_PIN'));
  });
});
