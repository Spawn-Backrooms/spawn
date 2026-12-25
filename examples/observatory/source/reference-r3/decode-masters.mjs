import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [input, output, decoderPath] = process.argv.slice(2);
if (!input || !output || !decoderPath) throw new Error('Usage: node decode-masters.mjs input.glb output.glb decoder.module.js');
const { MeshoptDecoder } = await import(new URL(`file://${path.resolve(decoderPath)}`));
await MeshoptDecoder.ready;
const source = fs.readFileSync(input);
const jsonLength = source.readUInt32LE(12);
const gltf = JSON.parse(source.subarray(20, 20 + jsonLength).toString());
const binStart = 20 + jsonLength + 8;
const bin = source.subarray(binStart);
const chunks = [];
let offset = 0, views = 0, decodedBytes = 0;
for (const view of gltf.bufferViews) {
  const ext = view.extensions?.EXT_meshopt_compression;
  let bytes;
  if (ext) {
    bytes = Buffer.alloc(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride,
      new Uint8Array(bin.buffer, bin.byteOffset + (ext.byteOffset || 0), ext.byteLength), ext.mode, ext.filter);
    views++; decodedBytes += bytes.length;
    delete view.extensions.EXT_meshopt_compression;
    if (!Object.keys(view.extensions).length) delete view.extensions;
  } else {
    bytes = Buffer.from(bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));
  }
  const padding = (4 - offset % 4) % 4;
  if (padding) { chunks.push(Buffer.alloc(padding)); offset += padding; }
  view.buffer = 0; view.byteOffset = offset; view.byteLength = bytes.length;
  chunks.push(bytes); offset += bytes.length;
}
gltf.buffers = [{ byteLength: offset }];
for (const key of ['extensionsUsed','extensionsRequired']) if (gltf[key]) {
  gltf[key] = gltf[key].filter(x => x !== 'EXT_meshopt_compression');
  if (!gltf[key].length) delete gltf[key];
}
const jsonBytes = Buffer.from(JSON.stringify(gltf));
const jsonPad = (4 - jsonBytes.length % 4) % 4;
const jsonChunk = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 32)]);
const binChunk = Buffer.concat([...chunks, Buffer.alloc((4 - offset % 4) % 4)]);
const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2,4);
header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length,8);
header.writeUInt32LE(jsonChunk.length,12); header.writeUInt32LE(0x4e4f534a,16);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binChunk.length); bh.writeUInt32LE(0x004e4942,4);
fs.writeFileSync(output,Buffer.concat([header,jsonChunk,bh,binChunk]));
console.log(JSON.stringify({sourceSHA256:crypto.createHash('sha256').update(source).digest('hex'),decodedViews:views,decodedBytes,output,outputBytes:fs.statSync(output).size}));
