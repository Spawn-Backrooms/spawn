/** Browser/Node structural contract for the isolated workshop texture specimen.
 * This does not approve production appearance or prove a GPU decoder works.
 * Keep the delivered material-factor catalog and its validator independent.
 */
export const PROFILE = 'isolated-texture-v1';
export const BASE_COMMIT = '3843247160cd7261312b5dc03348876e47fa60f1';
export const SOURCE_PINS = Object.freeze({
  catalog: Object.freeze({ uri: '../catalog-v1/catalog.json', bytes: 178058,
    sha256: '3f3127642b0c004790f18978bf48c76621b128529eef6709276957551149ebbf' }),
  lods: Object.freeze([
    Object.freeze({ uri: '../catalog-v1/backroom_01_workshop/lod0.glb', bytes: 1050152,
      sha256: '76583af6a785efd071733e607aaf22a7f27ef3d0ef5f6d69b9e1db5886312d80' }),
    Object.freeze({ uri: '../catalog-v1/backroom_01_workshop/lod1.glb', bytes: 373700,
      sha256: '409027d92d46cc3aa8c1a87b5f4c5c8ec3e0a89454153f548380baa5ea6dd77e' }),
    Object.freeze({ uri: '../catalog-v1/backroom_01_workshop/lod2.glb', bytes: 92740,
      sha256: '248e175451bc57493a9a29dbcae675e67786c1286d9df83caa7bb0ced5d43f92' }),
  ]),
});
export const TEXTURE_SPECS = Object.freeze(['concrete', 'copper', 'green', 'panel'].flatMap(set =>
  ['baseColor', 'normal', 'orm', ...(['green', 'panel'].includes(set) ? ['emissive'] : [])]
    .map(role => Object.freeze({ id: `${set}.${role}`, set, role,
      colorSpace: ['baseColor', 'emissive'].includes(role) ? 'srgb' : 'linear' }))));

const MAX_MODEL_BYTES = 16 * 1024 * 1024;
const MAX_TEXTURE_BYTES = 4 * 1024 * 1024;
const ROLE_SET = new Map([['stone', 'concrete'], ['dark', 'concrete'], ['copper', 'copper'],
  ['green', 'green'], ['screen', 'panel']]);
const SAMPLER = { wrapS: 10497, wrapT: 10497, magFilter: 9729, minFilter: 9987 };
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const KTX_SIGNATURE = [171, 75, 84, 88, 32, 50, 48, 187, 13, 10, 26, 10];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
const copy = value => structuredClone(value);

