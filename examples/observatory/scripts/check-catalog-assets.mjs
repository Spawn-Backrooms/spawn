/** Independent static checks of actual catalog GLB payloads and source-pinned delivery.
 * No Blender, installed package, source regeneration, network, or GPU is needed.
 * This profile is static, uncompressed, embedded-buffer glTF 2.0 geometry with
 * material factors. It does not qualify texture codecs or production appearance.
 */
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Matrix4, Quaternion, Vector3 } from '../web/vendor/three.module.js';
import { validateRoomAsset } from './validate-room-asset.mjs';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSV = 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv';
const DERIVATIVES = 'authoring/catalog_work/derivatives.json';
const KIT_SOCKETS = 'authoring/catalog_work/kit-socket-contract.v1.json';
const MAX_BYTES = 16 * 1024 * 1024;
const COMPONENTS = new Map([[5120, ['getInt8', 1]], [5121, ['getUint8', 1]],
  [5122, ['getInt16', 2]], [5123, ['getUint16', 2]], [5125, ['getUint32', 4]], [5126, ['getFloat32', 4]]]);
const WIDTHS = new Map([['SCALAR', 1], ['VEC2', 2], ['VEC3', 3], ['VEC4', 4]]);
const ROOMS = new Set(['ShellFamily', 'PrivateVariant', 'HeroRoom', 'InstitutionalMonolith']);
const GROUPS = ['Shell_Exterior', 'Interior_Static', 'BlastShutter_Front', 'Colliders_Raycast'];
const ANCHORS = ['Anchor_ECON', 'Anchor_GOV', 'Anchor_IN', 'Anchor_OUT'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min;

export class CatalogAssetError extends Error {
  constructor(code, message) { super(message); this.name = 'CatalogAssetError'; this.code = code; }
}
function requireValue(condition, code, message) {
  if (!condition) throw new CatalogAssetError(code, message);
}
function near(actual, expected, epsilon, description) {
  requireValue(Array.isArray(actual) && Array.isArray(expected) && actual.length === expected.length
    && actual.every((value, i) => Number.isFinite(value) && Number.isFinite(expected[i]) && Math.abs(value - expected[i]) <= epsilon),
  'METRIC_MISMATCH', `${description}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
}
function safeRelative(value) {
  return typeof value === 'string' && value.length > 0 && value.length < 1024 && !/[\\\u0000-\u001f\u007f]/.test(value)
    && !value.startsWith('/') && !value.includes(':') && value.split('/').every(p => p && p !== '.' && p !== '..');
}
async function safeRead(base, relative) {
  requireValue(safeRelative(relative), 'PATH_INVALID', `Unsafe catalog path: ${relative}`);
  let current = base;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    const info = await lstat(current);
    requireValue(!info.isSymbolicLink(), 'SYMLINK_UNSUPPORTED', `Symlink in catalog path: ${relative}`);
  }
  requireValue((await lstat(current)).isFile(), 'FILE_REQUIRED', `Not a regular file: ${relative}`);
  return readFile(current);
}

export function inspectCatalogGLB(input, contract) {
  const bytes = Buffer.from(input);
  requireValue(bytes.length >= 28 && bytes.length <= MAX_BYTES, 'GLB_SIZE', 'Catalog GLB exceeds the bounded profile');
  requireValue(bytes.readUInt32LE(0) === 0x46546c67 && bytes.readUInt32LE(4) === 2
    && bytes.readUInt32LE(8) === bytes.length, 'GLB_HEADER', 'GLB header/declared length mismatch');
  const jsonLength = bytes.readUInt32LE(12);
  requireValue(jsonLength > 0 && jsonLength % 4 === 0 && bytes.readUInt32LE(16) === 0x4e4f534a
    && 28 + jsonLength <= bytes.length, 'GLB_JSON', 'Invalid first JSON chunk');
  let gltf;
  try { gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength))); }
  catch { throw new CatalogAssetError('GLB_JSON', 'GLB JSON must be strict UTF-8 JSON'); }
  const binHeader = 20 + jsonLength, binLength = bytes.readUInt32LE(binHeader);
  requireValue(binLength > 0 && binLength % 4 === 0 && bytes.readUInt32LE(binHeader + 4) === 0x004e4942
    && binHeader + 8 + binLength === bytes.length, 'GLB_BIN', 'Exactly one complete embedded BIN chunk is required');
  const bin = bytes.subarray(binHeader + 8), data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  requireValue(record(gltf) && gltf.asset?.version === '2.0', 'GLTF_VERSION', 'Expected glTF 2.0');
  const pending = [gltf];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'number') requireValue(Number.isFinite(value), 'JSON_NONFINITE', 'Nonfinite JSON number');
    else if (value && typeof value === 'object') pending.push(...Object.values(value));
  }
  for (const field of ['animations', 'skins', 'images', 'textures', 'cameras'])
    requireValue(!gltf[field]?.length, 'STATIC_PROFILE', `${field} is outside this static material-factor profile`);
  const extensionAllowlist = new Set(['KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_specular']);
  for (const extension of [...gltf.extensionsUsed ?? [], ...gltf.extensionsRequired ?? []])
    requireValue(extensionAllowlist.has(extension), 'EXTENSION_UNSUPPORTED', `Unqualified extension: ${extension}`);
  requireValue(Array.isArray(gltf.buffers) && gltf.buffers.length === 1 && !Object.hasOwn(gltf.buffers[0], 'uri')
    && integer(gltf.buffers[0].byteLength, 1) && gltf.buffers[0].byteLength <= binLength
    && binLength - gltf.buffers[0].byteLength <= 3, 'EMBEDDED_BUFFER', 'Exactly one embedded buffer is required');
  const views = gltf.bufferViews, accessors = gltf.accessors, nodes = gltf.nodes, meshes = gltf.meshes;
  requireValue([views, accessors, nodes, meshes].every(Array.isArray) && nodes.length > 0 && nodes.length <= 20000
    && accessors.length <= 50000, 'ARRAY_PROFILE', 'Missing or oversized geometry arrays');
  for (const view of views) {
    const offset = view.byteOffset ?? 0;
    requireValue(record(view) && view.buffer === 0 && integer(offset) && integer(view.byteLength, 1)
      && offset + view.byteLength <= gltf.buffers[0].byteLength && !view.extensions,
    'VIEW_RANGE', 'Invalid/unqualified buffer view');
    if (view.byteStride !== undefined) requireValue(integer(view.byteStride, 4) && view.byteStride <= 252
      && view.byteStride % 4 === 0, 'VIEW_STRIDE', 'Invalid interleaved stride');
  }
  const decoded = new Map();
  let decodedComponents = 0;
  function accessor(index) {
    requireValue(integer(index) && index < accessors.length, 'ACCESSOR_REFERENCE', 'Invalid accessor index');
    if (decoded.has(index)) return decoded.get(index);
    const a = accessors[index], width = WIDTHS.get(a?.type), format = COMPONENTS.get(a?.componentType);
    requireValue(record(a) && format && width && integer(a.count, 1) && a.count <= 1000000
      && integer(a.bufferView) && a.bufferView < views.length && !a.sparse && !a.extensions,
    'ACCESSOR_PROFILE', 'Unsupported accessor shape');
    decodedComponents += a.count * width;
    requireValue(decodedComponents <= 8000000, 'DECODE_BUDGET', 'Declared logical accessor payload exceeds the bounded decode budget');
    const view = views[a.bufferView], itemBytes = format[1] * width, stride = view.byteStride ?? itemBytes;
    const relative = a.byteOffset ?? 0, offset = (view.byteOffset ?? 0) + relative;
    requireValue(integer(relative) && stride >= itemBytes && stride % format[1] === 0
      && relative % format[1] === 0 && offset % format[1] === 0
      && relative + (a.count - 1) * stride + itemBytes <= view.byteLength,
    'ACCESSOR_RANGE', 'Accessor exceeds view or violates component alignment');
    const values = [];
    for (let i = 0; i < a.count; i++) {
      const vector = [];
      for (let component = 0; component < width; component++) {
        const value = data[format[0]](offset + i * stride + component * format[1], true);
        requireValue(Number.isFinite(value), 'ATTRIBUTE_NONFINITE', 'Binary attribute contains NaN or Infinity');
        vector.push(value);
      }
      values.push(vector);
    }
    const result = { ...a, values };
    decoded.set(index, result);
    return result;
  }
  // Validate every declared payload, including unused attributes; rendering only
  // a well-formed primitive cannot hide malformed retained binary data.
  accessors.forEach((_, index) => accessor(index));
  const names = nodes.map(node => node?.name);
  requireValue(names.every(name => typeof name === 'string' && name.length > 0)
    && new Set(names).size === names.length, 'NODE_NAMES', 'Node names must be present and unique');
  const rootIndex = names.indexOf(contract.rootNode);
  requireValue(rootIndex >= 0 && gltf.scenes?.length === 1 && JSON.stringify(gltf.scenes[0]?.nodes) === JSON.stringify([rootIndex])
    && (gltf.scene ?? 0) === 0, 'EXACT_ROOT', 'The active scene must contain only its exact catalog root');
  const rootExtras = nodes[rootIndex].extras;
  requireValue(rootExtras?.source_asset_id === contract.sourceAssetId && rootExtras?.candidate_asset_id === contract.assetId
    && rootExtras?.candidate_revision === 'catalog-v1' && rootExtras?.lod === contract.level
    && rootExtras?.installed === false && rootExtras?.production_approved === false,
  'ROOT_IDENTITY', 'Root candidate identity/status does not match its manifest');
  const seen = new Set(), matrices = new Map(), anchors = [], sockets = [], groupTriangles = new Map();
  let triangles = 0, meshNodes = 0;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const vector = (value, count) => Array.isArray(value) && value.length === count && value.every(Number.isFinite);
  function visit(index, parent, ancestors) {
    requireValue(integer(index) && index < nodes.length && !seen.has(index), 'NODE_HIERARCHY', 'Invalid/cyclic/multiply-parented node');
    seen.add(index);
    const node = nodes[index];
    requireValue(node.skin === undefined && node.weights === undefined && node.camera === undefined && node.extensions === undefined,
      'NODE_PROFILE', 'Node deformation/extensions are unqualified');
    let local;
    if (node.matrix !== undefined) {
      requireValue(vector(node.matrix, 16) && !node.translation && !node.rotation && !node.scale, 'NODE_MATRIX', 'Matrix/TRS conflict');
      local = new Matrix4().fromArray(node.matrix);
      near([node.matrix[3], node.matrix[7], node.matrix[11], node.matrix[15]], [0, 0, 0, 1], 1e-7, 'Affine matrix');
      const translation = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      local.decompose(translation, rotation, scale);
      requireValue([...translation.toArray(), ...rotation.toArray(), ...scale.toArray()].every(Number.isFinite)
        && scale.toArray().every(value => Math.abs(value) > 1e-9), 'NODE_MATRIX', 'Noninvertible matrix');
      near(new Matrix4().compose(translation, rotation, scale).elements, local.elements, 1e-7, 'TRS-reconstructable matrix');
    } else {
      const position = node.translation ?? [0, 0, 0], rotation = node.rotation ?? [0, 0, 0, 1], scale = node.scale ?? [1, 1, 1];
      requireValue(vector(position, 3) && vector(rotation, 4) && vector(scale, 3)
        && scale.every(value => Math.abs(value) > 1e-9) && Math.abs(Math.hypot(...rotation) - 1) <= 1e-5,
      'NODE_TRS', 'Invalid finite invertible TRS');
      local = new Matrix4().compose(new Vector3().fromArray(position), new Quaternion().fromArray(rotation), new Vector3().fromArray(scale));
    }
    const world = parent.clone().multiply(local);
    requireValue(world.elements.every(Number.isFinite) && Math.abs(world.determinant()) > 1e-12, 'NODE_TRANSFORM', 'Invalid world transform');
    matrices.set(index, world);
    if (node.name.startsWith('Anchor_')) {
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      world.decompose(position, rotation, scale);
      anchors.push({ name: node.name, position: position.toArray(), rotation: rotation.toArray() });
    }
    if (node.name.startsWith('Socket_')) {
      requireValue(ancestors.at(-1) === contract.rootNode && node.mesh === undefined,
        'SOCKET_PARENT', 'A kit socket must be an empty direct child of its candidate root');
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      matrices.get(rootIndex).clone().invert().multiply(world).decompose(position, rotation, scale);
      sockets.push({ name: node.name, position: position.toArray(), rotation: rotation.toArray(), scale: scale.toArray() });
    }
    if (node.mesh !== undefined) {
      requireValue(integer(node.mesh) && node.mesh < meshes.length, 'MESH_REFERENCE', 'Missing mesh');
      meshNodes++;
      const mesh = meshes[node.mesh];
      requireValue(Array.isArray(mesh.primitives) && mesh.primitives.length > 0 && !mesh.weights, 'MESH_PROFILE', 'Invalid static mesh');
      for (const primitive of mesh.primitives) {
        requireValue(record(primitive.attributes) && (primitive.mode ?? 4) === 4 && !primitive.targets && !primitive.extensions,
          'PRIMITIVE_PROFILE', 'Only static triangle primitives are qualified');
        const positions = accessor(primitive.attributes.POSITION);
        requireValue(positions.type === 'VEC3' && positions.componentType === 5126 && !positions.normalized,
          'POSITION_PROFILE', 'Positions must be unnormalized FLOAT VEC3');
        for (const [semantic, reference] of Object.entries(primitive.attributes)) {
          const attribute = accessor(reference);
          requireValue(attribute.count === positions.count, 'ATTRIBUTE_COUNT', `Attribute count differs: ${semantic}`);
        }
        let indices;
        if (primitive.indices !== undefined) {
          const indexData = accessor(primitive.indices);
          requireValue(indexData.type === 'SCALAR' && [5121, 5123, 5125].includes(indexData.componentType)
            && !indexData.normalized, 'INDEX_PROFILE', 'Indices must be unsigned integer scalars');
          indices = indexData.values.map(([value]) => value);
        } else indices = positions.values.map((_, i) => i);
        requireValue(indices.length > 0 && indices.length % 3 === 0, 'TRIANGLE_LIST', 'Incomplete triangle list');
        requireValue(indices.every(value => value < positions.count), 'INDEX_BOUNDS', 'Index references a missing vertex');
        const count = indices.length / 3;
        triangles += count;
        for (const name of [...ancestors, node.name]) groupTriangles.set(name, (groupTriangles.get(name) ?? 0) + count);
        for (let i = 0; i < indices.length; i += 3) {
          const a = new Vector3().fromArray(positions.values[indices[i]]),
            b = new Vector3().fromArray(positions.values[indices[i + 1]]),
            c = new Vector3().fromArray(positions.values[indices[i + 2]]);
          requireValue(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24, 'DEGENERATE_TRIANGLE', 'Degenerate triangle payload');
        }
        const measuredMin = [Infinity, Infinity, Infinity], measuredMax = [-Infinity, -Infinity, -Infinity];
        for (const position of positions.values) {
          position.forEach((value, axis) => { measuredMin[axis] = Math.min(measuredMin[axis], value); measuredMax[axis] = Math.max(measuredMax[axis], value); });
          const point = new Vector3().fromArray(position).applyMatrix4(world).toArray();
          requireValue(point.every(Number.isFinite), 'POSITION_TRANSFORM', 'Transformed geometry must remain finite');
          point.forEach((value, axis) => { low[axis] = Math.min(low[axis], value); high[axis] = Math.max(high[axis], value); });
        }
        near(positions.min, measuredMin, 1e-5, 'POSITION minimum');
        near(positions.max, measuredMax, 1e-5, 'POSITION maximum');
        requireValue(integer(primitive.material) && primitive.material < (gltf.materials?.length ?? 0),
          'MATERIAL_REFERENCE', 'Every primitive needs a measured material');
      }
    }
    requireValue(Array.isArray(node.children ?? []), 'NODE_CHILDREN', 'Children must be an array');
    for (const child of node.children ?? []) visit(child, world, [...ancestors, node.name]);
  }
  visit(rootIndex, new Matrix4(), []);
  requireValue(seen.size === nodes.length && triangles > 0, 'UNREACHABLE_GEOMETRY', 'Foreign/unreachable nodes or missing geometry');
  requireValue(integer(contract.triangleBudget, 1) && triangles <= contract.triangleBudget, 'TRIANGLE_BUDGET', 'Measured triangle budget exceeded');
  for (const name of contract.requiredStructures ?? []) requireValue(names.includes(name) && (groupTriangles.get(name) ?? 0) > 0,
    'STRUCTURE_MISSING', `Required structure has no geometry: ${name}`);
  if (contract.requiredStructures?.includes('Colliders_Raycast')) requireValue(groupTriangles.get('Colliders_Raycast') < 256,
    'COLLIDER_BUDGET', 'Raycast collider must stay below256triangles');
  anchors.sort((a, b) => a.name.localeCompare(b.name));
  const expectedAnchors = [...contract.anchors ?? []].sort((a, b) => a.name.localeCompare(b.name));
  requireValue(JSON.stringify(anchors.map(a => a.name)) === JSON.stringify(expectedAnchors.map(a => a.name)),
    'ANCHOR_SET', 'Exact attachment-anchor set differs');
  anchors.forEach((anchor, i) => { near(anchor.position, expectedAnchors[i].position, 1e-5, anchor.name);
    if (expectedAnchors[i].rotation) {
      const expected = expectedAnchors[i].rotation;
      const dot = anchor.rotation.reduce((sum, v, j) => sum + v * expected[j], 0);
      requireValue(Math.abs(Math.abs(dot) - 1) <= 1e-5, 'ANCHOR_ROTATION', 'Anchor orientation changed');
    }
  });
  sockets.sort((a, b) => a.name.localeCompare(b.name));
  const expectedSockets = [...contract.sockets ?? []].sort((a, b) => a.name.localeCompare(b.name));
  requireValue(JSON.stringify(sockets.map(socket => socket.name)) === JSON.stringify(expectedSockets.map(socket => socket.name)),
    'SOCKET_SET', 'The exact authored kit socket set differs');
  sockets.forEach((socket, index) => {
    const expected = expectedSockets[index]; near(socket.position, expected.position, 1e-5, `${socket.name} position`);
    near(socket.scale, expected.scale, 1e-5, `${socket.name} scale`);
    requireValue(Array.isArray(expected.rotation) && expected.rotation.length === 4
      && expected.rotation.every(Number.isFinite) && Math.abs(Math.hypot(...expected.rotation) - 1) <= 1e-5,
    'SOCKET_CONTRACT', 'An expected socket rotation must be a unit quaternion');
    const dot = socket.rotation.reduce((sum, value, i) => sum + value * expected.rotation[i], 0);
    requireValue(Math.abs(Math.abs(dot) - 1) <= 1e-5, 'SOCKET_ROTATION', 'The authored kit socket orientation changed');
  });
  const materials = gltf.materials.map(material => {
    const pbr = material.pbrMetallicRoughness;
    requireValue(typeof material.name === 'string' && record(pbr) && vector(pbr.baseColorFactor, 4), 'MATERIAL_FACTOR', 'Explicit material factors required');
    // Missing image/texture arrays do not make dangling texture references safe.
    // Check the finite set of texture slots in this qualified material profile.
    const rejectTextureSlots = (owner, slots) => {
      for (const slot of slots) requireValue(!Object.hasOwn(owner, slot),
        'MATERIAL_TEXTURE_PROFILE', `${slot} is outside the material-factor profile`);
    };
    rejectTextureSlots(pbr, ['baseColorTexture', 'metallicRoughnessTexture']);
    rejectTextureSlots(material, ['normalTexture', 'occlusionTexture', 'emissiveTexture']);
    requireValue(material.extensions === undefined || record(material.extensions),
      'MATERIAL_FACTOR', 'Material extensions must be explicit objects');
    for (const [extension, factors] of Object.entries(material.extensions ?? {})) {
      requireValue(extensionAllowlist.has(extension), 'EXTENSION_UNSUPPORTED', `Unqualified material extension: ${extension}`);
      requireValue(record(factors), 'MATERIAL_FACTOR', 'Material extension factors must be explicit objects');
      if (extension === 'KHR_materials_specular') rejectTextureSlots(factors, ['specularTexture', 'specularColorTexture']);
    }
    for (const value of [...pbr.baseColorFactor, pbr.metallicFactor ?? 1, pbr.roughnessFactor ?? 1])
      requireValue(Number.isFinite(value) && value >= 0 && value <= 1, 'MATERIAL_RANGE', 'Material factor outside [0,1]');
    const emission = material.emissiveFactor ?? [0, 0, 0];
    requireValue(vector(emission, 3) && emission.every(value => value >= 0), 'EMISSION_RANGE', 'Invalid emission');
    if (/copper/i.test(material.name)) requireValue(emission.every(value => value === 0), 'COPPER_EMISSION', 'Copper must remain nonemissive');
    if (/green/i.test(material.name)) {
      const linear = value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      near(pbr.baseColorFactor.slice(0, 3), [76 / 255, 1, 169 / 255].map(linear), 1e-6, 'Canonical green');
    }
    return { name: material.name, baseColor: pbr.baseColorFactor, metallic: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1, emission };
  });
  return { bytes: bytes.length, sha256: sha256(bytes), triangles, meshNodes, bounds: { min: low, max: high },
    anchors, sockets, materials, nodes: nodes.length, colliderTriangles: groupTriangles.get('Colliders_Raycast') ?? 0,
    profile: 'static-embedded-material-factors', textureBytes: 0 };
}

function readCSV(text) {
  const lines = text.trimEnd().split(/\r?\n/), keys = lines.shift().split(',');
  requireValue(lines.length === 37 && lines.every(line => !line.includes('"') && line.split(',').length === keys.length),
    'SOURCE_CSV', 'Expected the exact simple37-row catalog CSV');
  return lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [keys[i], value])));
}
async function inventory(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    requireValue(!entry.isSymbolicLink(), 'SYMLINK_UNSUPPORTED', 'Symlink in candidate delivery');
    const name = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await inventory(path.join(directory, entry.name), name + '/'));
    else { requireValue(entry.isFile(), 'FILE_REQUIRED', 'Unsupported catalog entry'); result.push(name); }
  }
  return result.sort();
}

export async function checkCatalogAssets(packageRoot = PACKAGE, options = {}) {
  const directory = options.directory ? path.resolve(options.directory) : path.join(packageRoot, 'web/assets/catalog-v1');
  const catalog = JSON.parse((await safeRead(directory, 'catalog.json')).toString('utf8'));
  requireValue(catalog.format === 'spawn-production-catalog/v1' && catalog.revision === 'catalog-v1'
    && catalog.status === 'authored-candidate' && catalog.completeSourceCohort === true && catalog.sourceCount === 37
    && catalog.derivativeCount === 3 && catalog.units === 'metres', 'CATALOG_HEADER', 'Incomplete or unsupported catalog');
  requireValue(catalog.acceptance?.productionApproved === false && catalog.acceptance?.installed === false
    && catalog.materialPolicy?.canonicalGreen === '#4CFFA9' && catalog.materialPolicy?.copperEmissive === false
    && catalog.materialPolicy?.textureDelivery === 'material-factors-only' && catalog.materialPolicy?.ktx2Qualified === false,
  'ACCEPTANCE_BOUNDARY', 'A geometry candidate cannot assert production/installation/texture qualification');
  requireValue(catalog.toolchain?.blender === '4.3.2' && catalog.toolchain?.compression === 'none', 'TOOLCHAIN', 'Unreviewed exporter profile');
  const requiredPins = [CSV, DERIVATIVES, ...['common.py', 'families.py', 'kits.py', 'build_catalog.py'].map(name => 'authoring/catalog_work/' + name),
    'authoring/asset_work/fonts/DejaVuSansMono.ttf', 'authoring/asset_work/fonts/DejaVu-LICENSE.txt'].sort();
  requireValue(Array.isArray(catalog.sourcePins) && JSON.stringify(catalog.sourcePins.map(pin => pin.path).sort()) === JSON.stringify(requiredPins),
    'SOURCE_PIN_SET', 'Complete exact authoring input set is required');
  for (const pin of catalog.sourcePins) {
    const bytes = await safeRead(packageRoot, pin.path);
    requireValue(pin.bytes === bytes.length && pin.sha256 === sha256(bytes), 'SOURCE_DRIFT', `Authoring input drift: ${pin.path}`);
  }
  const socketContractBytes = await safeRead(packageRoot, KIT_SOCKETS);
  const socketContract = JSON.parse(socketContractBytes.toString('utf8'));
  requireValue(socketContract.format === 'spawn-observatory.kit-socket-contract/v1' && socketContract.revision === 'catalog-v1'
    && socketContract.authority?.productionApproved === false && socketContract.authority?.installed === false
    && socketContract.assets?.length === 11 && socketContract.assets.reduce((n, asset) => n + asset.sockets.length, 0) === 17,
  'SOCKET_CONTRACT', 'The separate11-kit/17-socket interface contract is required');
  requireValue(JSON.stringify(socketContract.sourcePins?.map(pin => pin.path).sort()) === JSON.stringify(['common.py', 'kits.py'].map(name => 'authoring/catalog_work/' + name)),
    'SOCKET_CONTRACT', 'Kit sockets require their exact authoring inputs');
  for (const pin of socketContract.sourcePins) {
    const bytes = await safeRead(packageRoot, pin.path);
    requireValue(bytes.length === pin.bytes && sha256(bytes) === pin.sha256, 'SOCKET_SOURCE_DRIFT', `Changed kit socket source: ${pin.path}`);
  }
  const socketMap = new Map(socketContract.assets.map(asset => [asset.sourceAssetId, asset]));
  requireValue(socketMap.size === 11, 'SOCKET_CONTRACT', 'Duplicate kit socket identities');
  for (const item of socketMap.values()) {
    requireValue(item.rootNode === `Root_${item.sourceAssetId}` && JSON.stringify(item.expectedLods) === '[0,1,2]',
      'SOCKET_CONTRACT', 'Kit socket identity/detail contract differs');
    for (const socket of item.sockets) {
      requireValue(socket.name.startsWith('Socket_'), 'SOCKET_CONTRACT', 'Kit socket namespace differs');
      const source = socket.sourcePositionBlender;
      requireValue(Array.isArray(source) && source.length === 3, 'SOCKET_CONTRACT', 'Source socket coordinates are required');
      near(socket.position, [source[0], source[2], -source[1]], 1e-9, 'Authored socket axis conversion');
    }
  }
  const specs = readCSV((await safeRead(packageRoot, CSV)).toString('utf8'));
  const sourceMap = new Map(specs.map(spec => [spec.asset_id, spec]));
  const derivatives = JSON.parse((await safeRead(packageRoot, DERIVATIVES)).toString('utf8'));
  requireValue(derivatives.format === 'spawn-catalog-derivatives/v1' && derivatives.derivatives?.length === 3,
    'DERIVATIVES_SOURCE', 'Three explicit derivative definitions are required');
  for (const derivative of derivatives.derivatives) {
    requireValue(sourceMap.has(derivative.derivedFrom) && !sourceMap.has(derivative.asset_id) && derivative.designReason,
      'DERIVATIVE_PARENT', 'Derivative identity/source parent must be explicit');
    specs.push({ ...sourceMap.get(derivative.derivedFrom), ...derivative });
  }
  const expectedIds = specs.map(spec => spec.asset_id).sort();
  requireValue([...socketMap.keys()].every(id => expectedIds.includes(id)), 'SOCKET_CONTRACT', 'Socket contract references an unknown asset');
  requireValue(Array.isArray(catalog.assets) && catalog.assets.length === 40
    && JSON.stringify(catalog.assets.map(asset => asset.sourceAssetId).sort()) === JSON.stringify(expectedIds),
  'ASSET_COHORT', 'The catalog must retain all37source and3explicit derivative identities');
  const files = new Set(['catalog.json']), results = [];
  for (const asset of catalog.assets) {
    const spec = specs.find(spec => spec.asset_id === asset.sourceAssetId);
    requireValue(asset.assetId === 'catalog-v1/' + spec.asset_id && asset.rootNode === 'Root_' + spec.asset_id
      && asset.category === spec.category && asset.tier === spec.tier && asset.district === spec.district
      && asset.sourceReference === spec.turnaround_status && asset.sourceFootprint === spec.footprint_m
      && asset.derivedFrom === spec.derivedFrom, 'SOURCE_JOIN', `Catalog source identity mismatch: ${spec.asset_id}`);
    requireValue(asset.acceptance?.productionApproved === false && asset.acceptance?.installed === false
      && ['pending-independent-visual-review', 'scoped-visual-review-complete'].includes(asset.acceptance?.status),
    'ASSET_ACCEPTANCE', 'Explicit candidate/installation boundaries required');
    const isRoom = ROOMS.has(spec.category);
    requireValue(JSON.stringify(asset.requiredStructures) === JSON.stringify(isRoom ? GROUPS : [])
      && Array.isArray(asset.anchors) && (!isRoom || JSON.stringify(asset.anchors.map(a => a.name).sort()) === JSON.stringify(ANCHORS)),
    'SEMANTIC_CONTRACT', 'Asset category cannot drop its structure/anchor contract');
    requireValue(Array.isArray(asset.lods) && JSON.stringify(asset.lods.map(lod => lod.level)) === '[0,1,2]', 'LOD_SET', 'All three ordered LODs are required');
    const levels = [];
    for (const lod of asset.lods) {
      requireValue(lod.path === `${spec.asset_id}/lod${lod.level}.glb` && lod.triangleBudget === Number(spec[`lod${lod.level}_tris_max`]),
        'LOD_SOURCE', 'LOD path/budget differs from its reviewed source');
      const bytes = await safeRead(directory, lod.path);
      requireValue(bytes.length === lod.bytes && sha256(bytes) === lod.sha256, 'DELIVERY_DIGEST', `Changed model bytes: ${lod.path}`);
      const metric = inspectCatalogGLB(bytes, { ...asset, ...lod, sockets: socketMap.get(asset.sourceAssetId)?.sockets ?? [] });
      requireValue(metric.triangles === lod.triangles && metric.meshNodes === lod.meshNodes, 'MEASURED_GEOMETRY', 'Manifest geometry counts differ from actual GLB');
      near(metric.bounds.min, lod.bounds?.min, 1e-5, 'Exported minimum');
      near(metric.bounds.max, lod.bounds?.max, 1e-5, 'Exported maximum');
      const limits = spec.footprint_m.endsWith('_max_h') ? [null, Number(spec.footprint_m.replace('_max_h', '')), null] : spec.footprint_m.split('x').map(Number);
      limits.forEach((limit, axis) => requireValue(limit === null || metric.bounds.max[axis] - metric.bounds.min[axis] <= limit + 0.015,
        'FOOTPRINT', `Actual exported geometry exceeds source footprint: ${lod.path}`));
      requireValue(metric.bounds.min[1] >= -0.015, 'BOTTOM_ORIGIN', 'Geometry extends below bottom origin');
      if (isRoom) {
        const room = validateRoomAsset(bytes, { rootNode: asset.rootNode, coordinateSpace: 'scene-world', tolerance: 1e-5,
          maxTriangles: lod.triangleBudget, anchors: asset.anchors.map(a => ({ name: a.name, expectedPosition: a.position })),
          requiredStructureNames: asset.requiredStructures });
        requireValue(room.ok, 'ROOM_CONTRACT', JSON.stringify(room.diagnostics));
      }
      files.add(lod.path);
      levels.push({ level: lod.level, triangles: metric.triangles, triangleBudget: lod.triangleBudget, bytes: bytes.length,
        meshNodes: metric.meshNodes, colliderTriangles: metric.colliderTriangles, sockets: metric.sockets });
    }
    requireValue(levels[1].triangles <= levels[0].triangles && levels[2].triangles <= levels[1].triangles,
      'LOD_REDUCTION', 'Lower-detail geometry may not increase triangle count');
    for (const proof of asset.proofs ?? []) {
      requireValue(['hero', 'front', 'back', 'right', 'top'].includes(proof.view)
        && proof.path === `${spec.asset_id}/proof-${proof.view}.png`, 'PROOF_PATH', 'Unexpected proof image identity');
      const image = await safeRead(directory, proof.path);
      requireValue(image.length === proof.bytes && sha256(image) === proof.sha256
        && image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        && image.readUInt32BE(16) === proof.width && image.readUInt32BE(20) === proof.height, 'PROOF_DIGEST', 'Changed/unqualified proof image');
      files.add(proof.path);
    }
    requireValue(new Set((asset.proofs ?? []).map(proof => proof.view)).size === (asset.proofs ?? []).length,
      'PROOF_DUPLICATE', 'A repeated capture cannot increase proof coverage');
    results.push({ sourceAssetId: asset.sourceAssetId, derivedFrom: asset.derivedFrom ?? null, lods: levels });
  }
  requireValue(JSON.stringify(await inventory(directory)) === JSON.stringify([...files].sort()), 'DELIVERY_INVENTORY', 'Missing or unregistered candidate files');
  return { format: 'spawn-catalog-assets-check/v1', status: 'PASS', sourceAssets: 37, derivedCandidates: 3,
    candidates: 40, lodFiles: 120, sourcePins: requiredPins.length, assets: results,
    socketDefinitions: 17, socketFramesAcrossLODs: results.flatMap(asset => asset.lods).reduce((n, lod) => n + lod.sockets.length, 0),
    socketContract: { path: KIT_SOCKETS, bytes: socketContractBytes.length, sha256: sha256(socketContractBytes) },
    bytes: results.flatMap(result => result.lods).reduce((sum, lod) => sum + lod.bytes, 0),
    scope: 'Actual static GLB container, hierarchy, binary attributes/indices, bounds, geometry budgets, sockets and material factors; no production, texture-codec, physical-device or live-world acceptance' };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    requireValue(args.length === 0 || (args.length === 2 && args[0] === '--directory'), 'USAGE', 'Use --directory <candidate directory> or no arguments');
    console.log(JSON.stringify(await checkCatalogAssets(PACKAGE, args.length ? { directory: args[1] } : {}), null, 2));
  } catch (error) { console.error(JSON.stringify({ status: 'FAIL', code: error.code ?? 'CATALOG_IO', error: error.message })); process.exitCode = 1; }
}
