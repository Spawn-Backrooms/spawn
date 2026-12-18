'use strict';

// node verify_source_uv.cjs ORIGINAL_DELIVERY WORLD_ASSETS REPORT.json [room ...]
// Dependencies: @gltf-transform/core, functions, extensions, and meshoptimizer.
// Decode both independent glTF files, inspect actual world bounds, and search
// the original mesh for the close LOD's point and UV pairs at sampled vertices.
const fs = require('node:fs');
const path = require('node:path');
const {NodeIO} = require('@gltf-transform/core');
const {dequantize, getBounds} = require('@gltf-transform/functions');
const {ALL_EXTENSIONS} = require('@gltf-transform/extensions');
const {MeshoptDecoder} = require('meshoptimizer');

const SAMPLE_COUNT = 128;
const POSITION_TOLERANCE = 2e-6;
const UV_TOLERANCE = 3e-5;

function positionKey(x, y, z) {
  const bucket = value => Math.round(value * 4096) + 4096;
  return (bucket(x) * 8192 + bucket(y)) * 8192 + bucket(z);
}

function selectSamples(primitive) {
  const positions = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const count = positions.length / 3;
  const buckets = new Map();
  for (let sample = 0; sample < SAMPLE_COUNT; sample++) {
    const vertex = Math.floor((sample + 0.37) * count / SAMPLE_COUNT);
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    const key = positionKey(x, y, z);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({x, y, z, u: uv[vertex * 2], v: uv[vertex * 2 + 1], positionMatched: false, uvMatched: false});
  }
  return buckets;
}

function matchOriginal(primitive, buckets) {
  const positions = primitive.getAttribute('POSITION').getArray();
  const originalUv = primitive.getAttribute('TEXCOORD_0');
  const uv = [];
  for (let vertex = 0; vertex < positions.length / 3; vertex++) {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    const candidates = buckets.get(positionKey(x, y, z));
    if (!candidates) continue;
    originalUv.getElement(vertex, uv);
    for (const sample of candidates) {
      const delta = Math.max(Math.abs(x - sample.x), Math.abs(y - sample.y), Math.abs(z - sample.z));
      if (delta > POSITION_TOLERANCE) continue;
      sample.positionMatched = true;
      if (Math.max(Math.abs(uv[0] - sample.u), Math.abs(uv[1] - sample.v)) < UV_TOLERANCE) sample.uvMatched = true;
    }
  }
  return [...buckets.values()].flat();
}

async function compare(io, originals, assets, id) {
  const original = await io.read(path.join(originals, id, 'Tripo-model', id + '.glb'));
  const detail = await io.read(path.join(assets, 'rooms', id + '.glb'));
  await original.transform(dequantize());
  const primitive = doc => doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const samples = matchOriginal(primitive(original), selectSamples(primitive(detail)));
  return {
    id,
    samples: samples.length,
    source_vertex_match: samples.filter(sample => sample.positionMatched).length,
    source_uv_match: samples.filter(sample => sample.uvMatched).length,
    source_bounds: getBounds(original.getRoot().listScenes()[0]),
    detail_bounds: getBounds(detail.getRoot().listScenes()[0]),
  };
}

async function main() {
  const [originals, assets, report, ...selected] = process.argv.slice(2);
  if (!originals || !assets || !report) throw Error('Expected original delivery, world assets, and report path.');
  const catalog = JSON.parse(fs.readFileSync(path.join(assets, 'rooms.json'), 'utf8'));
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
  const result = [];
  for (const id of selected.length ? selected : Object.keys(catalog)) {
    const row = await compare(io, originals, assets, id);
    console.log(JSON.stringify(row));
    result.push(row);
    if (row.source_uv_match !== row.samples) process.exitCode = 2;
  }
  fs.writeFileSync(report, JSON.stringify(result, null, 2) + '\n');
}

main().catch(err => { console.error(err); process.exitCode = 1; });
