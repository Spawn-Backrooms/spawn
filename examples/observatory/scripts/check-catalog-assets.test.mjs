import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectCatalogGLB } from './check-catalog-assets.mjs';

const contract = {
  assetId: 'catalog-v1/PORT_TEST', sourceAssetId: 'PORT_TEST', rootNode: 'Root_PORT_TEST',
  level: 0, triangleBudget: 100, requiredStructures: [], anchors: [],
};
function fixture(editJSON = () => {}, editBIN = () => {}) {
  const binary = Buffer.alloc(44);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, i) => binary.writeFloatLE(value, i * 4));
  [0, 1, 2].forEach((value, i) => binary.writeUInt16LE(value, 36 + i * 2));
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: contract.rootNode, mesh: 0, extras: { source_asset_id: 'PORT_TEST',
      candidate_asset_id: contract.assetId, candidate_revision: 'catalog-v1', lod: 0,
      installed: false, production_approved: false } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    buffers: [{ byteLength: 42 }],
    materials: [{ name: 'CATALOG_copper', pbrMetallicRoughness: { baseColorFactor: [0.3, 0.12, 0.04, 1],
      metallicFactor: 0.92, roughnessFactor: 0.3 } }],
  };
  editJSON(gltf); editBIN(binary);
  const serialized = Buffer.from(JSON.stringify(gltf)), jsonLength = Math.ceil(serialized.length / 4) * 4;
  const json = Buffer.alloc(jsonLength, 0x20); serialized.copy(json);
  const bytes = Buffer.alloc(12 + 8 + json.length + 8 + binary.length);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(json.length, 12); bytes.writeUInt32LE(0x4e4f534a, 16); json.copy(bytes, 20);
  bytes.writeUInt32LE(binary.length, 20 + json.length); bytes.writeUInt32LE(0x004e4942, 24 + json.length);
  binary.copy(bytes, 28 + json.length);
  return bytes;
}
function rejects(bytes, code, options = contract) {
  assert.throws(() => inspectCatalogGLB(bytes, options), error => error.code === code);
}

test('catalog inspection measures binary vertices through transforms and verifies exact attachment frames', () => {
  const bytes = fixture(gltf => {
    gltf.nodes[0].translation = [3, 2, 1]; gltf.nodes[0].children = [1];
    gltf.nodes.push({ name: 'Anchor_Mount', translation: [0.5, 1, 0] });
  });
  const result = inspectCatalogGLB(bytes, { ...contract,
    anchors: [{ name: 'Anchor_Mount', position: [3.5, 3, 1], rotation: [0, 0, 0, 1] }] });
  assert.equal(result.triangles, 1);
  assert.deepEqual(result.bounds, { min: [3, 2, 1], max: [4, 3, 1] });
  assert.equal(result.textureBytes, 0);
  rejects(bytes, 'METRIC_MISMATCH', { ...contract, anchors: [{ name: 'Anchor_Mount', position: [0.5, 1, 0] }] });
});

test('binary index values cannot reference vertices outside the retained position accessor', () => {
  rejects(fixture(() => {}, bin => bin.writeUInt16LE(3, 40)), 'INDEX_BOUNDS');
});

test('NaN binary positions fail even when JSON bounds and declared ranges look valid', () => {
  rejects(fixture(() => {}, bin => bin.writeFloatLE(NaN, 4)), 'ATTRIBUTE_NONFINITE');
});

test('forged position bounds cannot conceal the actual exported geometry', () => {
  rejects(fixture(gltf => { gltf.accessors[0].max = [0.25, 0.25, 0]; }), 'METRIC_MISMATCH');
});

test('degenerate retained triangle geometry is rejected', () => {
  rejects(fixture(() => {}, bin => bin.writeUInt16LE(0, 38)), 'DEGENERATE_TRIANGLE');
});

test('shared or cyclic hierarchy nodes cannot silently change geometry/port accounting', () => {
  rejects(fixture(gltf => { gltf.nodes[0].children = [1, 1]; gltf.nodes.push({ name: 'Repeated' }); }), 'NODE_HIERARCHY');
  rejects(fixture(gltf => { gltf.nodes[0].children = [0]; }), 'NODE_HIERARCHY');
});

test('source identities and candidate acceptance status are bound into the exported root', () => {
  rejects(fixture(gltf => { gltf.nodes[0].extras.source_asset_id = 'OTHER_ROOM'; }), 'ROOT_IDENTITY');
  rejects(fixture(gltf => { gltf.nodes[0].extras.installed = true; }), 'ROOT_IDENTITY');
});

test('foreign export roots cannot hide beside the selected architectural asset', () => {
  rejects(fixture(gltf => { gltf.nodes.push({ name: 'Foreign' }); gltf.scenes[0].nodes.push(1); }), 'EXACT_ROOT');
});

