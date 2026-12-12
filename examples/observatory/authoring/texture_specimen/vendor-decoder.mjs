// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
/** Vendor the isolated texture specimen decoder. --check does not write files. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '../..');
const destination = path.join(project, 'web/texture-specimen/vendor');
const threeRoot = path.join(project, 'node_modules/three');
const checkOnly = process.argv.slice(2).includes('--check');
if (process.argv.slice(2).some((arg) => arg !== '--check')) {
  throw new Error('Usage: node authoring/texture_specimen/vendor-decoder.mjs [--check]');
}

const three = {
  version: '0.180.0',
  resolved: 'https://registry.npmjs.org/three/-/three-0.180.0.tgz',
  integrity: 'sha512-o+qycAMZrh+TsE01GqWUxUIKR1AL0S8pq7zDkYOQw8GqfX8b8VoCKYUoHbhiX5j+7hr8XsuHDVU6+gkQJQKg9w==',
};
const installed = JSON.parse(await fs.readFile(path.join(threeRoot, 'package.json'), 'utf8'));
const lock = JSON.parse(await fs.readFile(path.join(project, 'package-lock.json'), 'utf8'));
const locked = lock.packages['node_modules/three'];
if (installed.version !== three.version || Object.entries(three).some(([key, value]) => locked?.[key] !== value)) {
  throw new Error('Expected the existing pinned three@0.180.0 installation and lock. Run npm ci --ignore-scripts.');
}

const modules = [
  ['loaders/KTX2Loader.js', 'c43052b95310199d50935bdc41fcd0fc347f25eac3b4f0245e6e4de1ef6e1d93', true],
  ['utils/WorkerPool.js', '5ac7095fd566bc9ae48376055fd66edf27cb9ebbf9e1269dc206bfd4933ae9eb'],
  ['math/ColorSpaces.js', 'cc35c01c793cd17ccded7bc8142abffd3ce0d60dd6de8d5d216983bd05aee262', true],
  ['libs/ktx-parse.module.js', 'f40c491f6c44dde511268121f778a0050e73b1a15fd844c1ae2c78c73213eafc'],
  ['libs/zstddec.module.js', '5cbf818e842628a4464e748594a6deae18ceddda3c2f541e7b3a0ff5fc7611e2'],
  ['libs/basis/basis_transcoder.js', '8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1'],
  ['libs/basis/basis_transcoder.wasm', '6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a'],
];
const licenses = [
  ['THREE-LICENSE.txt', path.join(threeRoot, 'LICENSE'), 'bfe119ea4fd413f5f7ca3fcd63adb0c4a073ed39daa2fe7d3e6b769e21272601', 'https://github.com/mrdoob/three.js/blob/r180/LICENSE'],
  ['BASIS-UNIVERSAL-LICENSE.txt', path.join(here, 'third_party/BASIS-UNIVERSAL-LICENSE.txt'), 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4', 'https://github.com/BinomialLLC/basis_universal/blob/051ad6d8a64bb95a79e8601c317055fd1782ad3e/LICENSE'],
  ['KTX-PARSE-LICENSE.txt', path.join(here, 'third_party/KTX-PARSE-LICENSE.txt'), '79847431f9ecef9cf399085cb863452e71a6dab99738f4f0c1ea06c6484b5692', 'https://www.npmjs.com/package/ktx-parse/v/1.1.0'],
  ['ZSTDDEC-LICENSE.txt', path.join(here, 'third_party/ZSTDDEC-LICENSE.txt'), '8d078b49fc02bd63c1beaf4ddc629a8b48e4ba6a435415408c8209e2a5c3aacf', 'https://github.com/donmccurdy/zstddec-wasm/blob/06a6f6b30f7052bdf5d2b887a6b0916f9a9ba45e/LICENSE'],
];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const expected = new Map();
const records = [];
for (const [relative, digest, rewriteThree] of modules) {
  const source = `examples/jsm/${relative}`;
  const original = await fs.readFile(path.join(threeRoot, source));
  if (sha256(original) !== digest) throw new Error(`Pinned decoder source changed: ${source}`);
  let bytes = original;
  if (rewriteThree) {
    const text = original.toString('utf8');
    if (text.split("from 'three'").length !== 2) throw new Error(`Unexpected Three import in ${source}`);
    bytes = Buffer.from(text.replace("from 'three'", "from '../../../vendor/three.module.js'"));
  }
  expected.set(relative, bytes);
  records.push({
    path: relative,
    upstream: `https://github.com/mrdoob/three.js/blob/r180/${source}`,
    sourceBytes: original.length,
    sourceSha256: digest,
    bytes: bytes.length,
    sha256: sha256(bytes),
    adaptation: rewriteThree ? "from 'three' -> from '../../../vendor/three.module.js'" : null,
  });
}
for (const [relative, source, digest, upstream] of licenses) {
  const bytes = await fs.readFile(source);
  if (sha256(bytes) !== digest) throw new Error(`Pinned upstream license changed: ${relative}`);
  expected.set(relative, bytes);
  records.push({ path: relative, upstream, bytes: bytes.length, sha256: digest });
}
expected.set('provenance.json', Buffer.from(`${JSON.stringify({
  schemaVersion: 1,
  scope: 'Texture specimen only; the shared web/vendor runtime is unchanged.',
  three,
  dependencies: [
    { name: 'Three.js', version: '0.180.0', license: 'MIT', notice: 'THREE-LICENSE.txt' },
    { name: 'Basis Universal', version: '1.50 as bundled by Three r180', license: 'Apache-2.0', notice: 'BASIS-UNIVERSAL-LICENSE.txt', integration: 'https://github.com/mrdoob/three.js/commit/302240259d4ae8ae54557f7be6f0515a662f256d' },
    { name: 'ktx-parse', version: '1.1 as bundled by Three r180', license: 'MIT', notice: 'KTX-PARSE-LICENSE.txt', integration: 'https://github.com/mrdoob/three.js/commit/c06699ee2549ba0bc73f9007f985f8ac742cecc9' },
    { name: 'zstddec and embedded Zstandard', version: 'Three r180 bundled bytes', license: 'MIT AND BSD-3-Clause', notice: 'ZSTDDEC-LICENSE.txt', integration: 'https://github.com/mrdoob/three.js/commit/b7143ee77ed2f9534cf4585a55894b73da013c5e' },
  ],
  files: records,
}, null, 2)}\n`));

async function inventory(directory, prefix = '') {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const found = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink in specimen vendor tree: ${relative}`);
    if (entry.isDirectory()) found.push(...await inventory(path.join(directory, entry.name), relative));
    else if (entry.isFile()) found.push(relative);
    else throw new Error(`Unexpected entry in specimen vendor tree: ${relative}`);
  }
  return found;
}

const extras = (await inventory(destination)).filter((name) => !expected.has(name));
if (extras.length) throw new Error(`Unexpected specimen vendor files: ${extras.join(', ')}`);
const mismatches = [];
for (const [name, content] of expected) {
  const output = path.join(destination, name);
  if (checkOnly) {
    const actual = await fs.readFile(output).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!actual?.equals(content)) mismatches.push(name);
  } else {
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, content);
  }
}
if (mismatches.length) throw new Error(`Specimen decoder files differ: ${mismatches.join(', ')}`);
console.log(`${checkOnly ? 'Verified' : 'Vendored'} ${modules.length} decoder files, ${licenses.length} licenses and provenance for the isolated texture specimen.`);
