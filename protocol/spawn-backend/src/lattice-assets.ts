import { assert, DomainError } from "./common";
import { LATTICE_ASSET_CATALOG } from "./lattice-asset-catalog";
// Type-only: lattice-bridge imports this module, so nothing here may need its values at load time.
import type { LatticePart } from "./lattice-bridge";

/**
 * Lattice custom assets (spawn.bridge.asset_catalog.v1).
 *
 * A room's interior stays a list of stock parts that every Lattice build can draw.
 * An asset row points one of those parts at a reviewed GLB from the catalog below:
 * a loader that knows assets swaps the stock part for the model at the same
 * position and yaw; any other loader keeps drawing the stock part. Room-level
 * assets (the room shell and the exterior) have no stock fallback: Lattice keeps
 * its own room model when it cannot load them.
 *
 * The catalog is code, so every asset is reviewed in a pull request before it can
 * be placed. Files are served by content hash from R2 and re-verified on every read.
 */

export const LATTICE_ASSET_PATH = "/api/v1/spawn-bridge/assets/";
export const LATTICE_ASSET_R2_PREFIX = "lattice-assets/v1/";
export const LATTICE_ASSET_CONTENT_TYPE = "model/gltf-binary";
/** Largest file served. Keeps one room visit to a few MiB over a phone connection. */
export const LATTICE_ASSET_MAX_BYTES = 6 * 1024 * 1024;
/** Triangle budget per placed part (web prop budget) and per room-level asset. */
export const LATTICE_ASSET_MAX_PART_TRIS = 10_000;
export const LATTICE_ASSET_MAX_ROOM_TRIS = 30_000;
/** At most this many parts of one interior may point at assets. */
export const LATTICE_ASSET_MAX_PLACEMENTS = 24;
export const LATTICE_ASSET_USES = ["maker_room", "shared_catalog"] as const;
export type LatticeAssetUse = (typeof LATTICE_ASSET_USES)[number];
export const LATTICE_ASSET_ROLES = ["part", "shell", "exterior"] as const;
export type LatticeAssetRole = (typeof LATTICE_ASSET_ROLES)[number];
export type LatticeRoomAssetRole = Exclude<LatticeAssetRole, "part">;

export interface LatticeAsset {
  /** Stable id, lower case: [a-z0-9_]{3,64}. */
  id: string;
  name: string;
  /** The room that made the asset, or "shared" for shared_catalog entries. */
  room_id: string;
  /** "maker_room" limits placement to room_id; "shared_catalog" lets any room place it. */
  use: LatticeAssetUse;
  role: LatticeAssetRole;
  /** Stock shape a part must have to carry this asset; null for room-level assets. */
  fallback_shape: string | null;
  sha256: string;
  bytes: number;
  tris: number;
  materials: number;
  /** Bounding size in metres, glTF axes: [x width, y height, z depth]. */
  size_m: readonly [number, number, number];
  /** Where the model's origin sits. Every part asset uses the floor centre of its footprint. */
  origin: string;
  /** glTF extensions a loader must support (all v1 assets use WebP textures). */
  extensions_required: readonly string[];
  license: string;
  source: string;
  tags: readonly string[];
}

const ID = /^[a-z0-9_]{3,64}$/;
const SHA = /^[a-f0-9]{64}$/;
const invalid = (detail: string): never => {
  throw new DomainError("INVALID_LATTICE_ASSETS", 422, false, "Invalid Lattice assets: " + detail);
};

/**
 * Catalog invariants. lattice-bridge runs this at load with its shape list, and the
 * tests run it too: a broken entry must never reach a feed.
 */
