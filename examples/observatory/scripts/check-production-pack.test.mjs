import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkReferenceInventory } from './check-production-pack.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-reference-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'source'));
  const source = Buffer.from('Supplied reference source.\n');
  const checksums = Buffer.from(`${sha256(source)}  source.txt\n`);
  const files = [{ path: 'source.txt', byteLength: source.length, sha256: sha256(source), disposition: 'preserved' }, { path: 'SHA256SUMS.txt', byteLength: checksums.length, sha256: sha256(checksums), disposition: 'preserved' }];
  const manifest = { format: 'spawn-observatory-reference-import/v1', sourceArchive: { sha256: 'a'.repeat(64), byteLength: 10 }, sourceEntryCount: 2, sourceUncompressedBytes: source.length + checksums.length, importedEntryCount: 2, excludedEntryCount: 0, checksumVerification: { listedEntries: 1, matchedEntries: 1, unlistedEntries: ['SHA256SUMS.txt'] }, files };
  const save = () => writeFile(path.join(root, 'import-manifest.json'), JSON.stringify(manifest));
  await writeFile(path.join(root, 'source/source.txt'), source);
  await writeFile(path.join(root, 'source/SHA256SUMS.txt'), checksums);
  await save();
  return { root, manifest, save };
}

test('reference import validates actual retained bytes and original checksum agreement', async t => {
  const { root } = await fixture(t);
  assert.equal((await checkReferenceInventory(root)).preservedFiles, 2);
});
test('same-length source corruption cannot inherit the retained receipt', async t => {
  const { root } = await fixture(t);
  const file = path.join(root, 'source/source.txt');
  const bytes = await readFile(file); bytes[0] ^= 1;
  await writeFile(file, bytes);
  await assert.rejects(checkReferenceInventory(root), /digest changed/);
});
test('missing or extra source entries require a new reviewed inventory', async t => {
  const { root } = await fixture(t);
  await writeFile(path.join(root, 'source/extra.txt'), 'unreviewed');
  await assert.rejects(checkReferenceInventory(root), /file set/);
  await rm(path.join(root, 'source/extra.txt'));
  await rm(path.join(root, 'source/source.txt'));
  await assert.rejects(checkReferenceInventory(root), /file set/);
});
test('duplicate and escaping source names are rejected before reading outside the import', async t => {
  const { root, manifest, save } = await fixture(t);
  manifest.files.push({ ...manifest.files[0] }); await save();
  await assert.rejects(checkReferenceInventory(root), /Duplicate source path/);
  manifest.files.pop(); manifest.files[0].path = '../outside.txt'; await save();
  await assert.rejects(checkReferenceInventory(root), /traversal/);
});
test('symlinked source cannot point at an unreviewed target', async t => {
  const { root } = await fixture(t);
  await rm(path.join(root, 'source/source.txt'));
  await symlink('../import-manifest.json', path.join(root, 'source/source.txt'));
  await assert.rejects(checkReferenceInventory(root), /Symlink/);
});
test('arbitrary missing files cannot be hidden as excluded interpreter caches', async t => {
  const { root, manifest, save } = await fixture(t);
  manifest.files[0].disposition = 'excluded'; manifest.files[0].reason = 'skip'; await save();
  await assert.rejects(checkReferenceInventory(root), /Only supplied interpreter caches/);
});
