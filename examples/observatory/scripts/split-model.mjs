/** Store the exact GLB in bounded, hash-verified parts for portable source delivery. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export async function splitModel(source = path.join(project, 'web/assets/cluster-02-web.glb')) {
  const bytes = await fs.readFile(source);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error('Expected a complete GLB version 2 file.');
  }
  const directory = path.dirname(source);
  const parts = [];
  const partSize = 8 * 1024 * 1024;
  for (let offset = 0; offset < bytes.length; offset += partSize) {
    const chunk = bytes.subarray(offset, offset + partSize);
    const file = `cluster-02-web.part${String(parts.length + 1).padStart(2, '0')}.bin`;
    await fs.writeFile(path.join(directory, file), chunk);
    parts.push({ file, byteLength: chunk.length, sha256: hash(chunk) });
  }
  const manifest = { format: 'spawn-model-parts/v1', file: path.basename(source), byteLength: bytes.length, sha256: hash(bytes), parts };
  await fs.writeFile(path.join(directory, 'model-parts.json'), JSON.stringify(manifest, null, 2) + '\n');
  // Remove stale parts when a future asset becomes smaller.
  const retained = new Set(parts.map(part => part.file));
  for (const file of await fs.readdir(directory)) {
    if (/^cluster-02-web\.part\d+\.bin$/.test(file) && !retained.has(file)) await fs.unlink(path.join(directory, file));
  }
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = await splitModel(process.argv[2]);
  console.log(`Stored ${manifest.byteLength} GLB bytes in ${manifest.parts.length} verified parts; SHA-256 ${manifest.sha256}.`);
}
