/** Build the static F01 campus structures and authored routes from Blender's evaluated coordinates. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const dir = process.argv[2];
const records = JSON.parse(readFileSync(join(dir, 'scene.json')));
const raw = readFileSync(join(dir, 'scene.bin'));
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const doc = new Document(), scene = doc.createScene('F01'), buffer = doc.createBuffer();
const parts = new Map();
const stats = { work: 0, economy: 0, service: 0 };
function palette(name) {
  if (/mint|SPAWN|green/i.test(name)) return [22, 252, 108];
  if (/copper/i.test(name)) return [146, 67, 32];
  if (/pale|ivory/i.test(name)) return [188, 181, 160];
  if (/neutral|natural|concrete(?!_dark)/i.test(name) && !/dark/i.test(name)) return [96, 94, 85];
  if (/brushed|arris/i.test(name)) return [65, 66, 65];
  if (/glass|recess|black|dark|screen/i.test(name)) return [7, 10, 11];
  return [32, 34, 33];
}
function add(name, point, index, color, reference) {
  if (!parts.has(name)) parts.set(name, { positions: [], indices: [], colors: [] });
  const chunk = parts.get(name), ib = chunk.positions.length / 3;
  const vertices = [], map = new Map(), remap = new Uint32Array(point.length / 3);
  const quant = reference ? 40 : 300;
  for (let i = 0; i < point.length; i += 3) {
    const key = Math.round(point[i] * quant) + ',' + Math.round(point[i+1] * quant) + ',' + Math.round(point[i+2] * quant);
    if (!map.has(key)) {
      map.set(key, vertices.length / 3);
      vertices.push(point[i], point[i+1], point[i+2]);
    }
    remap[i/3] = map.get(key);
  }
  const list = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = remap[index[i]], b = remap[index[i+1]], c = remap[index[i+2]];
    if (a !== b && b !== c && a !== c) list.push(a,b,c);
  }
  if (!list.length) return;
  let idx = new Uint32Array(list);
  if (reference && idx.length > 150) {
    [idx] = MeshoptSimplifier.simplify(idx, new Float32Array(vertices), 3, Math.max(120, Math.floor(idx.length/48)*3), .012, ['Prune']);
  }
  const used = new Map();
  for (const i of idx) {
    if (!used.has(i)) {
      used.set(i, ib + used.size);
      chunk.positions.push(vertices[3*i], vertices[3*i+1], vertices[3*i+2]);
      chunk.colors.push(...color);
    }
    chunk.indices.push(used.get(i));
  }
}
for (const record of records) {
  const { name, collection, start, vertices, triangles, materials, type } = record;
  const at = raw.byteOffset+start, faces = at + vertices*12;
  const pos = new Float32Array(raw.buffer, at, vertices*3);
  const idx = new Uint32Array(raw.buffer, faces, triangles*3);
  const mat = new Uint32Array(raw.buffer, faces+triangles*12, triangles);
  const batches = new Map();
  const reference = collection === 'REFERENCE_R3_COMPOSITION';
  let label = /^F01\.\d+/.exec(collection)?.[0] || (reference ? 'backbone' : 'supports');
  if (type === 'CURVE') {
    if (!reference) label = 'service';
    else if (materials[0].includes('event_outline')) continue;
    else label = materials[0].includes('green') ? 'work' : 'economy';
    stats[label]++;
  }
  for (let i = 0; i < triangles; ++i) {
    if (!batches.has(mat[i])) batches.set(mat[i], []);
    batches.get(mat[i]).push(idx[i*3],idx[i*3+1],idx[i*3+2]);
  }
  for (const [id, batch] of batches) add(label, pos, batch, palette(materials[id] || ''), reference && type === 'MESH');
}
if (stats.work !== 30 || stats.economy !== 27 || stats.service !== 11) throw Error('Route inventory changed');
const material = doc.createMaterial('F01 palette').setDoubleSided(true).setRoughnessFactor(.85).setMetallicFactor(0);
for (const [name, data] of parts) {
  if (!data.indices.length) continue;
  const attr = (kind, array) => doc.createAccessor().setType(kind).setBuffer(buffer).setArray(array);
  const mesh = doc.createMesh(name).addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', attr('VEC3', new Float32Array(data.positions)))
    .setAttribute('COLOR_0', attr('VEC3', new Uint8Array(data.colors)).setNormalized(true))
    .setIndices(attr('SCALAR', new Uint32Array(data.indices))).setMaterial(material));
  console.log(name, data.indices.length / 3);
  scene.addChild(doc.createNode(name).setMesh(mesh).setExtras({layer:name}));
}
scene.setExtras({routes:stats});
await doc.transform(meshopt({encoder:MeshoptEncoder, level:'medium', quantizePosition:16}));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  .write('web/constellation/structure.glb', doc);
