/**
 * Bounded, static geometry checks for a declared room subtree in a glTF 2.0 GLB.
 *
 * validateRoomAsset(bytes, {
 *   rootNode: 'Root_ROOM',             // exact active-scene name, or node index
 *   coordinateSpace: 'root-local',     // or 'scene-world'; no animation applied
 *   tolerance: 0.01,                   // positive distance in glTF units
 *   maxTriangles: 80000,               // positive safe integer, per-node instances
 *   anchors: [{ name: 'Anchor_IN', expectedPosition: [-4, 2, 0] }],
 *   requiredStructureNames: ['Shell_Exterior'], // optional, scoped to this root
 *   sceneIndex: 0,                     // optional; otherwise glTF.scene, then 0
 * }) -> { ok, diagnostics, metrics, scope }
 *
 * An anchor may use `node` (exact name or index) instead of `name`. Matrix and
 * TRS transforms include every ancestor; root-local excludes the selected root's
 * own transform. Explicit local matrices must admit a finite TRS reconstruction;
 * anchor math uses that reconstruction to match the retained Three.js loader.
 * Repeated mesh nodes count separately. TRIANGLES, TRIANGLE_STRIP
 * and TRIANGLE_FAN are counted; other modes are explicitly rejected.
 *
 * EXT_meshopt_compression ranges/decoded sizes and its virtual fallback buffer
 * are checked, not decoded. Sparse accessors, external buffers, Draco primitives
 * and GPU-instancing nodes are unsupported. Texture/codec payloads, index values,
 * skin/morph/animation deformation, full glTF conformance, rendering, provenance
 * and live authority are not qualified. Existing preservation/decoder checks
 * remain necessary. Diagnostics fail fast and never assert a production gate.
 *
 * Format reference: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
 */
import { Matrix4, Quaternion, Vector3 } from '../web/vendor/three.module.js';