test('nonemissive copper and canonical green are checked from actual exported factors', () => {
  rejects(fixture(gltf => { gltf.materials[0].emissiveFactor = [0.1, 0, 0]; }), 'COPPER_EMISSION');
  rejects(fixture(gltf => { gltf.materials[0].name = 'CATALOG_green'; }), 'METRIC_MISMATCH');
});

test('textures and external buffers cannot masquerade as qualified material-factor delivery', () => {
  rejects(fixture(gltf => { gltf.images = [{ uri: 'missing.ktx2' }]; }), 'STATIC_PROFILE');
  rejects(fixture(gltf => { gltf.buffers[0].uri = 'external.bin'; }), 'EMBEDDED_BUFFER');
});

for (const slot of ['baseColorTexture', 'metallicRoughnessTexture', 'normalTexture', 'occlusionTexture', 'emissiveTexture']) {
  test(`dangling ${slot} cannot pass the material-factor profile without texture arrays`, () => {
    rejects(fixture(gltf => {
      const material = gltf.materials[0];
      const owner = ['baseColorTexture', 'metallicRoughnessTexture'].includes(slot)
        ? material.pbrMetallicRoughness : material;
      owner[slot] = { index: 0 };
    }), 'MATERIAL_TEXTURE_PROFILE');
  });
}

for (const slot of ['specularTexture', 'specularColorTexture']) {
  test(`allowed specular extension cannot introduce dangling ${slot}`, () => {
    rejects(fixture(gltf => {
      gltf.extensionsUsed = ['KHR_materials_specular'];
      gltf.materials[0].extensions = { KHR_materials_specular: { [slot]: { index: 0 } } };
    }), 'MATERIAL_TEXTURE_PROFILE');
  });
}

test('material extensions must use the qualified scalar-factor profile even when undeclared', () => {
  const scalarOnly = fixture(gltf => {
    gltf.extensionsUsed = ['KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_specular'];
    gltf.materials[0].extensions = {
      KHR_materials_emissive_strength: { emissiveStrength: 1 },
      KHR_materials_ior: { ior: 1.5 },
      KHR_materials_specular: { specularFactor: 0.5, specularColorFactor: [1, 1, 1] },
    };
  });
  assert.equal(inspectCatalogGLB(scalarOnly, contract).textureBytes, 0);
  rejects(fixture(gltf => {
    gltf.materials[0].extensions = { KHR_materials_transmission: { transmissionTexture: { index: 0 } } };
  }), 'EXTENSION_UNSUPPORTED');
});

test('singular and sheared local transforms do not pass a static glTF TRS profile', () => {
  rejects(fixture(gltf => { gltf.nodes[0].scale = [0, 1, 1]; }), 'NODE_TRS');
  rejects(fixture(gltf => { gltf.nodes[0].matrix = [1, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }), 'METRIC_MISMATCH');
});

test('a misleading complete header cannot cover extra/truncated GLB chunks', () => {
  const original = fixture();
  rejects(original.subarray(0, original.length - 4), 'GLB_HEADER');
  const extra = Buffer.concat([original, Buffer.alloc(4)]); extra.writeUInt32LE(extra.length, 8);
  rejects(extra, 'GLB_BIN');
});

test('kit sockets use explicit root-local frames independently of the root placement', () => {
  const bytes = fixture(gltf => {
    gltf.nodes[0].translation = [3, 2, 1]; gltf.nodes[0].children = [1];
    gltf.nodes.push({ name: 'Socket_Mount', translation: [0.2, 0.8, -0.4] });
  });
  const expected = { name: 'Socket_Mount', position: [0.2, 0.8, -0.4], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  const result = inspectCatalogGLB(bytes, { ...contract, sockets: [expected] });
  assert.equal(result.sockets.length, 1); assert.equal(result.anchors.length, 0);
  rejects(bytes, 'SOCKET_SET');
  rejects(bytes, 'METRIC_MISMATCH', { ...contract, sockets: [{ ...expected, position: [3.2, 2.8, 0.6] }] });
  rejects(bytes, 'SOCKET_ROTATION', { ...contract, sockets: [{ ...expected, rotation: [0, 1, 0, 0] }] });
  rejects(bytes, 'METRIC_MISMATCH', { ...contract, sockets: [{ ...expected, scale: [2, 1, 1] }] });
});

test('missing renamed and reparented kit sockets cannot satisfy the authored interface', () => {
  const expected = { name: 'Socket_Mount', position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  rejects(fixture(), 'SOCKET_SET', { ...contract, sockets: [expected] });
  rejects(fixture(gltf => { gltf.nodes[0].children = [1]; gltf.nodes.push({ name: 'Socket_Other' }); }), 'SOCKET_SET', { ...contract, sockets: [expected] });
  rejects(fixture(gltf => { gltf.nodes[0].children = [1]; gltf.nodes.push({ name: 'Intermediate', children: [2] }, { name: 'Socket_Mount' }); }), 'SOCKET_PARENT', { ...contract, sockets: [expected] });
});
