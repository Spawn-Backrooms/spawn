// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Export the browser's engraved plates as independently removable glTF/Blender objects.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Document, NodeIO, TextureInfo } from '@gltf-transform/core';
import sharp from 'sharp';

const usage = 'Usage: node scripts/constellation-engraving-export.mjs DESTINATION.glb [--local "ROOM ID"]';
const { values, positionals } = parseArgs({
  options: { local: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true,
});
if (values.help) { console.log(usage); process.exit(0); }
if (positionals.length !== 1 || extname(positionals[0]).toLowerCase() !== '.glb') {
  throw new Error(usage);
}

const target = resolve(positionals[0]);
const source = new URL('../web/constellation/', import.meta.url);
const json = async name => JSON.parse(await readFile(new URL(name, source), 'utf8'));
const { rooms } = await json('placements.json');
const selected = values.local === undefined ? rooms : rooms.filter(r => r.id === values.local);
if (!selected.length) throw new Error('No placement with exact room ID ' + JSON.stringify(values.local));
const data = await json('engravings.json');
const { engrave, stonePixels } = await import(new URL('engraving.js', source));
const doc = new Document();
const scene = doc.createScene(values.local ? 'Local engraving' : 'F01 engraved nameplates');
doc.getRoot().setDefaultScene(scene);
const buffer = doc.createBuffer();
const pixels = stonePixels();
if (!(pixels.data instanceof Uint8Array) || !Number.isSafeInteger(pixels.width) ||
    !Number.isSafeInteger(pixels.height) || pixels.width < 1 || pixels.height < 1 ||
    pixels.data.length !== pixels.width * pixels.height * 4) throw new Error('Invalid RGBA stone tile');
const png = await sharp(pixels.data, { raw: { width: pixels.width, height: pixels.height, channels: 4 } })
  .png().toBuffer();
const stone = doc.createTexture('Engraved stone grain').setImage(png).setMimeType('image/png');
const material = doc.createMaterial('Engraved stone')
  .setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(stone).setRoughnessFactor(.85).setMetallicFactor(.04);
material.getBaseColorTextureInfo().setWrapS(TextureInfo.WrapMode.REPEAT).setWrapT(TextureInfo.WrapMode.REPEAT);

const attributes = [
  ['position', 'POSITION', 3], ['normal', 'NORMAL', 3], ['uv', 'TEXCOORD_0', 2], ['color', 'COLOR_0', 3],
];
const transforms = new Map();
for (const room of selected) {
  const geometry = engrave(data, room.id);
  const count = geometry?.getAttribute('position')?.count;
  if (!Number.isSafeInteger(count) || count < 3) throw new Error(room.id + ' has no exportable engraving');
  const primitive = doc.createPrimitive().setMaterial(material);
  for (const [key, semantic, components] of attributes) {
    const src = geometry.getAttribute(key);
    if (!src || src.count !== count || src.itemSize !== components) throw new Error(room.id + ' invalid ' + key);
    // BufferAttribute getters also decode normalized and interleaved source arrays.
    const array = new Float32Array(count * components);
    for (let i = 0; i < count; i++) {
      const offset = i * components;
      array[offset] = src.getX(i);
      array[offset + 1] = src.getY(i);
      if (components === 3) array[offset + 2] = src.getZ(i);
    }
    if (!array.every(Number.isFinite)) throw new Error(room.id + ' nonfinite ' + key);
    const accessor = doc.createAccessor(semantic, buffer).setType('VEC' + components).setArray(array);
    primitive.setAttribute(semantic, accessor);
  }
  const index = geometry.getIndex();
  if ((index?.count ?? count) % 3 !== 0) throw new Error(room.id + ' incomplete triangle');
  if (index) {
    const indices = count <= 65535 ? new Uint16Array(index.count) : new Uint32Array(index.count);
    for (let i = 0; i < indices.length; i++) {
      const vertex = index.getX(i);
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= count) throw new Error(room.id + ' invalid vertex index');
      indices[i] = vertex;
    }
    primitive.setIndices(doc.createAccessor('Indices', buffer).setType('SCALAR').setArray(indices));
  }
  const name = 'Engraving | ' + room.id;
  const mesh = doc.createMesh(name).addPrimitive(primitive);
  const node = doc.createNode(name).setMesh(mesh).setExtras({ roomId: room.id, site: room.site });
  scene.addChild(node);
  if (values.local === undefined) {
    if (room.matrix?.length !== 16 || !room.matrix.every(Number.isFinite)) throw new Error(room.id + ' invalid placement');
    transforms.set(name, room.matrix);
  }
  geometry.dispose();
}

// Node.setMatrix decomposes into translation/rotation/scale. Attach the original
// column-major values at the serialization boundary to preserve them exactly.
class PlateIO extends NodeIO {
  async writeJSON(document, options) {
    const record = await super.writeJSON(document, options);
    for (const node of record.json.nodes) {
      if (transforms.has(node.name)) node.matrix = transforms.get(node.name);
    }
    return record;
  }
}
const bytes = await new PlateIO().writeBinary(doc);
await mkdir(dirname(target), { recursive: true });
const staging = resolve(dirname(target), '.' + basename(target) + '.' + randomUUID() + '.tmp');
try {
  await writeFile(staging, bytes, { flag: 'wx' });
  await rename(staging, target);
} finally {
  await rm(staging, { force: true });
}
console.log(`Exported ${selected.length} engraved plate(s), ${bytes.length} bytes, to ${target}`);
