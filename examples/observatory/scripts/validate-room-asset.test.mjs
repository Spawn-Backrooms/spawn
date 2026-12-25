import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRoomAsset } from './validate-room-asset.mjs';

function chunk(type, bytes) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(bytes.length, 0);
  header.writeUInt32LE(type, 4);
  return Buffer.concat([header, bytes]);
}

function encode(document, binary = Buffer.alloc(0), extraChunks = [], jsonText) {
  const json = Buffer.from(jsonText ?? JSON.stringify(document));
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const chunks = [chunk(0x4e4f534a, padded)];
  if (binary.length) chunks.push(chunk(0x004e4942, Buffer.concat([binary, Buffer.alloc((4 - binary.length % 4) % 4)])));
  chunks.push(...extraChunks);
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(body.length + 12, 8);
  return Buffer.concat([header, body]);
}

function fixture(vertexCount = 3, mode = 4) {
  const binary = Buffer.alloc(vertexCount * 12);
  for (let i = 0; i < vertexCount; i++) {
    binary.writeFloatLE(i * 0.001, i * 12);
    binary.writeFloatLE(i % 2, i * 12 + 4);
  }
  return {
    binary,
    document: {
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
      nodes: [
        { name: 'Root_ROOM', children: [1, 2] },
        { name: 'Anchor_IN', translation: [1, 2, 3] },
        { name: 'Shell_Exterior', mesh: 0 },
      ],
      buffers: [{ byteLength: binary.length }],
      bufferViews: [{ buffer: 0, byteLength: binary.length }],
      accessors: [{ bufferView: 0, componentType: 5126, type: 'VEC3', count: vertexCount, min: [0, 0, 0], max: [(vertexCount - 1) * 0.001, 1, 0] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode }] }],
    },
    contract: {
      rootNode: 'Root_ROOM', coordinateSpace: 'root-local', tolerance: 0.01,
      maxTriangles: 1, anchors: [{ name: 'Anchor_IN', expectedPosition: [1, 2, 3] }],
      requiredStructureNames: ['Shell_Exterior'],
    },
  };
}

function result(f, contract = f.contract) {
  return validateRoomAsset(encode(f.document, f.binary), contract);
}

function pass(value) {
  assert.equal(value.ok, true, JSON.stringify(value.diagnostics));
  assert.deepEqual(value.diagnostics, []);
  return value;
}

function fail(value, code) {
  assert.equal(value.ok, false, `Unexpected success: ${JSON.stringify(value.metrics)}`);
  assert.ok(value.diagnostics.some(diagnostic => diagnostic.code === code), JSON.stringify(value.diagnostics));
}

test('valid geometry reports its bounded scope and accepts typed-array views without copying unrelated bytes', () => {
  const f = fixture();
  const glb = encode(f.document, f.binary);
  const withPrefix = Buffer.concat([Buffer.alloc(7), glb, Buffer.alloc(9)]);
  const checked = pass(validateRoomAsset(withPrefix.subarray(7, 7 + glb.length), f.contract));
  assert.equal(checked.metrics.triangles, 1);
  assert.equal(checked.metrics.meshInstances, 1);
  assert.equal(checked.metrics.anchors[0].drift, 0);
  assert.ok(checked.scope.excludes.includes('texture/codec payload qualification'));
  assert.ok(checked.scope.excludes.includes('production stage gates'));
});

test('scene-world composes rotated/scaled ancestors while root-local excludes the selected root placement', () => {
  const f = fixture();
  f.document.nodes[0].translation = [10, 0, 0];
  f.document.nodes[0].scale = [2, 2, 2];
  f.document.nodes.push({ name: 'WorldPlacement', children: [0], translation: [0, 20, 0], rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] });
  f.document.scenes[0].nodes = [3];
  pass(result(f));
  f.contract.coordinateSpace = 'scene-world';
  f.contract.anchors[0].expectedPosition = [-4, 32, 6];
  pass(result(f));
});

test('equivalent matrix-encoded socket coordinates pass', () => {
  const f = fixture();
  delete f.document.nodes[1].translation;
  f.document.nodes[1].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
  pass(result(f));
});

test('matrix-encoded rotation, nonuniform scale and reflection retain their socket coordinates', () => {
  const f = fixture();
  f.document.nodes[0].matrix = [0, -2, 0, 0, -3, 0, 0, 0, 0, 0, 4, 0, 10, 20, 30, 1];
  f.contract.coordinateSpace = 'scene-world';
  f.contract.anchors[0].expectedPosition = [4, 18, 42];
  pass(result(f));
});

