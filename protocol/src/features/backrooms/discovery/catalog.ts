import type { DiscoveryDefinition, DiscoveryDistrict, DiscoveryRoom } from "./catalogTypes";
export type { DiscoveryDistrict, DiscoveryRoom, DiscoveryResident } from "./catalogTypes";
import { visualDefinitions } from "./definitions/visual";
import { engineeringDefinitions } from "./definitions/engineering";
import { stageDefinitions } from "./definitions/stage";
import { evidenceDefinitions } from "./definitions/evidence";
import { learningDefinitions } from "./definitions/learning";
import { playDefinitions } from "./definitions/play";
import { foodDefinitions } from "./definitions/food";
import { placesDefinitions } from "./definitions/places";
import { sportDefinitions } from "./definitions/sport";
import { commerceDefinitions } from "./definitions/commerce";

export const discoveryDefinitionVersion = 1 as const;

// The catalogue is shared, read-only data: `readonly` is compile-time only, so
// freeze it deeply or one caller writing through a room/district (whose nested
// arrays are shared with the definition modules) rewrites it for everyone.
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const discoveryDistricts: readonly DiscoveryDistrict[] = deepFreeze([
  {
    id: "visual",
    name: "Film & visual art",
    description: "Films, images, exhibitions and graphic identity",
    topics: [
      { id: "screen", name: "Film & storyboards" },
      { id: "image", name: "Photography & archives" },
      { id: "illustration", name: "Illustration & characters" },
      { id: "gallery", name: "Exhibitions & design" },
    ],
  },
  {
    id: "stage",
    name: "Writing & music",
    description: "Fiction, songs, performance and live production",
    topics: [
      { id: "writing", name: "Fiction & dialogue" },
      { id: "recording", name: "Music & recordings" },
      { id: "stagecraft", name: "Live performance" },
    ],
  },
  {
    id: "evidence",
    name: "Research & public life",
    description: "Investigations, public records and accountable reporting",
    topics: [
      { id: "reporting", name: "News & elections" },
      { id: "records", name: "Records & provenance" },
      { id: "checking", name: "Evidence checks" },
    ],
  },
  {
    id: "learning",
    name: "Learning & reflection",
    description: "Practice, learning materials and personal reflection",
    topics: [
      { id: "study", name: "Study & explanation" },
      { id: "reflection", name: "Reflection & decisions" },
      { id: "interpretation", name: "Belief & interpretation" },
    ],
  },
  {
    id: "play",
    name: "Games & worlds",
    description: "Playable stories, shared worlds and game making",
    topics: [
      { id: "tabletop", name: "Tabletop & mysteries" },
      { id: "simulation", name: "Roleplay & simulation" },
      { id: "worldbuilding", name: "Worlds & game making" },
    ],
  },
  {
    id: "food",
    name: "Food & kitchens",
    description: "Family recipes, test kitchens and food operations",
    topics: [
      { id: "recipe", name: "Recipes & technique" },
      { id: "table", name: "Shared tables" },
      { id: "kitchen", name: "Kitchen operations" },
    ],
  },
  {
    id: "places",
    name: "Travel & places",
    description: "Getting there, discovering places and adapting a home",
    topics: [
      { id: "journeys", name: "Journeys & access" },
      { id: "local", name: "Local discovery" },
      { id: "home", name: "Home & access" },
    ],
  },
  {
    id: "sport",
    name: "Sport & clubs",
    description: "Training, venue operations and sports reporting",
    topics: [
      { id: "training", name: "Training & review" },
      { id: "venue", name: "Venues & spectators" },
      { id: "clubnews", name: "Club reporting" },
    ],
  },
  {
    id: "engineering",
    name: "Engineering & making",
    description: "Software, physical prototypes and reusable methods",
    topics: [
      { id: "software", name: "Software & interfaces" },
      { id: "hardware", name: "Hardware & fabrication" },
      { id: "methods", name: "Capabilities & reuse" },
    ],
  },
  {
    id: "commerce",
    name: "Commerce & finance",
    description: "Offers, purchases, business decisions and budgets",
    topics: [
      { id: "enterprise", name: "Offers & brands" },
      { id: "buying", name: "Buying & resale" },
      { id: "finance", name: "Finance & decisions" },
    ],
  },
]);