const PROFILE = 'observatory-room-geometry/v1';
// Permit export roundoff per component; a large translation must not hide shear
// in the linear basis. This is independent of the contract's anchor tolerance.
const MATRIX_RECONSTRUCTION_EPSILON = 1e-7;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const COMPONENT_BYTES = new Map([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
const COMPONENTS = new Map([['SCALAR', 1], ['VEC2', 2], ['VEC3', 3], ['VEC4', 4], ['MAT2', 4], ['MAT3', 9], ['MAT4', 16]]);
const own = (object, key) => Object.hasOwn(object, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

class InvalidAsset extends Error {
  constructor(code, message, path) {
    super(message);
    this.code = code;
    this.path = path;
  }
}

function requireValue(condition, code, message, path = '') {
  if (!condition) throw new InvalidAsset(code, message, path);
}

function integer(value, path, minimum = 0) {
  requireValue(Number.isSafeInteger(value) && value >= minimum, 'INTEGER_INVALID', `Expected a safe integer >= ${minimum}.`, path);
  return value;
}

function vector(value, length, path) {
  requireValue(Array.isArray(value) && value.length === length && value.every(Number.isFinite), 'VECTOR_INVALID', `Expected ${length} finite numbers.`, path);
  return value;
}

function array(value, path) {
  requireValue(Array.isArray(value), 'ARRAY_INVALID', 'Expected an array.', path);
  return value;
}

function entry(values, index, path) {
  integer(index, path);
  requireValue(index < values.length && record(values[index]), 'REFERENCE_INVALID', 'Index must reference an existing object.', path);
  return values[index];
}

function range(offset, length, total, path) {
  integer(offset, `${path}.byteOffset`);
  integer(length, `${path}.byteLength`, 1);
  requireValue(Number.isSafeInteger(offset + length) && offset + length <= total, 'RANGE_INVALID', 'Declared byte range exceeds its containing buffer.', path);
}

function validateContract(contract) {
  requireValue(record(contract), 'CONTRACT_INVALID', 'An explicit room-asset contract is required.', 'contract');
  const allowed = new Set(['rootNode', 'coordinateSpace', 'tolerance', 'maxTriangles', 'anchors', 'requiredStructureNames', 'sceneIndex']);
  for (const key of Object.keys(contract)) {
    requireValue(allowed.has(key), 'CONTRACT_OPTION_UNSUPPORTED', `Unsupported contract option: ${key}.`, `contract.${key}`);
  }
  const selector = (value, path) => requireValue(
    (typeof value === 'string' && value.length > 0) || (Number.isSafeInteger(value) && value >= 0),
    'NODE_SELECTOR_INVALID', 'Use an exact nonempty node name or nonnegative node index.', path,
  );
  selector(contract.rootNode, 'contract.rootNode');
  requireValue(['root-local', 'scene-world'].includes(contract.coordinateSpace), 'COORDINATE_SPACE_INVALID', 'Choose root-local or scene-world explicitly.', 'contract.coordinateSpace');
  requireValue(Number.isFinite(contract.tolerance) && contract.tolerance > 0, 'TOLERANCE_INVALID', 'Tolerance must be finite and positive.', 'contract.tolerance');
  integer(contract.maxTriangles, 'contract.maxTriangles', 1);
  if (own(contract, 'sceneIndex')) integer(contract.sceneIndex, 'contract.sceneIndex');
  array(contract.anchors, 'contract.anchors');
  requireValue(contract.anchors.length > 0, 'ANCHORS_EMPTY', 'At least one explicit anchor binding is required.', 'contract.anchors');
  contract.anchors.forEach((anchor, index) => {
    const path = `contract.anchors[${index}]`;
    requireValue(record(anchor) && own(anchor, 'name') !== own(anchor, 'node'), 'ANCHOR_BINDING_INVALID', 'An anchor requires exactly one name or node selector.', path);
    selector(own(anchor, 'name') ? anchor.name : anchor.node, `${path}.node`);
    vector(anchor.expectedPosition, 3, `${path}.expectedPosition`);
  });
  const structures = contract.requiredStructureNames ?? [];
  array(structures, 'contract.requiredStructureNames');
  requireValue(structures.every(name => typeof name === 'string' && name.length > 0) && new Set(structures).size === structures.length,
    'STRUCTURE_BINDINGS_INVALID', 'Required structure names must be nonempty and unique.', 'contract.requiredStructureNames');
}

function parseContainer(input, metrics) {
  let bytes;
  if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  requireValue(bytes && bytes.byteLength >= 20, 'GLB_HEADER_INVALID', 'A GLB requires a complete header and JSON chunk header.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireValue(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2, 'GLB_HEADER_INVALID', 'Expected glTF binary magic and version 2.');
  requireValue(view.getUint32(8, true) === bytes.length, 'GLB_LENGTH_INVALID', 'GLB header length must equal the supplied byte length.');
  let offset = 12;
  let jsonBytes;
  let binLength = 0;
  let hasBin = false;
  let chunks = 0;
  while (offset < bytes.length) {
    requireValue(offset % 4 === 0 && bytes.length - offset >= 8, 'GLB_CHUNK_INVALID', 'Incomplete or unaligned chunk header.', `byte:${offset}`);
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    requireValue(length % 4 === 0 && offset + 8 + length <= bytes.length, 'GLB_CHUNK_INVALID', 'Chunk length is unaligned or exceeds the GLB.', `byte:${offset}`);
    if (chunks === 0) requireValue(type === JSON_CHUNK, 'GLB_JSON_ORDER', 'The first chunk must be JSON.');
    if (type === JSON_CHUNK) {
      requireValue(chunks === 0 && jsonBytes === undefined && length > 0, 'GLB_JSON_ORDER', 'Exactly one nonempty first JSON chunk is supported.');
      jsonBytes = bytes.subarray(offset + 8, offset + 8 + length);
    } else if (type === BIN_CHUNK) {
      requireValue(chunks === 1 && !hasBin, 'GLB_BIN_ORDER', 'The optional BIN chunk must occur once, immediately after JSON.');
      hasBin = true;
      binLength = length;
    }
    // Unknown extension chunks are allowed, but their complete byte ranges are checked.
    chunks++;
    offset += 8 + length;
  }
  let gltf;
  try { gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes)); }
  catch { throw new InvalidAsset('GLB_JSON_INVALID', 'The JSON chunk must contain strict UTF-8 JSON.', 'JSON'); }
  requireValue(record(gltf) && record(gltf.asset) && gltf.asset.version === '2.0', 'GLTF_ASSET_INVALID', 'Expected a glTF 2.0 asset object.', 'asset');
  const pending = [gltf];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'number') requireValue(Number.isFinite(value), 'JSON_NUMBER_NONFINITE', 'All JSON numbers must be finite.', 'JSON');
    else if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push(child);
    }
  }
  metrics.bytes = bytes.length;
  metrics.chunks = chunks;
  return { gltf, binLength, hasBin };
}