export class TextureSpecimenError extends Error {
  constructor(code, message) { super(message); this.name = 'TextureSpecimenError'; this.code = code; }
}
function requireValue(condition, code, message) {
  if (!condition) throw new TextureSpecimenError(code, message);
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
export function sameJSON(a, b) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function exact(a, b, code, description) {
  requireValue(sameJSON(a, b), code, description);
}
function typedBytes(input) {
  requireValue(input instanceof Uint8Array || input instanceof ArrayBuffer, 'BYTES_REQUIRED', 'Expected a byte array');
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}
function equalBytes(a, b) { return a.length === b.length && a.every((byte, index) => byte === b[index]); }
export async function sha256(input) {
  const bytes = typedBytes(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function descriptor(value, uri, maximum) {
  requireValue(record(value) && sameJSON(Object.keys(value).sort(), ['bytes', 'sha256', 'uri'])
    && value.uri === uri && integer(value.bytes, 1) && value.bytes <= maximum
    && typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256),
  'FILE_DESCRIPTOR', `Expected bounded, hashed file ${uri}`);
}
export async function verifyIdentity(input, identity) {
  const bytes = typedBytes(input);
  requireValue(bytes.byteLength === identity.bytes, 'FILE_SIZE', `Byte length differs: ${identity.uri}`);
  requireValue(await sha256(bytes) === identity.sha256, 'FILE_HASH', `SHA-256 differs: ${identity.uri}`);
  return bytes;
}
function validateEntry(entry, index) {
  const expected = TEXTURE_SPECS[index];
  requireValue(record(entry) && expected && entry.id === expected.id && entry.set === expected.set
    && entry.role === expected.role && entry.colorSpace === expected.colorSpace,
  'TEXTURE_PROFILE', 'Texture sets, roles, order and color spaces must match the isolated profile');
  requireValue(entry.width === 256 && entry.height === 256 && entry.mipLevels === 9,
    'TEXTURE_DIMENSIONS', `${entry.id}: expected 256 x 256 and nine GPU mip levels`);
  for (const variant of ['png', 'ktx2'])
    descriptor(entry[variant], `textures/${variant}/${entry.set}-${entry.role}.${variant}`, MAX_TEXTURE_BYTES);
}

export function validateManifest(manifest) {
  requireValue(record(manifest) && manifest.format === 'observatory-texture-specimen/v1'
    && manifest.profile === PROFILE && manifest.status === 'candidate'
    && manifest.productionApproved === false && manifest.installed === false,
  'SPECIMEN_STATUS', 'Expected an isolated, uninstalled candidate specimen');
  const source = manifest.source;
  requireValue(record(source) && source.assetId === 'catalog-v1/backroom_01_workshop'
    && source.sourceAssetId === 'backroom_01_workshop' && source.baseCommit === BASE_COMMIT
    && source.blender === '4.3.2' && source.three === '0.180.0',
  'SOURCE_PROFILE', 'The specimen source and tool versions are pinned');
  exact(source.catalog, SOURCE_PINS.catalog, 'SOURCE_PIN', 'The retained catalog identity differs from its reviewed pin');
  requireValue(manifest.palette?.green === '#4CFFA9' && manifest.palette.copperEmissive === false,
    'PALETTE_PROFILE', 'SPAWN green and non-emissive copper are required');
  requireValue(Array.isArray(manifest.textures) && manifest.textures.length === TEXTURE_SPECS.length,
    'TEXTURE_COUNT', 'Exactly fourteen complete material maps are required');
  manifest.textures.forEach(validateEntry);
  requireValue(Array.isArray(manifest.lods) && manifest.lods.length === 3, 'LOD_PROFILE', 'All three source LODs are required');
  manifest.lods.forEach((lod, level) => {
    requireValue(record(lod) && lod.level === level, 'LOD_PROFILE', 'LOD order must be 0, 1, 2');
    exact(lod.source, SOURCE_PINS.lods[level], 'SOURCE_PIN', `LOD${level} source differs from its reviewed pin`);
    requireValue(record(lod.variants), 'VARIANT_PROFILE', 'PNG and KTX2 models are required');
    exact(Object.keys(lod.variants).sort(), ['ktx2', 'png'], 'VARIANT_PROFILE', 'Only PNG and KTX2 variants are qualified');
    for (const variant of ['png', 'ktx2']) descriptor(lod.variants[variant], `${variant}-lod${level}.glb`, MAX_MODEL_BYTES);
    requireValue(Array.isArray(lod.bindings) && lod.bindings.length > 0 && lod.bindings.length <= 1000,
      'BINDINGS_PROFILE', 'Every source primitive must have an explicit material binding');
    const seen = new Set();
    for (const binding of lod.bindings) {
      requireValue(record(binding) && ['mesh', 'primitive', 'sourceMaterial', 'material'].every(key => integer(binding[key]))
        && Array.isArray(binding.nodes) && binding.nodes.length > 0 && binding.nodes.length <= 1000
        && binding.nodes.every(name => typeof name === 'string' && name.length > 0)
        && new Set(binding.nodes).size === binding.nodes.length
        && (binding.textureSet === null || ['concrete', 'copper', 'green', 'panel'].includes(binding.textureSet))
        && ['usable-uv0', 'missing-uv0', 'factor-only-lettering'].includes(binding.reason),
      'BINDINGS_PROFILE', 'Invalid primitive material binding');
      const key = `${binding.mesh}/${binding.primitive}`;
      requireValue(!seen.has(key), 'BINDINGS_PROFILE', `Duplicate primitive binding ${key}`);
      seen.add(key);
    }
  });
  return manifest;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function inspectPNG(bytes, entry) {
  requireValue(bytes.length >= 57 && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte), 'PNG_HEADER', 'Missing PNG signature');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [], idat = [];
  let cursor = 8;
  while (cursor < bytes.length) {
    requireValue(cursor + 12 <= bytes.length, 'PNG_RANGE', 'Truncated PNG chunk header');
    const length = view.getUint32(cursor), end = cursor + 12 + length;
    requireValue(end <= bytes.length, 'PNG_RANGE', 'PNG chunk exceeds the file');
    const kind = String.fromCharCode(...bytes.subarray(cursor + 4, cursor + 8));
    requireValue(crc32(bytes.subarray(cursor + 4, end - 4)) === view.getUint32(end - 4), 'PNG_CRC', `PNG ${kind} CRC differs`);
    chunks.push(kind);
    const offset = cursor + 8;
    if (kind === 'IHDR') {
      requireValue(chunks.length === 1 && length === 13 && view.getUint32(offset) === entry.width
        && view.getUint32(offset + 4) === entry.height && equalBytes(bytes.subarray(offset + 8, offset + 13), new Uint8Array([8, 6, 0, 0, 0])),
      'PNG_DIMENSIONS', 'Expected non-interlaced 256 x 256 RGBA8 PNG');
    } else if (kind === 'sRGB') {
      requireValue(entry.colorSpace === 'srgb' && length === 1 && bytes[offset] === 0, 'PNG_COLOR_SPACE', 'Unexpected PNG sRGB interpretation');
    } else if (kind === 'gAMA') {
      requireValue(entry.colorSpace === 'linear' && length === 4 && view.getUint32(offset) === 100000,
        'PNG_COLOR_SPACE', 'Data maps must declare linear PNG gamma');
    } else if (kind === 'IDAT') {
      requireValue(length > 0, 'PNG_DATA', 'PNG image data cannot be empty');
      idat.push({ byteOffset: offset, byteLength: length });
    } else if (kind === 'IEND') {
      requireValue(length === 0 && end === bytes.length, 'PNG_RANGE', 'IEND must terminate the PNG');
    } else throw new TextureSpecimenError('PNG_CHUNK', `PNG chunk is outside the authored profile: ${kind}`);
    cursor = end;
  }
  exact(chunks, ['IHDR', entry.colorSpace === 'srgb' ? 'sRGB' : 'gAMA', 'IDAT', 'IEND'],
    'PNG_CHUNKS', 'Expected the complete authored PNG chunk sequence');
  return { format: 'png', width: entry.width, height: entry.height, colorSpace: entry.colorSpace,
    physicalMipLevels: 1, gpuMipLevels: 9, rgba8BaseLevelBytes: 256 * 256 * 4,
    rgba8FullMipBytes: 349524, idat, decoded: false };
}
function inspectKTX2(bytes, entry) {
  requireValue(bytes.length >= 340 && KTX_SIGNATURE.every((byte, i) => bytes[i] === byte), 'KTX_HEADER', 'Missing KTX2 signature');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = offset => view.getUint32(offset, true);
  function u64(offset) {
    const value = view.getBigUint64(offset, true);
    requireValue(value <= BigInt(Number.MAX_SAFE_INTEGER), 'KTX_RANGE', 'KTX2 offset exceeds safe integer range');
    return Number(value);
  }
  requireValue(u32(12) === 0 && u32(16) === 1 && u32(20) === 256 && u32(24) === 256
    && u32(28) === 0 && u32(32) === 0 && u32(36) === 1 && u32(40) === 9 && u32(44) === 2,
  'KTX_PROFILE', 'Expected a 256 x 256 UASTC/Zstd 2D texture with nine explicit mips');
  const dfd = u32(48), dfdLength = u32(52), kvd = u32(56), kvdLength = u32(60);
  requireValue(dfd === 296 && dfdLength === 44 && kvd === 340 && kvdLength > 0 && kvdLength % 4 === 0
    && kvd + kvdLength <= bytes.length && u64(64) === 0 && u64(72) === 0,
  'KTX_RANGE', 'Invalid KTX2 descriptor, metadata or global-data ranges');
  requireValue(u32(dfd) === 44 && u32(dfd + 4) === 0 && view.getUint16(dfd + 8, true) === 2
    && view.getUint16(dfd + 10, true) === 40 && bytes[dfd + 12] === 166
    && bytes[dfd + 15] === 0 && equalBytes(bytes.subarray(dfd + 16, dfd + 28), new Uint8Array([3, 3, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0]))
    && view.getUint16(dfd + 28, true) === 0 && bytes[dfd + 30] === 127 && [0, 3].includes(bytes[dfd + 31])
    && u32(dfd + 32) === 0 && u32(dfd + 36) === 0 && u32(dfd + 40) === 0xffffffff,
  'KTX_DFD', 'Expected straight-alpha UASTC LDR RGBA/RGB blocks');
  requireValue(bytes[dfd + 13] === (entry.colorSpace === 'srgb' ? 1 : 0)
    && bytes[dfd + 14] === (entry.colorSpace === 'srgb' ? 2 : 1),
  'KTX_COLOR_SPACE', 'KTX2 primaries/transfer differ from the material slot');
  requireValue(entry.id !== 'panel.baseColor' || bytes[dfd + 31] === 3,
    'KTX_ALPHA', 'The panel alpha coupon requires RGBA UASTC');
  const metadata = {}, decoder = new TextDecoder('utf-8', { fatal: true });
  let cursor = kvd;
  while (cursor < kvd + kvdLength) {
    requireValue(cursor + 4 <= kvd + kvdLength, 'KTX_METADATA', 'Truncated metadata header');
    const length = u32(cursor), start = cursor + 4, end = start + length;
    const padded = end + (4 - length % 4) % 4;
    requireValue(length > 1 && padded <= kvd + kvdLength, 'KTX_METADATA', 'Metadata exceeds the KTX2 range');
    const separator = bytes.indexOf(0, start);
    requireValue(separator > start && separator < end && bytes[end - 1] === 0,
      'KTX_METADATA', 'Expected null-terminated KTX2 text metadata');
    const key = decoder.decode(bytes.subarray(start, separator)), value = decoder.decode(bytes.subarray(separator + 1, end - 1));
    requireValue(['KTXorientation', 'KTXswizzle', 'KTXwriter', 'KTXwriterScParams'].includes(key)
      && !Object.hasOwn(metadata, key) && !value.includes('\0') && bytes.subarray(end, padded).every(byte => byte === 0),
    'KTX_METADATA', 'Unknown, duplicated or malformed KTX2 metadata');
    metadata[key] = value;
    cursor = padded;
  }
  requireValue(metadata.KTXorientation === 'rd' && (!metadata.KTXswizzle || metadata.KTXswizzle === 'rgba')
    && metadata.KTXwriter === 'ktx create v4.4.2 / libktx v4.4.2'
    && metadata.KTXwriterScParams === '--uastc-quality 4 --threads 1 --zstd 18',
  'KTX_METADATA', 'KTX2 orientation/swizzle/encoder metadata differs from the pinned profile');
  const levels = [];
  for (let level = 0; level < 9; level++) {
    const width = Math.max(1, 256 >> level), offset = 80 + level * 24;
    const byteOffset = u64(offset), byteLength = u64(offset + 8), uncompressedByteLength = u64(offset + 16);
    requireValue(byteLength >= 4 && byteOffset >= kvd + kvdLength && byteOffset + byteLength <= bytes.length
      && uncompressedByteLength === Math.ceil(width / 4) ** 2 * 16,
    'KTX_LEVEL_RANGE', `Invalid mip ${level} length, dimensions or allocation`);
    requireValue(u32(byteOffset) === 0xfd2fb528, 'KTX_ZSTD', `Mip ${level} does not begin with a Zstd frame`);
    levels.push({ level, width, height: width, byteOffset, byteLength, uncompressedByteLength });
  }
  cursor = kvd + kvdLength;
  for (const level of [...levels].reverse()) {
    requireValue(level.byteOffset === cursor, 'KTX_LEVEL_RANGE', 'KTX2 mip ranges overlap, contain gaps or are out of storage order');
    cursor += level.byteLength;
  }
  requireValue(cursor === bytes.length, 'KTX_LEVEL_RANGE', 'KTX2 contains trailing data');
  return { format: 'ktx2', codec: 'UASTC LDR 4x4', supercompression: 'Zstandard', width: 256, height: 256,
    colorSpace: entry.colorSpace, physicalMipLevels: 9, gpuMipLevels: 9, levels,
    uastcBlockBytes: levels.reduce((total, level) => total + level.uncompressedByteLength, 0),
    decoded: false, metadata };
}

export async function validateTexture(input, entry, variant) {
  requireValue(['png', 'ktx2'].includes(variant), 'VARIANT_PROFILE', 'Unknown texture variant');
  validateEntry(entry, TEXTURE_SPECS.findIndex(spec => spec.id === entry?.id));
  const bytes = await verifyIdentity(input, entry[variant]);
  const result = variant === 'png' ? inspectPNG(bytes, entry) : inspectKTX2(bytes, entry);
  return { id: entry.id, variant, bytes: bytes.length, sha256: entry[variant].sha256, ...result };
}

function parseGLB(input) {
  const bytes = typedBytes(input);
  requireValue(bytes.length >= 28 && bytes.length <= MAX_MODEL_BYTES, 'GLB_SIZE', 'GLB exceeds the bounded profile');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireValue(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2
    && view.getUint32(8, true) === bytes.length, 'GLB_HEADER', 'Invalid GLB header/declared length');
  const jsonLength = view.getUint32(12, true), binHeader = 20 + jsonLength;
  requireValue(jsonLength > 0 && jsonLength % 4 === 0 && view.getUint32(16, true) === 0x4e4f534a
    && binHeader + 8 <= bytes.length, 'GLB_JSON', 'Invalid GLB JSON chunk');
  let document;
  try { document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, binHeader))); }
  catch { throw new TextureSpecimenError('GLB_JSON', 'GLB JSON must be strict UTF-8 JSON'); }
  const binLength = view.getUint32(binHeader, true);
  requireValue(binLength > 0 && binLength % 4 === 0 && view.getUint32(binHeader + 4, true) === 0x004e4942
    && binHeader + 8 + binLength === bytes.length, 'GLB_BIN', 'Exactly one complete BIN chunk is required');
  requireValue(record(document) && document.asset?.version === '2.0', 'GLTF_VERSION', 'Expected glTF 2.0');
  return { document, bin: bytes.subarray(binHeader + 8), binChunk: bytes.subarray(binHeader) };
}
function expectedClone(original, textures) {
  const material = copy(original), role = original.extras.catalog_material_role, set = ROLE_SET.get(role);
  const index = key => textures.findIndex(entry => entry.id === `${set}.${key}`);
  material.name += '_TEXTURE_SPECIMEN';
  material.extras = { ...material.extras, texture_profile: PROFILE, texture_set: set, source_material: original.name };
  material.pbrMetallicRoughness = { baseColorFactor: role === 'dark' ? [0.12, 0.12, 0.12, 1] : [1, 1, 1, 1],
    metallicFactor: 1, roughnessFactor: 1, baseColorTexture: { index: index('baseColor') },
    metallicRoughnessTexture: { index: index('orm') } };
  material.normalTexture = { index: index('normal'), scale: 1 };
  material.occlusionTexture = { index: index('orm'), strength: 1 };
  material.alphaMode = 'OPAQUE';
  delete material.emissiveFactor;
  delete material.extensions;
  if (set === 'green' || set === 'panel') {
    material.emissiveFactor = [1, 1, 1];
    material.emissiveTexture = { index: index('emissive') };
    if (set === 'green') material.extensions = { KHR_materials_emissive_strength: { emissiveStrength: 1.25 } };
  }
  return material;
}
function uvReader(source) {
  const document = source.document, view = new DataView(source.bin.buffer, source.bin.byteOffset, source.bin.byteLength);
  const cache = new Map();
  function accessor(index, uv) {
    const key = `${index}/${uv}`;
    if (cache.has(key)) return cache.get(key);
    const item = document.accessors?.[index], buffer = document.bufferViews?.[item?.bufferView];
    const size = uv ? 4 : ({ 5121: 1, 5123: 2, 5125: 4 })[item?.componentType], width = uv ? 2 : 1;
    requireValue(item && buffer && (uv ? item.type === 'VEC2' && item.componentType === 5126 : item.type === 'SCALAR' && size)
      && !item.normalized && !item.sparse && integer(item.count, 1) && item.count <= 1000000 && buffer.buffer === 0,
    'UV_PROFILE', 'Expected bounded FLOAT UV0 and unsigned triangle indices');
    const stride = buffer.byteStride ?? size * width, relative = item.byteOffset ?? 0, start = (buffer.byteOffset ?? 0) + relative;
    requireValue(integer(start) && integer(relative) && integer(stride, size * width)
      && relative + (item.count - 1) * stride + size * width <= buffer.byteLength
      && start + (item.count - 1) * stride + size * width <= source.bin.length,
    'UV_RANGE', 'UV/index accessor exceeds the original embedded buffer');
    const result = [];
    for (let i = 0; i < item.count; i++) {
      const offset = start + i * stride;
      if (uv) result.push([view.getFloat32(offset, true), view.getFloat32(offset + 4, true)]);
      else result.push(size === 1 ? view.getUint8(offset) : size === 2 ? view.getUint16(offset, true) : view.getUint32(offset, true));
    }
    cache.set(key, result);
    return result;
  }
  return primitive => {
    const values = accessor(primitive.attributes.TEXCOORD_0, true);
    const count = document.accessors[primitive.attributes.POSITION].count;
    requireValue(values.length === count && values.every(pair => pair.every(Number.isFinite)), 'UV_PROFILE', 'UV0 must be finite and match position count');
    const indices = primitive.indices === undefined ? Array.from({ length: count }, (_, i) => i) : accessor(primitive.indices, false);
    requireValue(indices.length % 3 === 0 && indices.every(index => integer(index) && index < count), 'UV_RANGE', 'Invalid UV triangle indices');
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [values[indices[i]], values[indices[i + 1]], values[indices[i + 2]]];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      requireValue(Math.abs(area) > 1e-12, 'UV_DEGENERATE', 'A textured primitive contains a degenerate UV triangle');
    }
  };
}

