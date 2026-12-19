import * as v from 'valibot';
import rawCatalogue from '../../../protocol/catalogue/backroom-manifests.v1.json' with { type: 'json' };
import {
  backroomCatalogueSchema,
  type BackroomCatalogue,
  type BackroomManifest,
} from './duty-contracts.ts';

// The parsed catalogue is cached for the process and handed out by
// reference, so freeze it deeply before caching: a caller mutating a
// returned manifest (or the manifests array) would otherwise poison every
// later load/get in the process, changing the published bytes the manifest
// digest is verified against. Callers that need a variant clone first, as
// the digest-mismatch test already does.
function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

let cachedCatalogue: BackroomCatalogue | undefined;
let cachedIndex: ReadonlyMap<string, BackroomManifest> | undefined;

function cachedBackroomCatalogue(): BackroomCatalogue {
  if (!cachedCatalogue) {
    const parsed = v.parse(backroomCatalogueSchema, rawCatalogue);
    const byId = new Map<string, BackroomManifest>();
    for (const manifest of parsed.manifests) {
      if (byId.has(manifest.room_id)) {
        throw new Error(`DUPLICATE_BACKROOM_MANIFEST:${manifest.room_id}`);
      }
      byId.set(manifest.room_id, manifest);
    }
    cachedCatalogue = freezeDeep(parsed);
    cachedIndex = byId;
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
  const manifest = cachedIndex?.get(roomId);
  if (!manifest) {
    throw new Error(`BACKROOM_MANIFEST_NOT_FOUND:${roomId}`);
  }
  return structuredClone(manifest);
}
