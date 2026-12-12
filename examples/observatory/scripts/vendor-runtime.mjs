/** Copy the pinned runtime locally. --check compares without changing files. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
const threeRoot = path.join(project, 'node_modules/three');
const installed = JSON.parse(await fs.readFile(path.join(threeRoot, 'package.json'), 'utf8'));
if (installed.version !== '0.180.0') throw new Error('Expected the pinned Three.js 0.180.0 package. Run npm ci --ignore-scripts.');
const files = {
  'three.module.js': 'build/three.module.js',
  'three.webgpu.min.js': 'build/three.webgpu.min.js',
  'three.core.js': 'build/three.core.js',
  'OrbitControls.js': 'examples/jsm/controls/OrbitControls.js',
  'GLTFLoader.js': 'examples/jsm/loaders/GLTFLoader.js',
  'RoomEnvironment.js': 'examples/jsm/environments/RoomEnvironment.js',
  'BufferGeometryUtils.js': 'examples/jsm/utils/BufferGeometryUtils.js',
  'meshopt_decoder.module.js': 'examples/jsm/libs/meshopt_decoder.module.js',
  'THREE-LICENSE.txt': 'LICENSE',
};
const expected = new Map();
for (const [destination, source] of Object.entries(files)) {
  let content = await fs.readFile(path.join(threeRoot, source), 'utf8');
  if (destination.endsWith('.js')) {
    content = content.replaceAll('./three.core.min.js', './three.core.js').replaceAll("from 'three'", "from './three.module.js'")
      .replaceAll("from '../utils/BufferGeometryUtils.js'", "from './BufferGeometryUtils.js'");
  }
  expected.set(destination, Buffer.from(content));
}
const meshoptLicense = await fs.readFile(path.join(project, 'third_party/meshoptimizer-0.22-LICENSE.txt'));
const digest = createHash('sha256').update(meshoptLicense).digest('hex');
if (digest !== 'd1bc307ff896c7fc65e3ff4823cc478194f7a5bc6436f99534ebede4d9e2017a') {
  throw new Error('Meshoptimizer 0.22 upstream license digest changed; review its provenance before vendoring.');
}
expected.set('MESHOPT-LICENSE.txt', meshoptLicense);
const destination = path.join(project, 'web/vendor');
if (!checkOnly) await fs.mkdir(destination, { recursive: true });
const mismatches = [];
for (const [name, content] of expected) {
  const output = path.join(destination, name);
  if (checkOnly) {
    const actual = await fs.readFile(output).catch(() => null);
    if (!actual?.equals(content)) mismatches.push(name);
  } else await fs.writeFile(output, content);
}
if (mismatches.length) throw new Error(`Vendored files differ from the pinned packages: ${mismatches.join(', ')}`);
console.log(`${checkOnly ? 'Verified' : 'Vendored'} ${expected.size} local runtime files and notices.`);