export async function validateGLB(input, manifest, level, variant, { sourceBytes } = {}) {
  validateManifest(manifest);
  requireValue(integer(level) && level <= 2 && ['png', 'ktx2'].includes(variant), 'VARIANT_PROFILE', 'Unknown LOD/variant');
  const lod = manifest.lods[level];
  await verifyIdentity(input, lod.variants[variant]);
  requireValue(sourceBytes !== undefined, 'SOURCE_REQUIRED', 'Pinned original GLB bytes are required before rendering');
  await verifyIdentity(sourceBytes, SOURCE_PINS.lods[level]);
  const source = parseGLB(sourceBytes), candidate = parseGLB(input), original = source.document, document = candidate.document;
  requireValue(equalBytes(candidate.binChunk, source.binChunk), 'GEOMETRY_CHANGED', 'The entire original BIN chunk must remain byte-identical');
  const expected = copy(original), clones = new Map(), expectedBindings = [], verifyUV = uvReader(source);
  for (const [index, material] of original.materials.entries()) {
    if (ROLE_SET.has(material.extras?.catalog_material_role)) {
      clones.set(index, expected.materials.length);
      expected.materials.push(expectedClone(material, manifest.textures));
    }
  }
  requireValue(clones.size === 5, 'SOURCE_MATERIALS', 'Expected exactly five textured material clones');
  for (const [meshIndex, mesh] of original.meshes.entries()) {
    const names = original.nodes.filter(node => node.mesh === meshIndex).map(node => node.name);
    for (const [primitiveIndex, primitive] of mesh.primitives.entries()) {
      const sourceMaterial = primitive.material, role = original.materials[sourceMaterial].extras.catalog_material_role;
      const eligible = Object.hasOwn(primitive.attributes, 'TEXCOORD_0') && ROLE_SET.has(role);
      if (eligible) verifyUV(primitive);
      const material = eligible ? clones.get(sourceMaterial) : sourceMaterial;
      expected.meshes[meshIndex].primitives[primitiveIndex].material = material;
      expectedBindings.push({ mesh: meshIndex, primitive: primitiveIndex, nodes: names, sourceMaterial, material,
        textureSet: eligible ? ROLE_SET.get(role) : null,
        reason: eligible ? 'usable-uv0' : ['ink', 'white'].includes(role) ? 'factor-only-lettering' : 'missing-uv0' });
    }
  }
  exact(lod.bindings, expectedBindings, 'BINDINGS_CHANGED', 'Material bindings must cover every original primitive and preserve factor-only exclusions');
  expected.images = manifest.textures.map(entry => ({ uri: entry[variant].uri, mimeType: variant === 'png' ? 'image/png' : 'image/ktx2' }));
  expected.textures = manifest.textures.map((_, index) => variant === 'png'
    ? { sampler: 0, source: index } : { sampler: 0, extensions: { KHR_texture_basisu: { source: index } } });
  expected.samplers = [SAMPLER];
  if (variant === 'ktx2') {
    expected.extensionsUsed = [...original.extensionsUsed ?? [], 'KHR_texture_basisu'];
    expected.extensionsRequired = ['KHR_texture_basisu'];
  }
  exact(document.images, expected.images, 'IMAGE_REFERENCES', 'Images must use the exact validated specimen files and MIME types');
  exact(document.textures, expected.textures, 'TEXTURE_REFERENCES', 'Invalid or fallback texture references');
  exact(document.samplers, expected.samplers, 'SAMPLER_PROFILE', 'Expected repeat wrapping and trilinear mip filtering');
  exact(document.materials, expected.materials, 'MATERIAL_PROFILE', 'Original factors or isolated material clone contracts differ');
  exact(document.extensionsUsed, expected.extensionsUsed, 'EXTENSION_PROFILE', 'Unqualified extension declaration');
  exact(document.extensionsRequired, expected.extensionsRequired, 'EXTENSION_PROFILE', 'KTX2 must be required without fallback; PNG keeps the original profile');
  exact(document, expected, 'SOURCE_STRUCTURE_CHANGED', 'Only the explicit material bindings and texture arrays may differ from the pinned original');
  const texturedBindings = expectedBindings.filter(binding => binding.textureSet !== null).length;
  return { document, level, variant, geometryPreserved: true, sourceSha256: SOURCE_PINS.lods[level].sha256,
    bytes: typedBytes(input).length, materials: document.materials.length, texturedBindings,
    factorOnlyBindings: expectedBindings.length - texturedBindings,
    exclusions: expectedBindings.filter(binding => binding.textureSet === null) };
}
