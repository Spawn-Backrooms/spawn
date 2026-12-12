// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat, readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {checkPropBytes, readPropManifest} from '../web/constellation/props.js';

export async function verifyPropBundle(directory, roomIds, parseManifest = readPropManifest) {
  let info;
  try { info = await lstat(directory); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  assert(info.isDirectory(), 'Expected an ordinary private props directory');
  const manifestFile = path.join(directory,'placements.json');
  assert((await lstat(manifestFile)).isFile(), 'Expected a regular prop manifest');
  const manifest = JSON.parse(await readFile(manifestFile,'utf8'));
  const {assets,rooms} = parseManifest(manifest,roomIds);
  const allowed = new Set(['placements.json']);
  for (const [assetId,asset] of assets) {
    allowed.add(asset.file);
    const file = path.join(directory,asset.file);
    const stat = await lstat(file);
    assert(stat.isFile() && stat.size === asset.bytes, 'Invalid prop bytes: ' + assetId);
    const bytes = await readFile(file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,'Wrong prop digest: ' + assetId);
    checkPropBytes(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset + bytes.byteLength));
  }
  assert.deepEqual((await readdir(directory)).sort(),[...allowed].sort(),'Unlisted files in the prop bundle');
  return {assets:assets.size, rooms:rooms.size, instances:manifest.instances.length};
}