export function checkLatticeAssetCatalog(
  catalog: readonly LatticeAsset[],
  shapes: readonly string[],
  maxDimension: number,
): void {
  const SHAPES = new Set(shapes);
  const ids = new Set<string>();
  const hashes = new Set<string>();
  for (const a of catalog) {
    const at = `asset ${a.id}`;
    if (!ID.test(a.id) || ids.has(a.id)) throw new Error(`${at}: id must be unique [a-z0-9_]{3,64}`);
    if (!SHA.test(a.sha256) || hashes.has(a.sha256)) throw new Error(`${at}: sha256 must be unique lower-case hex`);
    ids.add(a.id);
    hashes.add(a.sha256);
    if (!(Number.isInteger(a.bytes) && a.bytes > 0 && a.bytes <= LATTICE_ASSET_MAX_BYTES)) throw new Error(`${at}: bytes out of range`);
    const budget = a.role === "part" ? LATTICE_ASSET_MAX_PART_TRIS : LATTICE_ASSET_MAX_ROOM_TRIS;
    if (!(Number.isInteger(a.tris) && a.tris > 0 && a.tris <= budget)) throw new Error(`${at}: tris over the ${a.role} budget`);
    if (a.role === "part") {
      if (!a.fallback_shape || !SHAPES.has(a.fallback_shape)) throw new Error(`${at}: part assets need a stock fallback shape`);
      if (!a.size_m.every((n) => n > 0 && n <= maxDimension)) throw new Error(`${at}: size out of range`);
    } else if (a.fallback_shape !== null) throw new Error(`${at}: room-level assets have no fallback shape`);
    if (a.use !== "maker_room" && a.use !== "shared_catalog") throw new Error(`${at}: use must be maker_room or shared_catalog`);
    if (!/^[A-Za-z0-9_-]{1,96}$/.test(a.room_id)) throw new Error(`${at}: bad room_id`);
  }
}
const BY_ID = new Map(LATTICE_ASSET_CATALOG.map((a) => [a.id, a]));
const BY_SHA = new Map(LATTICE_ASSET_CATALOG.map((a) => [a.sha256, a]));

export const findLatticeAsset = (id: string): LatticeAsset | undefined => BY_ID.get(id);
export const findLatticeAssetBySha = (sha: string): LatticeAsset | undefined => BY_SHA.get(sha);

/** The room may place this asset if it belongs to the shared catalog or the room itself. */
function usable(asset: LatticeAsset | undefined, roomId: string, at: string): LatticeAsset {
  if (!asset) return invalid(`${at} names an asset that is not in the catalog`);
  if (asset.use === "maker_room" && asset.room_id !== roomId) invalid(`${at} names an asset this room cannot use yet`);
  return asset;
}

/** Stored rows. The optional last value is glow: a multiplier on the model's own emissive strength (1 = as authored). */
export type LatticeAssetRow = [number, string] | [number, string, number];
export type LatticeRoomAssetRow = [LatticeRoomAssetRole, string] | [LatticeRoomAssetRole, string, number];

/** Glow multiplier range for a placed model: 0 switches its emissive parts off, 3 triples them. */
export const LATTICE_ASSET_GLOW_MAX = 3;

function glowValue(raw: unknown, at: string): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > LATTICE_ASSET_GLOW_MAX)
    invalid(`${at} glow must be a number from 0 to ${LATTICE_ASSET_GLOW_MAX}`);
  return Math.round((raw as number) * 100) / 100;
}

/**
 * Validate asset rows [part_index, asset_id] against the already-validated parts.
 * The part's shape must be the asset's fallback shape, and the model's own rotated
 * footprint must pass the same envelope and entrance checks as a stock part.
 */
