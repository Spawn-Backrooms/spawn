/** Fixed-origin, exact-byte model delivery for the reviewed catalog. */
export class CatalogError extends Error {}

export async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new CatalogError('A secure browser context is required to verify models.');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function pinnedBytes(url, { sha256, limit, bytes, mime, signal }) {
  const target = new URL(url, globalThis.location?.href || 'http://localhost/');
  if (globalThis.location && target.origin !== location.origin) throw new CatalogError('The model URL leaves this collection.');
  if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(limit) || limit <= 0) throw new CatalogError('Invalid source pin.');
  const response = await fetch(target, { signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  if (!response.ok || response.redirected || (response.url && new URL(response.url).origin !== target.origin)) throw new CatalogError('The pinned source is unavailable.');
  if (!mime.test(response.headers.get('content-type') || '')) throw new CatalogError('The source has an unexpected media type.');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) throw new CatalogError('The source exceeds its delivery limit.');
  if (!response.body?.getReader) throw new CatalogError('Streaming source verification is unavailable.');
  const reader = response.body.getReader(), chunks = []; let total = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) throw new CatalogError('The source exceeds its delivery limit.');
      chunks.push(part.value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  if (bytes !== undefined && total !== bytes) throw new CatalogError('The exported size no longer matches its source.');
  const result = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  if (await digest(result) !== sha256) throw new CatalogError('The exported bytes no longer match their reviewed source.');
  return result;
}

export function validateCatalog(value) {
  if (value?.format !== 'spawn-production-catalog/v1' || value.revision !== 'catalog-v1'
      || value.status !== 'authored-candidate' || !value.completeSourceCohort
      || value.sourceCount !== 37 || value.derivativeCount !== 3 || value.assets?.length !== 40
      || value.acceptance?.productionApproved !== false || value.acceptance?.installed !== false) {
    throw new CatalogError('The catalog identity or completion scope is invalid.');
  }
  const ids = new Set();
  for (const asset of value.assets) {
    const id = asset.sourceAssetId;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_]+$/.test(id) || ids.has(id)
        || asset.assetId !== `catalog-v1/${id}` || asset.rootNode !== `Root_${id}`
        || asset.acceptance?.productionApproved !== false || asset.acceptance?.installed !== false
        || asset.lods?.length !== 3 || !Array.isArray(asset.anchors)) throw new CatalogError('An asset record is invalid.');
    ids.add(id);
    for (const [level, lod] of asset.lods.entries()) {
      if (lod.level !== level || lod.path !== `${id}/lod${level}.glb`
          || !Number.isSafeInteger(lod.bytes) || lod.bytes <= 0 || lod.bytes > 16 * 1024 * 1024
          || !/^[a-f0-9]{64}$/.test(lod.sha256) || !Number.isSafeInteger(lod.triangles)
          || lod.triangles <= 0 || !Number.isSafeInteger(lod.triangleBudget) || lod.triangles > lod.triangleBudget) {
        throw new CatalogError('An exported detail level is invalid.');
      }
    }
    for (const proof of asset.proofs || []) {
      if (!['hero', 'front', 'right', 'back', 'top'].includes(proof.view)
          || proof.path !== `${id}/proof-${proof.view}.png`
          || !Number.isSafeInteger(proof.bytes) || proof.bytes <= 0 || proof.bytes > 8 * 1024 * 1024
          || !/^[a-f0-9]{64}$/.test(proof.sha256)) throw new CatalogError('A proof image is invalid.');
    }
  }
  if (value.assets.filter(x => !x.derivedFrom).length !== 37 || value.assets.filter(x => x.derivedFrom).length !== 3
      || value.assets.some(x => x.derivedFrom && !ids.has(x.derivedFrom))) throw new CatalogError('The source and derivative cohorts are inconsistent.');
  return value;
}

export function inspectModelContainer(bytes, asset, lod) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 28) throw new CatalogError('Incomplete GLB.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2
      || view.getUint32(8, true) !== bytes.byteLength || view.getUint32(16, true) !== 0x4e4f534a) throw new CatalogError('Invalid GLB header.');
  const n = view.getUint32(12, true);
  if (n % 4 || n > bytes.byteLength - 28) throw new CatalogError('Invalid GLB JSON boundary.');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + n)));
  if (doc.asset?.version !== '2.0' || doc.buffers?.length !== 1 || doc.buffers[0].uri
      || doc.images?.some(x => x.uri) || doc.extensionsRequired?.length
      || doc.nodes?.filter(x => x.name === asset.rootNode).length !== 1) throw new CatalogError('The GLB leaves the self-contained model profile.');
  const bin = 20 + n;
  if (view.getUint32(bin + 4, true) !== 0x004e4942 || bin + 8 + view.getUint32(bin, true) !== bytes.byteLength) throw new CatalogError('Invalid GLB payload boundary.');
  const root = doc.nodes.find(x => x.name === asset.rootNode);
  if (root.extras?.source_asset_id !== asset.sourceAssetId || root.extras?.lod !== lod.level
      || root.extras?.installed !== false || root.extras?.production_approved !== false) throw new CatalogError('The model identity differs from its catalog entry.');
  return doc;
}