function validateStorage(gltf, binLength, hasBin, metrics) {
  const buffers = array(gltf.buffers ?? [], 'buffers');
  const views = array(gltf.bufferViews ?? [], 'bufferViews');
  const accessors = array(gltf.accessors ?? [], 'accessors');
  const required = array(gltf.extensionsRequired ?? [], 'extensionsRequired');
  const used = array(gltf.extensionsUsed ?? [], 'extensionsUsed');
  const virtual = new Set();
  buffers.forEach((buffer, index) => {
    requireValue(record(buffer), 'BUFFER_INVALID', 'Buffer must be an object.', `buffers[${index}]`);
    integer(buffer.byteLength, `buffers[${index}].byteLength`, 1);
    requireValue(!own(buffer, 'uri'), 'BUFFER_EXTERNAL_UNSUPPORTED', 'This profile accepts embedded buffers and explicit Meshopt fallback buffers only.', `buffers[${index}].uri`);
    if (index === 0) {
      requireValue(hasBin && buffer.byteLength <= binLength && binLength - buffer.byteLength <= 3, 'BUFFER_BIN_INVALID', 'Embedded buffer size must fit BIN with at most three padding bytes.', 'buffers[0]');
    } else {
      requireValue(buffer.extensions?.EXT_meshopt_compression?.fallback === true && required.includes('EXT_meshopt_compression'),
        'BUFFER_VIRTUAL_UNSUPPORTED', 'Nonembedded buffers require the explicit required-Meshopt fallback convention.', `buffers[${index}]`);
      virtual.add(index);
    }
  });
  requireValue(!hasBin || buffers.length > 0, 'BUFFER_BIN_INVALID', 'A BIN chunk requires an embedded buffer definition.');
  let meshoptViews = 0;
  views.forEach((bufferView, index) => {
    const path = `bufferViews[${index}]`;
    requireValue(record(bufferView), 'BUFFER_VIEW_INVALID', 'Buffer view must be an object.', path);
    const buffer = entry(buffers, bufferView.buffer, `${path}.buffer`);
    range(bufferView.byteOffset ?? 0, bufferView.byteLength, buffer.byteLength, path);
    if (own(bufferView, 'byteStride')) {
      integer(bufferView.byteStride, `${path}.byteStride`, 4);
      requireValue(bufferView.byteStride <= 252 && bufferView.byteStride % 4 === 0, 'STRIDE_INVALID', 'Core buffer-view stride must be a multiple of four in [4,252].', path);
    }
    const compressed = bufferView.extensions?.EXT_meshopt_compression;
    requireValue(!virtual.has(bufferView.buffer) || record(compressed), 'MESHOPT_FALLBACK_UNBOUND', 'A virtual fallback view must declare its compressed source.', path);
    if (compressed !== undefined) {
      requireValue(record(compressed) && used.includes('EXT_meshopt_compression'), 'MESHOPT_INVALID', 'Meshopt descriptor and extensionsUsed declaration are required.', path);
      requireValue(compressed.buffer === 0 && !virtual.has(compressed.buffer), 'MESHOPT_SOURCE_INVALID', 'Meshopt bytes must use the embedded buffer.', path);
      range(compressed.byteOffset ?? 0, compressed.byteLength, buffers[0].byteLength, `${path}.extensions.EXT_meshopt_compression`);
      integer(compressed.count, `${path}.meshopt.count`, 1);
      integer(compressed.byteStride, `${path}.meshopt.byteStride`, 1);
      requireValue(Number.isSafeInteger(compressed.count * compressed.byteStride) && compressed.count * compressed.byteStride === bufferView.byteLength,
        'MESHOPT_SIZE_INVALID', 'Meshopt decoded count × stride must equal the buffer-view byte length.', path);
      requireValue(['ATTRIBUTES', 'TRIANGLES', 'INDICES'].includes(compressed.mode), 'MESHOPT_MODE_INVALID', 'Unknown Meshopt mode.', path);
      requireValue(['NONE', 'OCTAHEDRAL', 'QUATERNION', 'EXPONENTIAL'].includes(compressed.filter ?? 'NONE'), 'MESHOPT_FILTER_INVALID', 'Unknown Meshopt filter.', path);
      if (compressed.mode === 'ATTRIBUTES') {
        requireValue(compressed.byteStride <= 256 && compressed.byteStride % 4 === 0, 'MESHOPT_STRIDE_INVALID', 'Meshopt attribute stride must be a multiple of four up to 256.', path);
        if (own(bufferView, 'byteStride')) requireValue(bufferView.byteStride === compressed.byteStride, 'MESHOPT_STRIDE_INVALID', 'Declared and compressed attribute strides differ.', path);
      } else {
        requireValue([2, 4].includes(compressed.byteStride) && (compressed.filter ?? 'NONE') === 'NONE', 'MESHOPT_STRIDE_INVALID', 'Meshopt index data requires stride 2/4 and no filter.', path);
        if (compressed.mode === 'TRIANGLES') requireValue(compressed.count % 3 === 0, 'MESHOPT_COUNT_INVALID', 'Meshopt triangle indices must be complete triplets.', path);
      }
      meshoptViews++;
    }
  });
  accessors.forEach((accessor, index) => {
    const path = `accessors[${index}]`;
    requireValue(record(accessor), 'ACCESSOR_INVALID', 'Accessor must be an object.', path);
    integer(accessor.count, `${path}.count`, 1);
    const componentBytes = COMPONENT_BYTES.get(accessor.componentType);
    const components = COMPONENTS.get(accessor.type);
    requireValue(componentBytes && components, 'ACCESSOR_TYPE_INVALID', 'Unsupported accessor type or component type.', path);
    requireValue(!own(accessor, 'sparse'), 'ACCESSOR_SPARSE_UNSUPPORTED', 'Sparse accessor payload qualification is outside this profile.', path);
    if (own(accessor, 'normalized')) requireValue(typeof accessor.normalized === 'boolean' && !(accessor.normalized && [5125, 5126].includes(accessor.componentType)),
      'ACCESSOR_NORMALIZED_INVALID', 'Invalid normalized accessor flag.', path);
    const offset = accessor.byteOffset ?? 0;
    integer(offset, `${path}.byteOffset`);
    requireValue(offset % componentBytes === 0, 'ACCESSOR_ALIGNMENT_INVALID', 'Accessor offset is not component-aligned.', path);
    if (own(accessor, 'bufferView')) {
      const bufferView = entry(views, accessor.bufferView, `${path}.bufferView`);
      requireValue(((bufferView.byteOffset ?? 0) + offset) % componentBytes === 0, 'ACCESSOR_ALIGNMENT_INVALID', 'Combined accessor/view offset is not component-aligned.', path);
      const side = accessor.type.startsWith('MAT') ? Number(accessor.type.slice(3)) : 0;
      const elementBytes = side ? Math.ceil(side * componentBytes / 4) * 4 * side : components * componentBytes;
      const stride = bufferView.byteStride ?? elementBytes;
      requireValue(stride >= elementBytes && stride % componentBytes === 0, 'ACCESSOR_STRIDE_INVALID', 'Accessor elements do not fit the declared stride.', path);
      range(offset, (accessor.count - 1) * stride + elementBytes, bufferView.byteLength, path);
    } else requireValue(offset === 0, 'ACCESSOR_OFFSET_INVALID', 'An accessor without a buffer view cannot have a byte offset.', path);
  });
  metrics.meshoptBufferViews = meshoptViews;
  return { accessors, used };
}

