/** Static payload qualification; actual transcoder/GPU appearance is a separate gate. */
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync, zstdDecompressSync } from 'node:zlib';
import { inspectCatalogGLB } from '../../scripts/check-catalog-assets.mjs';
import { SOURCE_PINS, TextureSpecimenError, sameJSON, sha256, validateManifest, validateTexture,
  validateGLB, verifyIdentity } from '../../web/texture-specimen/profile.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE = path.resolve(HERE, '../..');
export const DEFAULT_DIRECTORY = path.join(PACKAGE, 'web/assets/texture-specimen-v1');
const CATALOG = path.join(PACKAGE, 'web/assets/catalog-v1');
const MAX_FILE_BYTES = 16 * 1024 * 1024;

function requireValue(condition, code, message) {
  if (!condition) throw new TextureSpecimenError(code, message);
}
async function safeRead(base, relative, maximum = MAX_FILE_BYTES) {
  requireValue(typeof relative === 'string' && /^[A-Za-z0-9_./-]+$/.test(relative)
    && relative.split('/').every(part => part && part !== '.' && part !== '..') && !path.isAbsolute(relative),
  'PATH_INVALID', `Unsafe specimen path: ${relative}`);
  let current = base;
  try {
    for (const component of ['', ...relative.split('/')]) {
      if (component) current = path.join(current, component);
      const info = await lstat(current);
      requireValue(!info.isSymbolicLink(), 'SYMLINK_UNSUPPORTED', `Symlink in specimen path: ${relative}`);
      requireValue(current === path.join(base, relative) ? info.isFile() : info.isDirectory(),
        'FILE_REQUIRED', `Expected a regular file/directory: ${relative}`);
      if (info.isFile()) requireValue(info.size > 0 && info.size <= maximum, 'FILE_SIZE', `File exceeds bounded profile: ${relative}`);
    }
    return await readFile(current);
  } catch (error) {
    if (error.code === 'ENOENT') throw new TextureSpecimenError('FILE_MISSING', `Missing specimen file: ${relative}`);
    throw error;
  }
}
function readJSON(bytes, description) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new TextureSpecimenError('JSON_INVALID', `Invalid strict UTF-8 JSON: ${description}`); }
}
async function validateInventory(directory, manifest) {
  const expected = new Set(['specimen.json', ...manifest.textures.flatMap(entry => [entry.png.uri, entry.ktx2.uri]),
    ...manifest.lods.flatMap(lod => [lod.variants.png.uri, lod.variants.ktx2.uri])]);
  const directories = new Set(['textures', 'textures/png', 'textures/ktx2']), observed = new Set();
  async function visit(relative = '') {
    for (const entry of await readdir(path.join(directory, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      requireValue(!entry.isSymbolicLink(), 'SYMLINK_UNSUPPORTED', `Symlink in specimen inventory: ${name}`);
      if (entry.isDirectory()) {
        requireValue(directories.has(name), 'FILE_UNLISTED', `Unlisted specimen directory: ${name}`);
        await visit(name);
      } else {
        requireValue(entry.isFile(), 'FILE_REQUIRED', `Non-regular specimen inventory entry: ${name}`);
        requireValue(expected.has(name), 'FILE_UNLISTED', `Unlisted specimen file: ${name}`);
        observed.add(name);
      }
    }
  }
  await visit();
  for (const name of expected) requireValue(observed.has(name), 'FILE_MISSING', `Missing specimen file: ${name}`);
  return [...observed].sort();
}
async function sourceBytes(identity) {
  // External --directory outputs have no sibling catalog. Resolve only these
  // four exact allowlisted source URIs against the unchanged package delivery.
  const allowed = [SOURCE_PINS.catalog, ...SOURCE_PINS.lods].find(pin => sameJSON(pin, identity));
  requireValue(allowed, 'SOURCE_PIN', 'Source file is outside the reviewed catalog allowlist');
  const relative = allowed.uri.slice('../catalog-v1/'.length);
  return verifyIdentity(await safeRead(CATALOG, relative), allowed);
}

function decodePNG(bytes, entry, metrics) {
  const compressed = Buffer.concat(metrics.idat.map(chunk => bytes.subarray(chunk.byteOffset, chunk.byteOffset + chunk.byteLength)));
  const expectedLength = 256 * (256 * 4 + 1);
  let decoded;
  try { decoded = inflateSync(compressed, { maxOutputLength: expectedLength }); }
  catch { throw new TextureSpecimenError('PNG_DECODE', `PNG zlib stream could not be decoded: ${entry.id}`); }
  requireValue(decoded.length === expectedLength, 'PNG_DECODE', `Unexpected PNG decoded length: ${entry.id}`);
  const minimum = [255, 255, 255, 255], maximum = [0, 0, 0, 0], alpha = new Set();
  let maxNormalLengthError = 0;
  for (let row = 0; row < 256; row++) {
    const start = row * 1025;
    requireValue(decoded[start] === 0, 'PNG_FILTER', 'The authored baseline uses PNG filter 0');
    for (let column = 0; column < 256; column++) {
      const offset = start + 1 + column * 4;
      for (let channel = 0; channel < 4; channel++) {
        const value = decoded[offset + channel];
        minimum[channel] = Math.min(minimum[channel], value);
        maximum[channel] = Math.max(maximum[channel], value);
      }
      alpha.add(decoded[offset + 3]);
      if (entry.role === 'normal') {
        const normal = [0, 1, 2].map(channel => decoded[offset + channel] / 255 * 2 - 1);
        maxNormalLengthError = Math.max(maxNormalLengthError, Math.abs(Math.hypot(...normal) - 1));
        requireValue(normal[2] > 0, 'NORMAL_CHANNELS', 'Normals must retain tangent-space RGB XYZ with positive Z');
      }
    }
  }
  const alphaValues = [...alpha].sort((a, b) => a - b);
  requireValue(sameJSON(alphaValues, entry.id === 'panel.baseColor' ? [0, 128, 255] : [255]),
    'ALPHA_CHANNEL', `Unexpected straight alpha coverage: ${entry.id}`);
  if (entry.role === 'normal') requireValue(maxNormalLengthError <= 0.01 && minimum[0] < maximum[0] && minimum[1] < maximum[1],
    'NORMAL_CHANNELS', 'Normal maps must be normalized, nonconstant tangent-space RGB vectors');
  if (entry.role === 'orm') requireValue(minimum[0] < maximum[0] && minimum[1] < maximum[1] && minimum[2] === maximum[2],
    'ORM_CHANNELS', 'ORM requires varying R=occlusion/G=roughness with a constant authored B=metallic channel');
  if (entry.id === 'green.emissive') requireValue(sameJSON(minimum, [76, 255, 169, 255]) && sameJSON(maximum, minimum),
    'PALETTE_PROFILE', 'The emissive green map must preserve #4CFFA9');
  const { idat, ...result } = metrics;
  return { ...result, decoded: true, decodeMethod: 'Node zlib to authored RGBA8 scanlines',
    channels: { minimum, maximum, alphaValues, ...(entry.role === 'normal' ? { maxNormalLengthError } : {}) } };
}
function decompressKTX(bytes, entry, metrics) {
  for (const level of metrics.levels) {
    let decoded;
    try { decoded = zstdDecompressSync(bytes.subarray(level.byteOffset, level.byteOffset + level.byteLength),
      { maxOutputLength: level.uncompressedByteLength }); }
    catch { throw new TextureSpecimenError('KTX_ZSTD_DECODE', `Invalid Zstd frame: ${entry.id}, mip ${level.level}`); }
    requireValue(decoded.length === level.uncompressedByteLength, 'KTX_ZSTD_DECODE', `Incorrect UASTC block allocation: ${entry.id}, mip ${level.level}`);
  }
  return { ...metrics, zstdDecompressed: true, decoded: false,
    qualification: 'All Zstd frames expand to the declared UASTC blocks; pixel transcoding/GPU rendering remains a separate gate.' };
}
async function validateAuthoring(manifest) {
  const metadata = manifest.authoring;
  requireValue(metadata && typeof metadata === 'object', 'AUTHORING_PROFILE', 'Missing source recipe/generator identities');
  const loaded = {};
  for (const [key, relative] of [['recipe', 'authoring/texture_specimen/recipe.json'], ['generator', 'authoring/texture_specimen/build.py']]) {
    requireValue(metadata[key]?.uri === relative && Number.isSafeInteger(metadata[key].bytes) && metadata[key].bytes > 0
      && /^[a-f0-9]{64}$/.test(metadata[key].sha256), 'AUTHORING_PROFILE', 'Authoring identities must name the exact isolated source files');
    loaded[key] = await verifyIdentity(await safeRead(PACKAGE, relative), metadata[key]);
  }
  const recipe = readJSON(loaded.recipe, 'recipe.json');
  const encoder = readJSON(await safeRead(HERE, 'encoder-toolchain.json'), 'encoder-toolchain.json');
  requireValue(sameJSON(manifest.encoder, encoder), 'ENCODER_PIN', 'Encoder metadata differs from the reviewed toolchain pin');
  requireValue(sameJSON(metadata.channels, recipe.channels) && sameJSON(manifest.acceptance, recipe.acceptance)
    && sameJSON(manifest.palette, recipe.palette), 'AUTHORING_PROFILE', 'Recipe channels, palette or acceptance metadata differ');
  return { recipe: metadata.recipe, generator: metadata.generator,
    encoderVersion: encoder.version, encoderExecutable: encoder.executable };
}

export async function validateDirectory(directory = DEFAULT_DIRECTORY) {
  const resolved = path.resolve(directory);
  let canonical;
  try { canonical = await realpath(resolved); }
  catch (error) {
    if (error.code === 'ENOENT') throw new TextureSpecimenError('FILE_MISSING', 'Specimen directory is missing');
    throw error;
  }
  requireValue(canonical === resolved, 'SYMLINK_UNSUPPORTED', 'Specimen directory must not traverse a symlink');
  const manifestBytes = await safeRead(resolved, 'specimen.json', 1024 * 1024);
  const manifest = validateManifest(readJSON(manifestBytes, 'specimen.json'));
  const inventory = await validateInventory(resolved, manifest);
  const catalog = readJSON(await sourceBytes(manifest.source.catalog), 'catalog.json');
  const asset = catalog.assets.find(item => item.assetId === manifest.source.assetId);
  requireValue(asset, 'SOURCE_PROFILE', 'Workshop source is missing from the retained catalog');
  const authoring = await validateAuthoring(manifest);
  const textureResults = [], modelResults = [], sourceResults = [];
  for (const entry of manifest.textures) {
    for (const variant of ['png', 'ktx2']) {
      const bytes = await safeRead(resolved, entry[variant].uri, 4 * 1024 * 1024);
      const metrics = await validateTexture(bytes, entry, variant);
      textureResults.push(variant === 'png' ? decodePNG(bytes, entry, metrics) : decompressKTX(bytes, entry, metrics));
    }
  }
  for (const lod of manifest.lods) {
    const source = await sourceBytes(lod.source), contract = asset.lods.find(item => item.level === lod.level);
    requireValue(contract && contract.sha256 === lod.source.sha256 && contract.bytes === lod.source.bytes,
      'SOURCE_PIN', 'Catalog LOD identity differs from the pinned source');
    // Invoke the unchanged material-factor profile on the unchanged original.
    const inspected = inspectCatalogGLB(source, { ...asset, ...contract, sockets: [] });
    sourceResults.push({ level: lod.level, bytes: inspected.bytes, sha256: inspected.sha256,
      triangles: inspected.triangles, meshNodes: inspected.meshNodes, bounds: inspected.bounds });
    for (const variant of ['png', 'ktx2']) {
      const bytes = await safeRead(resolved, lod.variants[variant].uri);
      const { document, ...metrics } = await validateGLB(bytes, manifest, lod.level, variant, { sourceBytes: source });
      modelResults.push({ ...metrics, sha256: lod.variants[variant].sha256 });
    }
  }
  return { format: 'observatory-texture-static-validation/v1', status: 'PASS',
    profile: manifest.profile, productionApproved: false, installed: false,
    manifest: { uri: 'specimen.json', bytes: manifestBytes.length, sha256: await sha256(manifestBytes) },
    scope: 'Pinned source identity; unchanged catalog geometry contract; copied geometry/BIN; strict material/texture references; PNG decode; KTX2 headers/DFD/mips and Zstd decompression. GPU transcoding, appearance and production acceptance remain separate.',
    source: { baseCommit: manifest.source.baseCommit, catalog: manifest.source.catalog, lods: sourceResults },
    authoring, inventory, textures: textureResults, models: modelResults,
    totals: { textureFiles: textureResults.length, models: modelResults.length,
      pngBytes: textureResults.filter(item => item.variant === 'png').reduce((sum, item) => sum + item.bytes, 0),
      ktx2Bytes: textureResults.filter(item => item.variant === 'ktx2').reduce((sum, item) => sum + item.bytes, 0),
      pngRgba8FullMipBytes: textureResults.filter(item => item.variant === 'png').reduce((sum, item) => sum + item.rgba8FullMipBytes, 0),
      ktxUastcBlockBytes: textureResults.filter(item => item.variant === 'ktx2').reduce((sum, item) => sum + item.uastcBlockBytes, 0) } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    requireValue(args.length === 0 || args.length === 2 && args[0] === '--directory', 'ARGUMENTS',
      'Usage: node authoring/texture_specimen/validate.mjs [--directory PATH]');
    console.log(JSON.stringify(await validateDirectory(args[1] ?? DEFAULT_DIRECTORY), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ format: 'observatory-texture-static-validation/v1', status: 'FAIL',
      code: error.code ?? 'UNEXPECTED_ERROR', message: error.message }, null, 2));
    process.exitCode = 1;
  }
}