test('regression: affine shear cannot pass raw-matrix sockets or hide behind a large translation', () => {
  const f = fixture();
  f.document.nodes[0].matrix = [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  f.contract.coordinateSpace = 'scene-world';
  f.contract.tolerance = 0.00001;
  f.contract.anchors[0].expectedPosition = [3, 2, 3];
  fail(result(f), 'MATRIX_NOT_TRS');
  f.document.nodes[0].matrix[12] = 1e15;
  f.contract.anchors[0].expectedPosition[0] = 1e15 + 3;
  fail(result(f), 'MATRIX_NOT_TRS');
});

test('regression: a singular explicit matrix cannot pass finite sockets before loader decomposition produces NaN', () => {
  const f = fixture();
  f.document.nodes[0].matrix = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  f.contract.coordinateSpace = 'scene-world';
  f.contract.anchors[0].expectedPosition = [0, 2, 3];
  fail(result(f), 'MATRIX_DECOMPOSITION_INVALID');
});

test('zero scale supplied directly as TRS remains valid', () => {
  const f = fixture();
  f.document.nodes[0].scale = [0, 1, 1];
  f.contract.coordinateSpace = 'scene-world';
  f.contract.anchors[0].expectedPosition = [0, 2, 3];
  pass(result(f));
});

test('regression: a 10 m parent offset cannot masquerade as correct local socket coordinates', () => {
  const f = fixture();
  f.document.nodes[0].children = [2, 3];
  f.document.nodes.push({ name: 'OffsetGroup', children: [1], translation: [10, 0, 0] });
  fail(result(f), 'ANCHOR_DRIFT');
});

test('identical anchor names in separate room roots are allowed; duplicates in selected root are rejected', () => {
  const f = fixture();
  f.document.nodes.push({ name: 'OtherRoom', children: [4] }, { name: 'Anchor_IN', translation: [99, 0, 0] });
  f.document.scenes[0].nodes.push(3);
  pass(result(f));
  f.document.scenes[0].nodes.pop();
  f.document.nodes[0].children.push(3);
  fail(result(f), 'NODE_NAME_DUPLICATE');
  f.contract.anchors[0] = { node: 1, expectedPosition: [1, 2, 3] };
  fail(result(f), 'NODE_NAME_DUPLICATE');
});

test('anchor bindings cannot resolve unreachable nodes or bind the same node twice', () => {
  const f = fixture();
  f.document.nodes.push({ name: 'DetachedAnchor', translation: [1, 2, 3] });
  f.contract.anchors[0] = { node: 3, expectedPosition: [1, 2, 3] };
  fail(result(f), 'NODE_UNREACHABLE');
  f.contract.anchors[0] = { name: 'DetachedAnchor', expectedPosition: [1, 2, 3] };
  fail(result(f), 'NODE_MISSING');
  f.contract.anchors = [{ node: 1, expectedPosition: [1, 2, 3] }, { name: 'Anchor_IN', expectedPosition: [1, 2, 3] }];
  fail(result(f), 'ANCHOR_BINDING_DUPLICATE');
});

test('root selection must be unique and active', () => {
  const f = fixture();
  f.document.nodes.push({ name: 'DetachedRoot' });
  f.contract.rootNode = 3;
  fail(result(f), 'NODE_UNREACHABLE');
  f.contract.rootNode = 'Root_ROOM';
  f.document.nodes[3].name = 'Root_ROOM';
  f.document.scenes[0].nodes.push(3);
  fail(result(f), 'NODE_NAME_DUPLICATE');
});

test('regression: required structural nodes and actual geometry cannot be replaced by sockets alone', () => {
  const f = fixture();
  f.document.nodes[2].name = 'MisnamedShell';
  fail(result(f), 'NODE_MISSING');
  f.document.nodes[2].name = 'Shell_Exterior';
  delete f.document.nodes[2].mesh;
  fail(result(f), 'GEOMETRY_EMPTY');
});

test('repeated mesh nodes count as repeated triangle instances within the selected subtree', () => {
  const f = fixture();
  f.document.nodes.push({ name: 'SecondInstance', mesh: 0 });
  f.document.nodes[0].children.push(3);
  fail(result(f), 'TRIANGLE_BUDGET_EXCEEDED');
  f.contract.maxTriangles = 2;
  const checked = pass(result(f));
  assert.equal(checked.metrics.triangles, 2);
  assert.equal(checked.metrics.meshInstances, 2);
});

test('regression: 80,001 strip triangles cannot be reported as zero', () => {
  const f = fixture(80003, 5);
  f.contract.maxTriangles = 80000;
  const checked = result(f);
  fail(checked, 'TRIANGLE_BUDGET_EXCEEDED');
  assert.equal(checked.metrics.triangles, 80001);
});

test('triangle fans and strips use count minus two; incomplete triangle lists fail', () => {
  for (const mode of [5, 6]) {
    const f = fixture(4, mode);
    f.contract.maxTriangles = 2;
    assert.equal(pass(result(f)).metrics.triangles, 2);
  }
  fail(result(fixture(4, 4)), 'PRIMITIVE_COUNT_INVALID');
});

test('unsupported primitive modes are rejected instead of silently skipped', () => {
  for (const mode of [0, 1, 2, 3, 7, '4']) fail(result(fixture(3, mode)), 'PRIMITIVE_MODE_UNSUPPORTED');
});

test('indexed triangle primitives count their index accessor, not the vertex accessor', () => {
  const f = fixture(4);
  const indices = Buffer.from([0, 1, 2, 0, 2, 3]);
  f.document.bufferViews.push({ buffer: 0, byteOffset: f.binary.length, byteLength: indices.length });
  f.document.accessors.push({ bufferView: 1, componentType: 5121, type: 'SCALAR', count: 6 });
  f.document.meshes[0].primitives[0].indices = 1;
  f.binary = Buffer.concat([f.binary, indices]);
  f.document.buffers[0].byteLength = f.binary.length;
  f.contract.maxTriangles = 2;
  assert.equal(pass(result(f)).metrics.triangles, 2);
});

test('cycles, shared children, duplicate children and nested scene roots fail explicitly', () => {
  let f = fixture();
  f.document.nodes[1].children = [0];
  fail(result(f), 'SCENE_CYCLE');
  f = fixture();
  f.document.nodes[2].children = [1];
  fail(result(f), 'SCENE_MULTIPLE_PARENTS');
  f = fixture();
  f.document.nodes[0].children.push(1);
  fail(result(f), 'SCENE_DUPLICATE_CHILD');
  f = fixture();
  f.document.scenes[0].nodes.push(1);
  fail(result(f), 'SCENE_MULTIPLE_PARENTS');
  f = fixture();
  f.document.scenes[0].nodes.push(0);
  fail(result(f), 'SCENE_ROOTS_INVALID');
});

test('node references outside the document fail rather than producing partial validation', () => {
  const f = fixture();
  f.document.nodes[0].children.push(99);
  fail(result(f), 'REFERENCE_INVALID');
});

test('invalid, ambiguous and nonaffine transforms fail', () => {
  let f = fixture();
  f.document.nodes[1].translation = [1, 2];
  fail(result(f), 'VECTOR_INVALID');
  f = fixture();
  f.document.nodes[1].rotation = [0, 0, 0, 0];
  fail(result(f), 'QUATERNION_INVALID');
  f = fixture();
  f.document.nodes[1].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
  fail(result(f), 'TRANSFORM_AMBIGUOUS');
  delete f.document.nodes[1].translation;
  f.document.nodes[1].matrix[3] = 1;
  fail(result(f), 'MATRIX_NONAFFINE');
});

test('regression: NaN JSON and overflowing JSON numbers cannot bypass a drift comparison', () => {
  const f = fixture();
  const text = JSON.stringify(f.document);
  for (const [number, code] of [['NaN', 'GLB_JSON_INVALID'], ['1e999', 'JSON_NUMBER_NONFINITE']]) {
    const changed = text.replace('"translation":[1,2,3]', `"translation":[${number},2,3]`);
    fail(validateRoomAsset(encode(f.document, f.binary, [], changed), f.contract), code);
  }
});

test('contract distances and budgets must be finite, positive and explicit', () => {
  for (const tolerance of [0, -1, NaN, Infinity, '0.01']) {
    const f = fixture();
    f.contract.tolerance = tolerance;
    fail(result(f), 'TOLERANCE_INVALID');
  }
  for (const maxTriangles of [0, -1, NaN, Infinity, 1.5]) {
    const f = fixture();
    f.contract.maxTriangles = maxTriangles;
    fail(result(f), 'INTEGER_INVALID');
  }
  const f = fixture();
  delete f.contract.coordinateSpace;
  fail(result(f), 'COORDINATE_SPACE_INVALID');
  f.contract.coordinateSpace = 'root-local';
  f.contract.anchors[0].expectedPosition[0] = NaN;
  fail(result(f), 'VECTOR_INVALID');
});

test('regression: JSON chunk length cannot extend beyond the file', () => {
  const f = fixture();
  const bytes = encode(f.document, f.binary);
  bytes.writeUInt32LE(bytes.length + 4096, 12);
  fail(validateRoomAsset(bytes, f.contract), 'GLB_CHUNK_INVALID');
});

test('regression: trailing partial chunk headers cannot be silently ignored', () => {
  const f = fixture();
  const bytes = Buffer.concat([encode(f.document, f.binary), Buffer.from('ABCD')]);
  bytes.writeUInt32LE(bytes.length, 8);
  fail(validateRoomAsset(bytes, f.contract), 'GLB_CHUNK_INVALID');
});

test('duplicate JSON/BIN chunks and declared-length mismatches fail; complete unknown chunks remain allowed', () => {
  const f = fixture();
  const json = chunk(0x4e4f534a, Buffer.from('{}  '));
  fail(validateRoomAsset(encode(f.document, f.binary, [json]), f.contract), 'GLB_JSON_ORDER');
  fail(validateRoomAsset(encode(f.document, f.binary, [chunk(0x004e4942, Buffer.alloc(4))]), f.contract), 'GLB_BIN_ORDER');
  const bytes = encode(f.document, f.binary);
  bytes.writeUInt32LE(bytes.length - 4, 8);
  fail(validateRoomAsset(bytes, f.contract), 'GLB_LENGTH_INVALID');
  pass(validateRoomAsset(encode(f.document, f.binary, [chunk(0x12345678, Buffer.alloc(4))]), f.contract));
});

test('unbounded buffer views, accessors and malformed references fail', () => {
  let f = fixture();
  f.document.bufferViews[0].byteLength++;
  fail(result(f), 'RANGE_INVALID');
  f = fixture();
  f.document.accessors[0].count++;
  fail(result(f), 'RANGE_INVALID');
  f = fixture();
  f.document.accessors[0].byteOffset = 1;
  fail(result(f), 'ACCESSOR_ALIGNMENT_INVALID');
  f = fixture();
  f.document.meshes[0].primitives[0].attributes.POSITION = 99;
  fail(result(f), 'REFERENCE_INVALID');
  f = fixture();
  f.document.buffers[0].uri = 'external.bin';
  fail(result(f), 'BUFFER_EXTERNAL_UNSUPPORTED');
});

function meshoptFixture() {
  const f = fixture();
  f.binary = Buffer.alloc(8); // Only metadata is qualified; decoder validity is explicitly outside this test.
  f.document.extensionsUsed = ['EXT_meshopt_compression'];
  f.document.extensionsRequired = ['EXT_meshopt_compression'];
  f.document.buffers = [{ byteLength: 8 }, { byteLength: 36, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  f.document.bufferViews = [{ buffer: 1, byteLength: 36, byteStride: 12, extensions: {
    EXT_meshopt_compression: { buffer: 0, byteLength: 8, byteStride: 12, count: 3, mode: 'ATTRIBUTES' },
  } }];
  return f;
}

test('Meshopt virtual fallback buffers are supported with bounded compressed and decoded metadata', () => {
  const f = meshoptFixture();
  assert.equal(pass(result(f)).metrics.meshoptBufferViews, 1);
  f.document.bufferViews[0].extensions.EXT_meshopt_compression.byteLength = 9;
  fail(result(f), 'RANGE_INVALID');
});

test('Meshopt decoded-size and fallback declarations cannot omit their source constraints', () => {
  let f = meshoptFixture();
  f.document.bufferViews[0].extensions.EXT_meshopt_compression.count = 4;
  fail(result(f), 'MESHOPT_SIZE_INVALID');
  f = meshoptFixture();
  delete f.document.bufferViews[0].extensions;
  fail(result(f), 'MESHOPT_FALLBACK_UNBOUND');
  f = meshoptFixture();
  f.document.extensionsRequired = [];
  fail(result(f), 'BUFFER_VIRTUAL_UNSUPPORTED');
});

test('sparse accessors, Draco and GPU instancing are explicitly unsupported, not counted as qualified geometry', () => {
  let f = fixture();
  f.document.accessors[0].sparse = {};
  fail(result(f), 'ACCESSOR_SPARSE_UNSUPPORTED');
  f = fixture();
  f.document.meshes[0].primitives[0].extensions = { KHR_draco_mesh_compression: {} };
  fail(result(f), 'DRACO_UNSUPPORTED');
  f = fixture();
  f.document.nodes[2].extensions = { EXT_mesh_gpu_instancing: {} };
  fail(result(f), 'GPU_INSTANCING_UNSUPPORTED');
});

test('regression: a BasisU extension tag cannot be requested or reported as texture qualification', () => {
  const f = fixture();
  f.document.extensionsUsed = ['KHR_texture_basisu'];
  f.document.images = [{ uri: 'still-a-png.png' }];
  const checked = pass(result(f));
  assert.ok(checked.scope.excludes.includes('texture/codec payload qualification'));
  f.contract.requireKtx2 = true;
  fail(result(f), 'CONTRACT_OPTION_UNSUPPORTED');
});
