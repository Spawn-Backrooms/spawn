import * as v from 'valibot';
import rawCatalogue from '../../../protocol/catalogue/backroom-manifests.v1.json' with { type: 'json' };
import {
  backroomCatalogueSchema,
  type BackroomCatalogue,
  type BackroomManifest,
} from './duty-contracts.ts';

let cachedCatalogue: BackroomCatalogue | undefined;
let cachedIndex: ReadonlyMap<string, BackroomManifest> | undefined;

export function indexBackroomManifests(
  manifests: readonly BackroomManifest[],
): ReadonlyMap<string, BackroomManifest> {
  const byId = new Map<string, BackroomManifest>();
  const sites = new Set<string>();
  for (const manifest of manifests) {
    if (byId.has(manifest.room_id)) {
      throw new Error(`DUPLICATE_BACKROOM_MANIFEST:${manifest.room_id}`);
    }
    // A site names one physical slot and is used as a selector identity
    // alongside room_id, so two manifests claiming it are ambiguous even
    // when their room IDs differ.
    if (sites.has(manifest.site)) {
      throw new Error(`DUPLICATE_BACKROOM_SITE:${manifest.site}`);
    }
    byId.set(manifest.room_id, manifest);
    sites.add(manifest.site);
  }
  return byId;
}

function cachedBackroomCatalogue(): BackroomCatalogue {
  if (!cachedCatalogue) {
    const parsed = v.parse(backroomCatalogueSchema, rawCatalogue);
    cachedIndex = indexBackroomManifests(parsed.manifests);
    cachedCatalogue = parsed;
  }
  return cachedCatalogue;
}

// The parsed catalogue is cached for the isolate's lifetime, so callers get
// copies: mutating a returned catalogue, list or manifest must not rewrite
// the manifests every later caller (and the digest check) sees.
export function loadBackroomCatalogue(): BackroomCatalogue {
  return structuredClone(cachedBackroomCatalogue());
}

export function listBackroomManifests(): readonly BackroomManifest[] {
  return structuredClone(cachedBackroomCatalogue().manifests);
}

export function getBackroomManifest(roomId: string): BackroomManifest {
  cachedBackroomCatalogue();
  // A padded spelling names the same room (manifest room ids carry no
  // leading/trailing space of their own, internal spaces included).
  const manifest = cachedIndex?.get(roomId.trim());
  if (!manifest) {
    throw new Error(`BACKROOM_MANIFEST_NOT_FOUND:${roomId}`);
  }
  return structuredClone(manifest);
}