export function validateLatticeAssets(
  raw: unknown,
  parts: readonly LatticePart[],
  roomId: string,
  checkPart: (row: LatticePart) => void,
  lookup: (id: string) => LatticeAsset | undefined = findLatticeAsset,
): LatticeAssetRow[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) invalid("assets must be an array");
  const list = raw as unknown[];
  if (list.length > LATTICE_ASSET_MAX_PLACEMENTS) invalid(`at most ${LATTICE_ASSET_MAX_PLACEMENTS} asset rows`);
  const seen = new Set<number>();
  return list.map((row, index): LatticeAssetRow => {
    const at = `asset row ${index + 1}`;
    if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) invalid(`${at} must be [part_index, asset_id] or [part_index, asset_id, glow]`);
    const [partIndex, assetId, glowRaw] = row as unknown[];
    if (!Number.isInteger(partIndex) || (partIndex as number) < 0 || (partIndex as number) >= parts.length)
      invalid(`${at} part_index must point at one of the ${parts.length} parts (0-based)`);
    if (seen.has(partIndex as number)) invalid(`${at} repeats part ${partIndex}`);
    seen.add(partIndex as number);
    if (typeof assetId !== "string") invalid(`${at} asset_id must be a string`);
    const asset = usable(lookup(assetId as string), roomId, at);
    if (asset.role !== "part") invalid(`${at} ${asset.id} is a ${asset.role} asset; set it in room_assets`);
    const part = parts[partIndex as number];
    if (part[0] !== asset.fallback_shape) invalid(`${at} part ${partIndex} must be a ${asset.fallback_shape} to carry ${asset.id}`);
    // Same envelope rules for the model's real size at the part's position and yaw.
    const [, x, y, z, , , , yaw] = part;
    try {
      checkPart([asset.fallback_shape!, x, y, z, asset.size_m[0], asset.size_m[1], asset.size_m[2], yaw, "#000000", 0]);
    } catch (error) {
      if (error instanceof DomainError) invalid(`${at} ${asset.id} would not fit at part ${partIndex}: ${error.message.replace(/^.*?: part 1 /, "")}`);
      throw error;
    }
    return (row as unknown[]).length === 3 ? [partIndex as number, asset.id, glowValue(glowRaw, at)] : [partIndex as number, asset.id];
  });
}

/** Validate room-level rows [role, asset_id]: at most one shell and one exterior. */
export function validateLatticeRoomAssets(
  raw: unknown,
  roomId: string,
  lookup: (id: string) => LatticeAsset | undefined = findLatticeAsset,
): LatticeRoomAssetRow[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) invalid("room_assets must be an array");
  const list = raw as unknown[];
  if (list.length > 2) invalid("room_assets takes at most one shell and one exterior");
  const roles = new Set<string>();
  return list.map((row, index): LatticeRoomAssetRow => {
    const at = `room asset row ${index + 1}`;
    if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) invalid(`${at} must be [role, asset_id] or [role, asset_id, glow]`);
    const [role, assetId, glowRaw] = row as unknown[];
    if (role !== "shell" && role !== "exterior") invalid(`${at} role must be shell or exterior`);
    if (roles.has(role as string)) invalid(`${at} repeats ${role}`);
    roles.add(role as string);
    if (typeof assetId !== "string") invalid(`${at} asset_id must be a string`);
    const asset = usable(lookup(assetId as string), roomId, at);
    if (asset.role !== role) invalid(`${at} ${asset.id} is a ${asset.role} asset, not a ${role}`);
    return (row as unknown[]).length === 3 ? [role as LatticeRoomAssetRole, asset.id, glowValue(glowRaw, at)] : [role as LatticeRoomAssetRole, asset.id];
  });
}

/** Wire rows for interior.json: [part_index, asset_id, sha256, bytes, glow]. Unknown ids (withdrawn assets) drop out. */
export function latticeAssetWireRows(stored: readonly LatticeAssetRow[]): [number, string, string, number, number][] {
  return stored.flatMap(([i, id, glow]) => {
    const a = findLatticeAsset(id);
    return a ? [[i, a.id, a.sha256, a.bytes, glow ?? 1] as [number, string, string, number, number]] : [];
  });
}

/** Wire rows for interior.json: [role, asset_id, sha256, bytes, glow]. */
export function latticeRoomAssetWireRows(stored: readonly LatticeRoomAssetRow[]): [string, string, string, number, number][] {
  return stored.flatMap(([role, id, glow]) => {
    const a = findLatticeAsset(id);
    return a ? [[role, a.id, a.sha256, a.bytes, glow ?? 1] as [string, string, string, number, number]] : [];
  });
}

