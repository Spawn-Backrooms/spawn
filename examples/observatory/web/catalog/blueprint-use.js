// Exact-byte proposed geometry links shared by the atlas and model workshop.
import { CATALOG_SHA256, BLUEPRINT_USE_SHA256 } from './pins.js';
import { pinnedBytes, CatalogError } from './loader.js';

export async function loadBlueprintUse({ signal } = {}) {
  const bytes = await pinnedBytes(new URL('./blueprint-use.v1.json', import.meta.url), {
    sha256: BLUEPRINT_USE_SHA256, limit: 512 * 1024, mime: /^application\/json\b/i, signal,
  });
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (value.format !== 'spawn-observatory.blueprint-use/v1' || value.revision !== 'catalog-v1'
      || value.status !== 'authored-design-proposal' || value.productionApproved !== false || value.installed !== false
      || value.blueprints?.length !== 100 || value.nativeReferences?.length !== 8
      || value.sourcePins?.find(pin => pin.path === 'web/assets/catalog-v1/catalog.json')?.sha256 !== CATALOG_SHA256) {
    throw new CatalogError('The proposed model mapping has an invalid source identity.');
  }
  const ids = new Set();
  for (const item of value.blueprints) {
    if (typeof item.blueprintId !== 'string' || ids.has(item.blueprintId)
        || !/^sha256:[a-f0-9]{64}$/.test(item.definitionHash) || !/^[A-Za-z0-9_]+$/.test(item.sourceAssetId)
        || !/^[A-Za-z0-9_]+$/.test(item.stageTrackSourceAssetId) || ![3, 4, 5].includes(item.stageCount)
        || item.productionApproved !== false || item.installed !== false) throw new CatalogError('A proposed blueprint model link is invalid.');
    ids.add(item.blueprintId);
  }
  return value;
}

export function proposedGeometry(usage, node) {
  if (!usage || !node) return null;
  if (node.kind === 'blueprint') {
    const entry = usage.blueprints.find(item => `blueprint:${item.blueprintId}` === node.id);
    return entry?.definitionHash === node.definitionHash ? entry : null;
  }
  return usage.nativeReferences.find(item => `native:${item.label}` === node.id && item.roomId === node.nativeRoomId) || null;
}
