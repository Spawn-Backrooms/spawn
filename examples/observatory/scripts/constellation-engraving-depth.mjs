// Recover the original-shell front at 41 × 13 cell centers of each surveyed plaque.
// node scripts/constellation-engraving-depth.mjs ORIGINAL_DELIVERY OUTPUT.json
// Coordinates follow the 480 × 480, top-left-origin facade survey. The output
// is row-major, top to bottom; values are native glTF distance along the front
// axis after the original node translation, before the world placement matrix.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MeshoptDecoder} from '../web/vendor/meshopt_decoder.module.js';

const ROWS = 13, COLS = 41, PIXELS = 480;
const dataDir = fileURLToPath(new URL('../web/constellation/', import.meta.url));
const loadJson = async name => JSON.parse(await readFile(path.join(dataDir, name), 'utf8'));

function glb(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
  const end = 20 + bytes.readUInt32LE(12);
  assert.equal(bytes.toString('binary', end + 4, end + 8), 'BIN\0');
  assert.equal(bytes.readUInt32LE(end), bytes.length - end - 8);
  return [JSON.parse(bytes.toString('utf8', 20, end)), bytes.subarray(end + 8)];
}

function decodeAccessor(doc, payload, id) {
  const a = doc.accessors[id];
  const view = doc.bufferViews[a.bufferView];
  const e = view.extensions?.EXT_meshopt_compression;
  const Component = {5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}[a.componentType];
  const components = {SCALAR: 1, VEC3: 3}[a.type];
  assert(Component && components && !a.normalized && !a.sparse);
  let bytes, stride;
  if (e) {
    assert.equal(e.buffer, 0);
    bytes = new Uint8Array(e.count * e.byteStride);
    MeshoptDecoder.decodeGltfBuffer(bytes, e.count, e.byteStride,
      payload.subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength), e.mode, e.filter ?? 'NONE');
    stride = view.byteStride ?? e.byteStride;
  } else {
    assert.equal(view.buffer, 0);
    bytes = payload.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    stride = view.byteStride ?? components * Component.BYTES_PER_ELEMENT;
  }
  assert.equal(stride, components * Component.BYTES_PER_ELEMENT, 'Original accessor is not tightly packed');
  return new Component(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0), components * a.count);
}

export function samplePlaque(bytes, room, front, rectangle) {
  assert.equal(bytes.length, room.sourceBytes, room.id + ' source length');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), room.sourceSha256, room.id + ' source SHA-256');
  assert.equal(front[1], 0);
  assert([front[0], front[2]].every(v => [-1, 0, 1].includes(v)) && Math.abs(front[0]) + Math.abs(front[2]) === 1);
  const [left, top, right, bottom, kind] = rectangle;
  // TOPLINE's right return continues beyond the original elevation crop.
  assert(left >= 0 && top >= 0 && right > left && bottom > top && bottom <= PIXELS);
  assert(right <= PIXELS || (room.id==='TOPLINE-30' && right <= 481));
  assert(['plate', 'lintel'].includes(kind));
  const [doc, payload] = glb(bytes);
  assert.deepEqual(doc.scenes[doc.scene ?? 0].nodes, [0]);
  const node = doc.nodes[0];
  assert(!node.matrix && !node.rotation && !node.scale && !node.children && doc.nodes.length === 1);
  const primitives = doc.meshes[node.mesh].primitives;
  assert(primitives.length === 1 && (primitives[0].mode ?? 4) === 4);
  const pos = decodeAccessor(doc, payload, primitives[0].attributes.POSITION);
  const faces = decodeAccessor(doc, payload, primitives[0].indices);
  const shift = node.translation ?? [0, 0, 0];
  const count = pos.length / 3;
  const x = new Float64Array(count), y = new Float64Array(count), depth = new Float64Array(count);
  // Project the vertex coordinates directly into sample-grid indices, so the
  // integer positions (0..40, 0..12) are exactly the requested cell centers.
  const scaleX = COLS / (right - left), scaleY = ROWS / (bottom - top);
  for (let i = 0; i < count; i++) {
    const px = pos[i*3] + shift[0], py = pos[i*3+1] + shift[1], pz = pos[i*3+2] + shift[2];
    x[i] = ((front[2] * px - front[0] * pz + .52) * PIXELS - left) * scaleX - .5;
    y[i] = (PIXELS - (py + .01) * PIXELS - top) * scaleY - .5;
    depth[i] = front[0] * px + front[2] * pz;
  }
  const hits = new Float64Array(ROWS * COLS).fill(-Infinity);
  for (let t = 0; t < faces.length; t += 3) {
    const a = faces[t], b = faces[t+1], c = faces[t+2];
    const ax = x[a], bx = x[b], cx = x[c];
    if ((ax < 0 && bx < 0 && cx < 0) || (ax > COLS-1 && bx > COLS-1 && cx > COLS-1)) continue;
    const ay = y[a], by = y[b], cy = y[c];
    if ((ay < 0 && by < 0 && cy < 0) || (ay > ROWS-1 && by > ROWS-1 && cy > ROWS-1)) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax,bx,cx))), x1 = Math.min(COLS-1, Math.floor(Math.max(ax,bx,cx)));
    const y0 = Math.max(0, Math.ceil(Math.min(ay,by,cy))), y1 = Math.min(ROWS-1, Math.floor(Math.max(ay,by,cy)));
    if (x0 > x1 || y0 > y1) continue;
    const abx = bx-ax, aby = by-ay, acx = cx-ax, acy = cy-ay;
    const determinant = abx * acy - aby * acx;
    if (Math.abs(determinant) < 1e-13) continue;
    for (let row = y0; row <= y1; row++) {
      const dy = row - ay;
      for (let col = x0; col <= x1; col++) {
        const dx = col - ax;
        const u = (dx*acy - dy*acx) / determinant;
        const v = (abx*dy - aby*dx) / determinant;
        if (u < -1e-10 || v < -1e-10 || u+v > 1+1e-10) continue;
        const z = depth[a] + u*(depth[b]-depth[a]) + v*(depth[c]-depth[a]);
        const index = row*COLS + col;
        if (z > hits[index]) hits[index] = z;
      }
    }
  }
  return Array.from(hits, value => Number.isFinite(value) ? value : -1);
}

async function main() {
  const [delivery, output] = process.argv.slice(2);
  assert(delivery && output && process.argv.length === 4, 'Expected ORIGINAL_DELIVERY and OUTPUT.json');
  const [placements, glass, survey] = await Promise.all([
    loadJson('placements.json'), loadJson('glass.json'), loadJson('engraving-survey.json'), MeshoptDecoder.ready,
  ]);
  const ids = placements.rooms.map(r => r.id).sort();
  assert(ids.length === 111 && new Set(ids).size === 111);
  assert.deepEqual(Object.keys(survey).sort(), ids);
  assert.deepEqual(Object.keys(glass.rooms).sort(), ids);
  const result = {};
  let totalMisses = 0;
  for (const room of placements.rooms) {
    const file = path.join(delivery, room.id, 'Tripo-model', room.id + '.glb');
    const depths = samplePlaque(await readFile(file), room, glass.rooms[room.id].front, survey[room.id]);
    const missing = depths.filter(d => d === -1).length;
    totalMisses += missing;
    result[room.id] = depths;
    console.log(room.id, depths.length - missing, '/', depths.length);
  }
  const pending = output + '.pending-' + process.pid;
  await writeFile(pending, JSON.stringify(result) + '\n');
  await rename(pending, output);
  console.log(ids.length + ' verified original GLBs, ' + (ids.length*ROWS*COLS-totalMisses) + ' hits, ' + totalMisses + ' misses.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