function localMatrix(node, path) {
  const hasMatrix = own(node, 'matrix');
  requireValue(!hasMatrix || !['translation', 'rotation', 'scale'].some(key => own(node, key)), 'TRANSFORM_AMBIGUOUS', 'A node cannot combine matrix and TRS properties.', path);
  if (hasMatrix) {
    const values = vector(node.matrix, 16, `${path}.matrix`);
    requireValue(values[3] === 0 && values[7] === 0 && values[11] === 0 && values[15] === 1, 'MATRIX_NONAFFINE', 'Node matrix must be affine.', path);
    const supplied = new Matrix4().fromArray(values);
    const translation = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    supplied.decompose(translation, rotation, scale);
    requireValue([...translation.toArray(), ...rotation.toArray(), ...scale.toArray()].every(Number.isFinite),
      'MATRIX_DECOMPOSITION_INVALID', 'Explicit matrix must decompose to finite local TRS values.', `${path}.matrix`);
    const reconstructed = new Matrix4().compose(translation, rotation, scale);
    requireValue(reconstructed.elements.every(Number.isFinite), 'MATRIX_DECOMPOSITION_INVALID',
      'Explicit matrix TRS reconstruction must remain finite.', `${path}.matrix`);
    values.forEach((value, index) => {
      const rebuilt = reconstructed.elements[index];
      const componentScale = Math.max(1, Math.abs(value), Math.abs(rebuilt));
      requireValue(Math.abs(value - rebuilt) <= MATRIX_RECONSTRUCTION_EPSILON * componentScale,
        'MATRIX_NOT_TRS', 'Explicit matrix contains shear or cannot be reconstructed as local TRS.', `${path}.matrix[${index}]`);
    });
    // GLTFLoader applies explicit node matrices through Object3D.applyMatrix4,
    // then recomposes its decomposed TRS. Use the same local transform here;
    // composed world matrices may legitimately contain shear from TRS ancestors.
    return reconstructed;
  }
  const translation = vector(node.translation ?? [0, 0, 0], 3, `${path}.translation`);
  const rotation = vector(node.rotation ?? [0, 0, 0, 1], 4, `${path}.rotation`);
  const scale = vector(node.scale ?? [1, 1, 1], 3, `${path}.scale`);
  requireValue(Math.abs(Math.hypot(...rotation) - 1) <= 0.00001, 'QUATERNION_INVALID', 'Node rotation must be a normalized quaternion.', path);
  return new Matrix4().compose(new Vector3().fromArray(translation), new Quaternion().fromArray(rotation), new Vector3().fromArray(scale));
}

