// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { Group } from '../vendor/three.module.js';
import { makePropLayer, readPropManifest } from './props.js';

// A study is bound to one version of the donor. Its interior is exported in
// donor coordinates and inherits the original site's transform exactly once.
export function readStudyManifest(manifest, sourceHashes) {
  const index = readPropManifest(manifest, sourceHashes);
  const interiors = new Map();
  for (const [roomId, byAsset] of index.rooms) {
    const digest = sourceHashes.get(roomId);
    if (!/^[a-f0-9]{64}$/.test(digest) || manifest.sourceHashes?.[roomId] !== digest) {
      throw Error('Study source mismatch: ' + roomId);
    }
    const rows = [...byAsset.values()].flat();
    const shells = rows.filter(row => row.kind === 'interior');
    if (shells.length !== 1 || rows.length < 2 ||
      rows.some(row => !['interior', 'prop'].includes(row.kind)) ||
      shells[0].matrix.some((v,i) => v !== Number(i % 5 === 0)) ||
      byAsset.get(shells[0].assetId).length !== 1) {
      throw Error('Expected a room-local interior and separate furniture: ' + roomId);
    }
    interiors.set(roomId, shells[0].id);
  }
  return {...index, interiors};
}

// Keep the entire study off-scene until every mesh has passed integrity checks.
// The donor remains available throughout a load, cancellation or failure.
export function makeStudyLayer(index, load, update, failed) {
  let current;
  function clear() {
    if (!current) return;
    const prior = current;
    current = null;
    prior.root.removeFromParent();
    prior.loader.clear();
    update(null, 0);
  }
  async function show(site) {
    if (current && current.site === site) return;
    clear();
    if (!site || !index.rooms.has(site.room.id)) return;
    const root = new Group();
    root.name = 'Interior study | ' + site.room.id;
    const request = {site, root, loader:makePropLayer(index, load, () => {}, (id, error) => {
      request.failure = error;
      request.loader.clear();
    })};
    current = request;
    await request.loader.show({root, room:site.room});
    if (current !== request) return;
    if (request.failure) {
      clear();
      failed(request.failure);
      return;
    }
    const props = root.children[0];
    const interior = props.children.find(obj => obj.userData.propId === index.interiors.get(site.room.id));
    root.add(interior);
    site.root.add(root);
    update(site, props.children.length);
  }
  return { show, clear };
}
