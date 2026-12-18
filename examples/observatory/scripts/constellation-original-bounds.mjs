// Decode original POSITION accessors with the same vendored meshopt decoder used by the browser.
// All 111 pinned originals use one translated mesh node and floating-point POSITIONs.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { MeshoptDecoder } from '../web/vendor/meshopt_decoder.module.js';

let input = '';
for await (const chunk of process.stdin) input += chunk;
await MeshoptDecoder.ready;
const rows = [];
for (const {file, matrix: m, size, sha256} of JSON.parse(input)) {
  const fileBytes = await readFile(file);
  assert.equal(fileBytes.length, size);
  assert.equal(createHash('sha256').update(fileBytes).digest('hex'), sha256);
  assert.equal(fileBytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(fileBytes.readUInt32LE(4), 2);
  const jsonEnd = 20 + fileBytes.readUInt32LE(12);
  const doc = JSON.parse(fileBytes.toString('utf8', 20, jsonEnd));
  const binStart = jsonEnd + 8;
  const nodes = doc.scenes[doc.scene ?? 0].nodes;
  assert.equal(nodes.length, 1);
  const node = doc.nodes[nodes[0]];
  assert.ok(!node.rotation && !node.scale && !node.matrix && !node.children);
  const t = node.translation ?? [0, 0, 0];
  const min = [Infinity,Infinity,Infinity], max = min.map(v => -v);
  const extrema = [...min,...max], supportPoints = Array(6);
  for (const prim of doc.meshes[node.mesh].primitives) {
    const a = doc.accessors[prim.attributes.POSITION];
    assert.equal(a.componentType,5126); assert.equal(a.type,'VEC3');
    const channel = doc.bufferViews[a.bufferView].extensions.EXT_meshopt_compression;
    assert.equal(channel.buffer,0);
    const data = new Uint8Array(channel.count * channel.byteStride);
    const start = binStart + (channel.byteOffset || 0);
    MeshoptDecoder.decodeGltfBuffer(data, channel.count, channel.byteStride,
      fileBytes.subarray(start,start+channel.byteLength), channel.mode, channel.filter);
    const pos = new Float32Array(data.buffer), stride = channel.byteStride / 4;
    for (let i=0,j=(a.byteOffset || 0)/4; i<a.count; ++i,j+=stride) {
      const x=pos[j]+t[0], y=pos[j+1]+t[1], z=pos[j+2]+t[2];
      if(x<min[0])min[0]=x; if(y<min[1])min[1]=y; if(z<min[2])min[2]=z;
      if(x>max[0])max[0]=x; if(y>max[1])max[1]=y; if(z>max[2])max[2]=z;
      for(let axis=0;axis<3;++axis) {
        const q=m[axis]*x+m[axis+4]*y+m[axis+8]*z+m[axis+12];
        if(q<extrema[axis]){extrema[axis]=q;supportPoints[axis]=[x,y,z];}
        if(q>extrema[axis+3]){extrema[axis+3]=q;supportPoints[axis+3]=[x,y,z];}
      }
    }
  }
  assert.ok(extrema.every(Number.isFinite));
  rows.push({bounds:{min,max},supportPoints});
}
process.stdout.write(JSON.stringify(rows));