function activeGraph(gltf, contract, metrics) {
  const nodes = array(gltf.nodes, 'nodes');
  const scenes = array(gltf.scenes, 'scenes');
  const sceneIndex = contract.sceneIndex ?? gltf.scene ?? 0;
  const scene = entry(scenes, sceneIndex, 'scene');
  const sceneRoots = array(scene.nodes, `scenes[${sceneIndex}].nodes`);
  requireValue(sceneRoots.length > 0 && new Set(sceneRoots).size === sceneRoots.length, 'SCENE_ROOTS_INVALID', 'Scene roots must be nonempty and unique.', 'scene.nodes');
  const parents = new Map();
  sceneRoots.forEach(index => { entry(nodes, index, 'scene.nodes'); parents.set(index, null); });
  const colors = new Map();
  const order = [];
  const worldMatrices = new Map();
  const localMatrices = new Map();
  const stack = sceneRoots.slice().reverse().map(index => ({ index, exit: false }));
  while (stack.length) {
    const { index, exit } = stack.pop();
    if (exit) { colors.set(index, 2); continue; }
    requireValue(colors.get(index) !== 1, 'SCENE_CYCLE', 'Active scene contains a cycle.', `nodes[${index}]`);
    requireValue(!colors.has(index), 'SCENE_MULTIPLE_PARENTS', 'An active node was reached more than once.', `nodes[${index}]`);
    const node = entry(nodes, index, `nodes[${index}]`);
    const children = array(node.children ?? [], `nodes[${index}].children`);
    requireValue(new Set(children).size === children.length, 'SCENE_DUPLICATE_CHILD', 'A node lists a child more than once.', `nodes[${index}].children`);
    colors.set(index, 1);
    const local = localMatrix(node, `nodes[${index}]`);
    const parent = parents.get(index);
    const world = parent === null ? local.clone() : worldMatrices.get(parent).clone().multiply(local);
    requireValue(world.elements.every(Number.isFinite), 'TRANSFORM_OVERFLOW', 'Composed transform must remain finite.', `nodes[${index}]`);
    localMatrices.set(index, local);
    worldMatrices.set(index, world);
    order.push(index);
    stack.push({ index, exit: true });
    for (const child of children.slice().reverse()) {
      entry(nodes, child, `nodes[${index}].children`);
      requireValue(colors.get(child) !== 1, 'SCENE_CYCLE', 'Active scene contains a cycle.', `nodes[${child}]`);
      requireValue(!parents.has(child), 'SCENE_MULTIPLE_PARENTS', 'Active scene nodes must have one parent and roots cannot also be children.', `nodes[${child}]`);
      parents.set(child, index);
      stack.push({ index: child, exit: false });
    }
  }
  metrics.sceneIndex = sceneIndex;
  metrics.activeNodes = order.length;
  return { nodes, parents, order, worldMatrices, localMatrices };
}

