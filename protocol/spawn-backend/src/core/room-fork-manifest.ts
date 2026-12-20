import constellation from "../../../catalogue/backroom-manifests.v1.json";
import { getDiscoveryRoom } from "../../../src/features/backrooms/discovery/catalog";
import { platformRoomSeedsV1 } from "../../../src/features/platformRooms/platformRoomSeeds.v1";
import { assert, DomainError } from "../common";
import {
  parseBackroomCatalogue,
  sha256Hex,
  type BackroomManifest,
} from "./platform-room-seed-manifest";

// Pin the approved fork release independently of the digests inside it. A
// catalogue edit that recalculates all inner digests requires a new review.
const releaseSha256 =
  "ee001fa21f41ae6e9b01fad56c776c5ef1a04e929a2d2c244411d6a40bc09fc2";
const incomplete = "FORK_DEPENDENCY_INCOMPLETE";
let approved: BackroomManifest[] | undefined;

function published(id: string) {
  if (!approved) {
    // T01 checks the complete service, ordered stage and skill dependency
    // bindings. Keep its parsed snapshot private to this isolate.
    try {
      const catalogue = parseBackroomCatalogue(constellation);
      assert(sha256Hex(catalogue) === releaseSha256, incomplete, 409);
      approved = catalogue.manifests;
    } catch {
      throw new DomainError(incomplete, 409);
    }
  }
  // Live workspace identities are absent from this public release. A public
  // catalogue selector never establishes access to a separately owned room.
  return selectForkManifest(approved, id);
}

/** A room_id is the manifest's identity; a site is only its alias. An exact
 * room_id match therefore wins over another manifest claiming the same
 * string as its site, instead of whichever manifest happens to be listed
 * first resolving a selector that names a different room. */
export function selectForkManifest(
  manifests: readonly BackroomManifest[],
  id: string,
): BackroomManifest | undefined {
  return (
    manifests.find((m) => m.room_id === id) ??
    manifests.find((m) => m.site === id)
  );
}

function definitionFor(m: BackroomManifest) {
  const definition =
    m.source_kind === "blueprint"
      ? getDiscoveryRoom(m.room_id)
      : platformRoomSeedsV1.templates.find((t) => t.name === m.room_id);
  assert(
    (definition ? sha256Hex(definition) : null) === m.definition_sha256,
    incomplete,
    409,
  );
  return definition ?? null;
}

export function resolveForkManifest(id: string): BackroomManifest | undefined {
  const m = published(id);
  if (!m) return undefined;
  definitionFor(m);
  return structuredClone(m);
}

/** Only public, inert inputs. Resolve the actual definition bytes and check
 * the entire selection again at the point of materialization. */
export function forkDependencies(m: BackroomManifest) {
  // A null/undefined selection (a missing manifest row, an absent
  // lookup result) crashed with a TypeError on m.room_id instead of
  // the typed fail-closed refusal every other substitution gets.
  assert(m !== null && typeof m === "object" && !Array.isArray(m), incomplete, 409);
  const original = published(m.room_id);
  const { manifest_sha256, ...selection } = m;
  assert(
    original &&
      original.manifest_sha256 === manifest_sha256 &&
      sha256Hex(selection) === manifest_sha256,
    incomplete,
    409,
  );
  const {
    services,
    custodian,
    native_stages,
    declared_capabilities,
    definition_sha256,
  } = original;
  return structuredClone({
    services,
    custodian,
    native_stages,
    declared_capabilities,
    definition_sha256,
    definition: definitionFor(original),
  });
}

export type ForkDependencies = ReturnType<typeof forkDependencies>;
