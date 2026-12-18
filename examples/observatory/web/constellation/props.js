// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { Group, Matrix4 } from '../vendor/three.module.js';

const basis = new Matrix4();
const isId = value => typeof value === 'string' && !!value.trim() && value.length <= 256;

function positiveVolume(m) {
  const volume = basis.fromArray(m).determinant();
  return Number.isFinite(volume) && volume > 0;
}

export function readPropManifest(manifest, roomIds) {
  if (manifest?.version !== 1 || !manifest.assets || typeof manifest.assets !== 'object' ||
      Array.isArray(manifest.assets) || !Array.isArray(manifest.instances)) throw Error('Invalid prop manifest');
  const assets = new Map(Object.entries(manifest.assets));
  const rooms = new Map(), instanceIds = new Set();
  for (const [id, asset] of assets) {
    if (!isId(id) || typeof asset?.file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*\.glb$/.test(asset.file) ||
        !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 ||
        typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) throw Error('Invalid prop asset: ' + id);
  }
  for (const row of manifest.instances) {
    if (!isId(row?.id) || instanceIds.has(row.id) || !roomIds.has(row.roomId) || !assets.has(row.assetId)) {
      throw Error('Unknown or duplicate prop placement: ' + row?.id);
    }
    const m = row.matrix;
    if (!Array.isArray(m) || m.length !== 16 || !m.every(Number.isFinite) ||
        m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1 ||
        !positiveVolume(m)) throw Error('Invalid prop transform: ' + row.id);
    instanceIds.add(row.id);
    if (!rooms.has(row.roomId)) rooms.set(row.roomId, new Map());
    const byAsset = rooms.get(row.roomId);
    if (!byAsset.has(row.assetId)) byAsset.set(row.assetId, []);
    byAsset.get(row.assetId).push(row);
  }
  return { assets, rooms };
}

// The studio fetches and hashes one self-contained GLB. Its parser must never
// follow external buffers/images or introduce a light, animation or rig into the room.
export function checkPropDocument(doc) {
  if (doc?.asset?.version !== '2.0' || !doc.scenes?.length || !doc.meshes?.length ||
      !doc.buffers?.length || doc.buffers.some(buffer => buffer.uri !== undefined) ||
      (doc.images ?? []).some(image => image.uri !== undefined || !Number.isInteger(image.bufferView)) ||
      doc.cameras?.length || doc.skins?.length || doc.animations?.length || doc.extensions?.KHR_lights_punctual) {
    throw Error('Expected a static, self-contained prop GLB');
  }
}

export function checkPropBytes(bytes) {
  const d = new DataView(bytes);
  if (d.byteLength < 20 || d.getUint32(0,true) !== 0x46546c67 || d.getUint32(4,true) !== 2 ||
      d.getUint32(8,true) !== d.byteLength || d.getUint32(16,true) !== 0x4e4f534a) throw Error('Invalid prop GLB header');
  const size = d.getUint32(12,true);
  if (size % 4 || size > d.byteLength - 20) throw Error('Invalid prop GLB JSON length');
  checkPropDocument(JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,size))));
}

function releaseModel(root) {
  const resources = new Set(), images = new Set();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) if (material) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) {
        resources.add(value);
        images.add(value.image);
      }
    }
  });
  for (const resource of resources) resource.dispose();
  for (const image of images) image?.close?.();
}

// Every selection owns an isolated additive group. Only one transfer per
// selection runs at a time. Repeated instances share that source's geometry.
export function makePropLayer(index, loadModel, invalidate, report) {
  let active;
  function clear() {
    if (!active) return;
    active.abort.abort();
    active.group.removeFromParent();
    for (const model of active.models) releaseModel(model);
    active = null;
    invalidate(0);
  }
  async function show(site) {
    if (active && active.site === site) return;
    clear();
    const byAsset = index.rooms.get(site?.room.id);
    if (!byAsset) return;
    const layer = { site, abort:new AbortController(), group:new Group(), models:[] };
    active = layer;
    layer.group.name = 'Props | ' + site.room.id;
    site.root.add(layer.group);
    for (const [assetId, rows] of byAsset) {
      if (active !== layer) break;
      try {
        const model = await loadModel(index.assets.get(assetId),layer.abort.signal);
        if (active !== layer) { releaseModel(model); break; }
        layer.models.push(model);
        for (const row of rows) {
          const placement = new Group();
          placement.name = row.id;
          placement.userData = { roomId:row.roomId, propId:row.id, assetId };
          placement.matrix.fromArray(row.matrix);
          placement.matrixAutoUpdate = false;
          placement.add(model.clone(true));
          layer.group.add(placement);
        }
        invalidate(layer.group.children.length);
      } catch (error) {
        if (active === layer) report(assetId,error);
      }
    }
  }
  return { show, clear };
}