function resolveNode(selector, indices, nodes, role) {
  if (Number.isSafeInteger(selector)) {
    entry(nodes, selector, `${role}.node`);
    requireValue(indices.has(selector), 'NODE_UNREACHABLE', `${role} is outside the selected active scope.`, `${role}.node`);
    return selector;
  }
  const matches = [...indices].filter(index => nodes[index].name === selector);
  requireValue(matches.length > 0, 'NODE_MISSING', `${role} name is missing from the selected active scope: ${selector}.`, `${role}.name`);
  requireValue(matches.length === 1, 'NODE_NAME_DUPLICATE', `${role} name is ambiguous in the selected scope: ${selector}.`, `${role}.name`);
  return matches[0];
}

function countGeometry(gltf, indices, storage, metrics) {
  const meshes = array(gltf.meshes ?? [], 'meshes');
  let triangles = 0;
  let meshInstances = 0;
  for (const index of indices) {
    const node = gltf.nodes[index];
    requireValue(!own(node.extensions ?? {}, 'EXT_mesh_gpu_instancing'), 'GPU_INSTANCING_UNSUPPORTED', 'GPU-instancing multiplicity is outside this profile.', `nodes[${index}]`);
    if (!own(node, 'mesh')) continue;
    const mesh = entry(meshes, node.mesh, `nodes[${index}].mesh`);
    const primitives = array(mesh.primitives, `meshes[${node.mesh}].primitives`);
    requireValue(primitives.length > 0, 'MESH_EMPTY', 'A mesh must contain primitives.', `meshes[${node.mesh}]`);
    meshInstances++;
    primitives.forEach((primitive, primitiveIndex) => {
      const path = `meshes[${node.mesh}].primitives[${primitiveIndex}]`;
      requireValue(record(primitive) && record(primitive.attributes), 'PRIMITIVE_INVALID', 'Primitive must declare vertex attributes.', path);
      requireValue(!own(primitive.extensions ?? {}, 'KHR_draco_mesh_compression'), 'DRACO_UNSUPPORTED', 'Draco payload qualification is outside this profile.', path);
      const position = entry(storage.accessors, primitive.attributes.POSITION, `${path}.attributes.POSITION`);
      requireValue(position.type === 'VEC3' && (position.componentType === 5126 || (storage.used.includes('KHR_mesh_quantization') && [5120, 5121, 5122, 5123].includes(position.componentType))),
        'POSITION_TYPE_INVALID', 'POSITION must be VEC3 float or explicitly declared quantized data.', path);
      for (const [attribute, accessorIndex] of Object.entries(primitive.attributes)) {
        const accessor = entry(storage.accessors, accessorIndex, `${path}.attributes.${attribute}`);
        requireValue(accessor.count === position.count, 'ATTRIBUTE_COUNT_INVALID', 'Vertex attributes must have matching counts.', path);
      }
      let count = position.count;
      if (own(primitive, 'indices')) {
        const accessor = entry(storage.accessors, primitive.indices, `${path}.indices`);
        requireValue(accessor.type === 'SCALAR' && [5121, 5123, 5125].includes(accessor.componentType) && !accessor.normalized,
          'INDEX_TYPE_INVALID', 'Indices must be unsigned nonnormalized scalar data.', path);
        count = accessor.count;
      }
      const mode = primitive.mode ?? 4;
      requireValue([4, 5, 6].includes(mode), 'PRIMITIVE_MODE_UNSUPPORTED', `Primitive mode ${mode} is not a supported triangle mode.`, path);
      requireValue(count >= 3 && (mode !== 4 || count % 3 === 0), 'PRIMITIVE_COUNT_INVALID', 'Triangle primitive count is incomplete.', path);
      triangles += mode === 4 ? count / 3 : count - 2;
      requireValue(Number.isSafeInteger(triangles), 'TRIANGLE_COUNT_OVERFLOW', 'Triangle count exceeds safe integer range.', path);
    });
  }
  requireValue(triangles > 0, 'GEOMETRY_EMPTY', 'The selected room subtree has no triangle geometry.');
  metrics.meshInstances = meshInstances;
  metrics.triangles = triangles;
}