/** Stable public IDs for the native peers named by these proposals. Resolve each
 * against the directory visible to the visitor before offering navigation. */
// Resolve native peers from the directory authorized for the current visitor.
// A shared catalogue contains no live workspace IDs or inherited access.
// A Map cannot be frozen against set/delete/clear, and this exported
// catalogue constant is read as the atlas export's native-target list: one
// caller writing through it would register a native peer the shared
// catalogue does not carry, for every later reader in the process. The
// read-only type is the contract; enforce it at runtime too, like the
// deep-frozen districts and rooms above.
class ImmutableNativeExchangeTargets extends Map<string, string> {
  set(): this {
    throw new TypeError("nativeExchangeTargets is read-only");
  }
  delete(): boolean {
    throw new TypeError("nativeExchangeTargets is read-only");
  }
  clear(): void {
    throw new TypeError("nativeExchangeTargets is read-only");
  }
}
export const nativeExchangeTargets: ReadonlyMap<string, string> =
  new ImmutableNativeExchangeTargets();

export function resolveNativeExchangeTarget(
  id: string,
  visibleDirectory: ReadonlyMap<string, string>,
): string | undefined {
  return visibleDirectory.get(id.trim());
}

const definitions: readonly DiscoveryDefinition[] = [
  ...visualDefinitions,
  ...engineeringDefinitions,
  ...stageDefinitions,
  ...evidenceDefinitions,
  ...learningDefinitions,
  ...playDefinitions,
  ...foodDefinitions,
  ...placesDefinitions,
  ...sportDefinitions,
  ...commerceDefinitions,
];

// Build the rooms with their catalogue identities checked: a duplicated room
// id would silently shadow the earlier room in the lookup index, a duplicated
// resident id would hand two residents one role's duties, and a workflow step
// naming no resident would drop its action from every instruction.
export function buildDiscoveryRooms(
  catalogue: readonly DiscoveryDefinition[],
): readonly DiscoveryRoom[] {
  const seenRoomIds = new Set<string>();
  const rooms = catalogue.map((definition) => {
    if (seenRoomIds.has(definition.id)) {
      throw new Error(`DUPLICATE_DISCOVERY_ROOM:${definition.id}`);
    }
    seenRoomIds.add(definition.id);
    const residentIds = new Set<string>();
    for (const resident of definition.residents) {
      if (residentIds.has(resident.id)) {
        throw new Error(
          `DUPLICATE_DISCOVERY_RESIDENT:${definition.id}:${resident.id}`,
        );
      }
      residentIds.add(resident.id);
    }
    for (const step of definition.workflow) {
      if (!residentIds.has(step.roleId)) {
        throw new Error(
          `UNKNOWN_DISCOVERY_WORKFLOW_ROLE:${definition.id}:${step.id}:${step.roleId}`,
        );
      }
    }
    return {
      ...definition,
      residents: definition.residents.map((resident) => ({
        ...resident,
        // An enrolled specialist receives the exact duties assigned to their role.
        instruction: definition.workflow
          .filter((step) => step.roleId === resident.id)
          .map((step) => step.action)
          .join(" "),
      })),
    };
  });
  return deepFreeze(rooms);
}

export const discoveryRooms: readonly DiscoveryRoom[] =
  buildDiscoveryRooms(definitions);

// A Map cannot be frozen against set/delete, so lookups use a private index
// and the exported map is a copy a caller cannot use to rewrite the catalogue.
const roomById = new Map(discoveryRooms.map((room) => [room.id, room]));
export const discoveryRoomById: ReadonlyMap<string, DiscoveryRoom> = new Map(roomById);

export function getDiscoveryRoom(id: string): DiscoveryRoom | undefined {
  return roomById.get(id);
}