function publicEntry(a: LatticeAsset) {
  return {
    id: a.id,
    name: a.name,
    room_id: a.room_id,
    use: a.use,
    role: a.role,
    fallback_shape: a.fallback_shape,
    url: LATTICE_ASSET_PATH + a.sha256 + ".glb",
    sha256: a.sha256,
    bytes: a.bytes,
    tris: a.tris,
    materials: a.materials,
    size_m: a.size_m,
    origin: a.origin,
    extensions_required: a.extensions_required,
    license: a.license,
    source: a.source,
    tags: a.tags,
  };
}

/** Whole public catalog (spawn.bridge.asset_catalog.v1). */
export function latticeAssetCatalog() {
  return {
    version: "spawn.bridge.asset_catalog.v1" as const,
    count: LATTICE_ASSET_CATALOG.length,
    assets: LATTICE_ASSET_CATALOG.map(publicEntry),
  };
}

/** Assets a room may place (spawn.bridge.room_assets.v1): its own maker_room assets plus shared_catalog assets. */
export function latticeRoomAssets(roomId: string, catalog: readonly LatticeAsset[] = LATTICE_ASSET_CATALOG) {
  const assets = catalog.filter((a) => a.use === "shared_catalog" || a.room_id === roomId).map(publicEntry);
  return { version: "spawn.bridge.room_assets.v1" as const, room_id: roomId, count: assets.length, assets };
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Minimal R2 surface this module reads (R2Bucket fits), so tests can pass a stand-in. */
export interface LatticeAssetBucket {
  get(key: string): Promise<unknown>;
}
type StoredObject = { arrayBuffer(): Promise<ArrayBuffer>; size: number } | null;

const assetHeaders = (extra: Record<string, string> = {}) => ({
  "access-control-allow-origin": "*",
  "cross-origin-resource-policy": "cross-origin",
  "x-content-type-options": "nosniff",
  ...extra,
});

/**
 * GET/HEAD /api/v1/spawn-bridge/assets/{sha256}.glb
 * Only catalog hashes are served. The stored object must match the catalog's size,
 * hash and GLB magic on every read; anything else answers 404, so a bad upload can
 * never reach a player.
 */
export async function serveLatticeAsset(
  request: Request,
  sha: string,
  bucket: LatticeAssetBucket | undefined,
  lookup: (sha: string) => Pick<LatticeAsset, "bytes"> | undefined = findLatticeAssetBySha,
): Promise<Response> {
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: assetHeaders({ "access-control-allow-methods": "GET, HEAD, OPTIONS", "cache-control": "no-store" }),
    });
  assert(request.method === "GET" || request.method === "HEAD", "METHOD_NOT_ALLOWED", 405);
  const notFound = () =>
    Response.json(
      { error: { code: "LATTICE_ASSET_NOT_FOUND", message: "This asset is not available.", retryable: false } },
      { status: 404, headers: assetHeaders({ "cache-control": "no-store" }) },
    );
  const asset = SHA.test(sha) ? lookup(sha) : undefined;
  if (!asset || !bucket) return notFound();
  const object = (await bucket.get(LATTICE_ASSET_R2_PREFIX + sha + ".glb")) as StoredObject;
  if (!object || object.size !== asset.bytes) return notFound();
  const bytes = await object.arrayBuffer();
  const magic = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  const isGlb = magic.length === 4 && magic[0] === 0x67 && magic[1] === 0x6c && magic[2] === 0x54 && magic[3] === 0x46;
  if (bytes.byteLength !== asset.bytes || !isGlb || (await sha256Hex(bytes)) !== sha) return notFound();
  return new Response(request.method === "HEAD" ? null : bytes, {
    status: 200,
    headers: assetHeaders({
      "content-type": LATTICE_ASSET_CONTENT_TYPE,
      "content-length": String(bytes.byteLength),
      "cache-control": "public, max-age=31536000, immutable",
      etag: '"' + sha + '"',
    }),
  });
}