/** Return fail-fast diagnostics; no file writes, network calls or decoder loading. */
export function validateRoomAsset(bytes, contract) {
  const result = {
    ok: false,
    diagnostics: [],
    metrics: {},
    scope: {
      profile: PROFILE,
      checks: ['GLB container and metadata ranges', 'active scene tree', 'static anchor transforms', 'selected-root triangle instances'],
      excludes: ['texture/codec payload qualification', 'decoded vertex/index values', 'skin/morph/animation deformation', 'full glTF conformance', 'GPU/rendering', 'provenance', 'live authority', 'production stage gates'],
    },
  };
  try {
    validateContract(contract);
    const { gltf, binLength, hasBin } = parseContainer(bytes, result.metrics);
    const storage = validateStorage(gltf, binLength, hasBin, result.metrics);
    const graph = activeGraph(gltf, contract, result.metrics);
    const root = resolveNode(contract.rootNode, new Set(graph.order), graph.nodes, 'root');
    const indices = new Set();
    const relativeMatrices = new Map([[root, new Matrix4()]]);
    for (const index of graph.order) {
      const parent = graph.parents.get(index);
      if (index !== root && !indices.has(parent)) continue;
      indices.add(index);
      if (index !== root) relativeMatrices.set(index, relativeMatrices.get(parent).clone().multiply(graph.localMatrices.get(index)));
      requireValue(relativeMatrices.get(index).elements.every(Number.isFinite), 'TRANSFORM_OVERFLOW', 'Root-relative transform must remain finite.', `nodes[${index}]`);
    }
    result.metrics.rootNode = root;
    result.metrics.rootName = graph.nodes[root].name ?? null;
    result.metrics.scopedNodes = indices.size;
    result.metrics.coordinateSpace = contract.coordinateSpace;
    for (const name of contract.requiredStructureNames ?? []) resolveNode(name, indices, graph.nodes, 'required structure');
    const checkedAnchors = new Set();
    result.metrics.anchors = [];
    for (const binding of contract.anchors) {
      const selector = own(binding, 'name') ? binding.name : binding.node;
      const index = resolveNode(selector, indices, graph.nodes, 'anchor');
      const nodeName = graph.nodes[index].name;
      // An index must not circumvent an ambiguous authored anchor name.
      if (typeof nodeName === 'string' && nodeName.length) resolveNode(nodeName, indices, graph.nodes, 'anchor');
      requireValue(!checkedAnchors.has(index), 'ANCHOR_BINDING_DUPLICATE', 'An anchor node is bound more than once.', 'contract.anchors');
      checkedAnchors.add(index);
      const matrix = (contract.coordinateSpace === 'root-local' ? relativeMatrices : graph.worldMatrices).get(index);
      const position = new Vector3().setFromMatrixPosition(matrix).toArray();
      const drift = Math.hypot(...position.map((value, axis) => value - binding.expectedPosition[axis]));
      requireValue(Number.isFinite(drift) && drift <= contract.tolerance, 'ANCHOR_DRIFT', `Anchor ${nodeName ?? index} drift ${drift} exceeds tolerance ${contract.tolerance}.`, `nodes[${index}]`);
      result.metrics.anchors.push({ node: index, name: nodeName ?? null, position, drift });
    }
    countGeometry(gltf, indices, storage, result.metrics);
    requireValue(result.metrics.triangles <= contract.maxTriangles, 'TRIANGLE_BUDGET_EXCEEDED', `Selected subtree has ${result.metrics.triangles} triangles; maximum is ${contract.maxTriangles}.`, 'contract.maxTriangles');
    result.ok = true;
  } catch (error) {
    result.diagnostics.push({ severity: 'error', code: error instanceof InvalidAsset ? error.code : 'VALIDATION_ERROR', message: error.message, path: error.path ?? '' });
  }
  return result;
}
