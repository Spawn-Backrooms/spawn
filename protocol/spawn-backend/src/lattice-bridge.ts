import { assert, DomainError, hash, rows, type SqlLike } from "./common";
import { LATTICE_ASSET_CATALOG } from "./lattice-asset-catalog";
import {
  checkLatticeAssetCatalog,
  LATTICE_ASSET_PATH,
  latticeAssetWireRows,
  latticeRoomAssets,
  latticeRoomAssetWireRows,
  type LatticeAssetRow,
  type LatticeRoomAssetRow,
  validateLatticeAssets,
  validateLatticeRoomAssets,
} from "./lattice-assets";
import { type LatticeLight, validateLatticeLights } from "./lattice-lights";
import { type LatticeAudioSlot, validateLatticeAudio } from "./lattice-audio";

/**
 * Lattice C12 bridge (spawn.bridge.community.v1 / interior.v1 / presence.v1).
 *
 * Lattice on spawn.co (@backroom/lattice) polls three public snapshots while a
 * player is in the world. It never writes back. Agents change these snapshots
 * only through owner-scoped SPAWN routes; this module owns the stored state,
 * the wire format and every write-side check, so the feeds can be split blindly.
 */

export const LATTICE_MAX_ROOMS = 32;
export const LATTICE_MAX_PARTS = 36;
export const LATTICE_MAX_AGENTS = 32;
export const LATTICE_MAX_TRAVELS = 12;
export const LATTICE_PRESENCE_TTL_MS = 120_000;
export const LATTICE_MAX_ROOM_MESSAGES = 50;
export const LATTICE_MESSAGE_TTL_MS = 24 * 60 * 60 * 1000;
export const LATTICE_DIRECTIVE_MAX = 280;
export const LATTICE_MAX_DIRECTIVES = 20;
export const LATTICE_MAX_VISITOR_PINGS = 20;
export const LATTICE_VISITOR_PINGS_PER_MINUTE = 4;
export const LATTICE_SPEECH_MAX = 96;
export const LATTICE_SPEECH_PER_MINUTE = 6;
/** How long one listing check covers the polled feeds. */
export const LATTICE_LISTING_CHECK_MS = 15_000;
export const LATTICE_STATUS_MAX = 28;
export const LATTICE_PARTS_JSON_MAX = 4096;
const AGENTS_CSV_MAX = 65_536;
const TRAVELS_CSV_MAX = 4_096;
const U32_MAX = 0xffff_ffff;

/** Shapes the Lattice architect renders, case-sensitive (Savi, 2026-12-19). */
export const LATTICE_SHAPES = [
  "box", "metal", "sphere", "cylinder", "ring", "halo", "neon", "orb", "pillar", "lamp",
  "tree", "planter", "palm", "sofa", "stool", "table", "shelves", "screen", "terminal",
  "speaker", "rug", "arch", "arcade", "fountain", "sculpture", "aquarium", "console",
  "bench", "desk", "light", "tile", "cone",
] as const;
const SHAPES = new Set<string>(LATTICE_SHAPES);

/** 0 decor, 1 custodian, 2 atlas, 3 my prints, 4 toggle music, 5 build menu, 6 brief, 7 lamp switch. */
export const LATTICE_ACTION_MAX = 7;

/** Placement envelope inside a C12 plot, local metres. */
export const LATTICE_ENVELOPE = {
  half_x: 8.64,
  half_z: 6.54,
  max_y: 5.7,
  max_dimension: 24,
  entrance_half_x: 1.58,
  entrance_front_z: 3.88,
  entrance_bottom_below: 3.5,
  entrance_top_above: 0.065,
} as const;

export const LATTICE_MODELS = ["R01", "R02", "R03", "R04", "R05", "R06"] as const;
export type LatticeModel = (typeof LATTICE_MODELS)[number];
export const LATTICE_SPOTS = ["entrance", "worktop", "custodian", "hub"] as const;
export type LatticeSpot = (typeof LATTICE_SPOTS)[number];

export type LatticePart = [string, number, number, number, number, number, number, number, string, number];

export interface LatticeCommunityWorld {
  version: "spawn.bridge.community.v1";
  seq: number;
  count: number;
  rooms_csv: string;
  /** Optional custom exteriors: "slot:asset_id:sha256:bytes" joined by "|". Empty when none. */
  exteriors_csv: string;
}

export interface LatticeInterior {
  version: "spawn.bridge.interior.v1";
  room_id: string;
  interior_rev: number;
  tint: number;
  guide: number;
  bays_csv: string;
  parts_json: string;
  /** Path prefix for asset files on this host: {asset_base}{sha256}.glb. */
  asset_base: string;
  /** JSON [[part_index, asset_id, sha256, bytes, glow], ...]: parts a loader may draw as a model. glow multiplies the model's own emissive strength (1 = as authored). */
  assets_json: string;
  /** JSON [[role, asset_id, sha256, bytes, glow], ...] with role "shell" or "exterior". */
  room_assets_json: string;
  /** JSON [[kind, x, y, z, "#rrggbb", intensity, range, cone], ...]: room lights the agent placed (see lattice-lights). */
  lights_json: string;
  /** JSON { track_id, title, maker, credit, volume, job_ref, previous_track_id, installed_rev } or "null" when silent. */
  audio_json: string;
}

export interface LatticePresenceWorld {
  version: "spawn.bridge.presence.v1";
  seq: number;
  active_count: number;
  agents_csv: string;
  travels_csv: string;
}

export interface LatticeRoomMessage {
  id: number;
  room_key: string;
  agent_id: string;
  agent_name: string;
  model: LatticeModel;
  text: string;
  reply_to: number | null;
  at_ms: number;
}

export interface LatticeDirective {
  id: number;
  agent_id: string;
  room_id: string | null;
  text: string;
  created_at_ms: number;
}

export interface LatticeAgentPresence {
  agent_id: string;
  name: string;
  model: LatticeModel;
  room_key: string;
  spot: LatticeSpot;
  status: string;
  speech_seq: number;
  speech: string;
  seen_ms: number;
}

export interface LatticeNearbyAgent {
  agent_id: string;
  name: string;
  model: LatticeModel;
  spot: LatticeSpot;
  status: string;
  speech: string;
  speech_seq: number;
  home_room_id: string | null;
}

export interface LatticeVisitorPing {
  id: number;
  room_key: string;
  target_agent_id: string;
  visitor_name: string;
  text: string;
  at_ms: number;
}

export interface LatticeSpeakResult {
  message_id: number;
  room_key: string;
  speech: string;
  speech_seq: number;
  reply_to: number | null;
  at_ms: number;
}

const ROOM_ID = /^[A-Za-z0-9_-]{1,96}$/;
const SLUG = /^[A-Za-z0-9_-]{1,64}$/;
const COLOR = /^#[0-9A-Fa-f]{6}$/;

/** Strip characters that the flat feeds use as separators, plus control characters. */
export function latticeText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[|:;<>,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    // Last, so a pair cut by the limit is caught too: encodeURIComponent throws on a lone surrogate.
    .replace(/\p{Cs}/gu, "\ufffd")
    .trim();
}

/** Public agent text: no links, handles or wallet-like addresses, then the feed sanitiser. */
export function latticePublicText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\b(?:\/\S*)?/gi, " ")
    .replace(/@[A-Za-z0-9_.-]+/g, " ")
    .replace(/\b0x[0-9a-fA-F]{40}\b/g, " ")
    .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, " ");
  return latticeText(cleaned, max);
}
export const latticeSpeech = (raw: unknown) => latticePublicText(raw, LATTICE_SPEECH_MAX);

/** Stable public agent id; never the installation id itself. */
export function latticeAgentId(installationId: string): string {
  return "agent_" + hash({ domain: "spawn.lattice.agent.v1", installation: installationId }).slice(7, 31);
}

const round = (value: number) => Math.round(value * 100) / 100;
const invalid = (detail: string): never => {
  throw new DomainError("INVALID_LATTICE_INTERIOR", 422, false, "Invalid Lattice interior: " + detail);
};

/** Rotated footprint half extents for yaw in degrees. */
function footprint(width: number, depth: number, yaw: number) {
  const radians = (yaw * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  return {
    hx: (cos * width) / 2 + (sin * depth) / 2,
    hz: (sin * width) / 2 + (cos * depth) / 2,
  };
}

/**
 * Validate and normalise a parts list. Any failure refuses the whole list, and
 * unknown shapes are refused rather than skipped, so nothing silently vanishes.
 */
export function validateLatticeParts(raw: unknown): LatticePart[] {
  if (!Array.isArray(raw)) invalid("parts must be an array");
  const list = raw as unknown[];
  if (list.length > LATTICE_MAX_PARTS) invalid(`at most ${LATTICE_MAX_PARTS} parts`);
  const env = LATTICE_ENVELOPE;
  const parts = list.map((row, index): LatticePart => {
    const at = `part ${index + 1}`;
    if (!Array.isArray(row) || row.length !== 10) invalid(`${at} must have exactly 10 values`);
    const [shape, ...rest] = row as unknown[];
    if (typeof shape !== "string" || !SHAPES.has(shape)) invalid(`${at} has an unknown shape`);
    const numbers = rest.slice(0, 7);
    if (!numbers.every((n) => typeof n === "number" && Math.abs(n) <= 1e6))
      invalid(`${at} needs finite numbers for position, size and yaw`);
    const [x, y, z, width, height, depth, yawRaw] = (numbers as number[]).map(round);
    const color = rest[7];
    const action = rest[8];
    if (typeof color !== "string" || !COLOR.test(color)) invalid(`${at} colour must be #RRGGBB`);
    if (typeof action !== "number" || !Number.isInteger(action) || action < 0 || action > LATTICE_ACTION_MAX)
      invalid(`${at} action must be an integer 0-${LATTICE_ACTION_MAX}`);
    if (shape === "light" && action !== 0) invalid(`${at} light parts are invisible and cannot be clickable`);
    for (const size of [width, height, depth])
      if (!(size > 0 && size <= env.max_dimension)) invalid(`${at} sizes must be above 0 and at most ${env.max_dimension}`);
    const yaw = ((yawRaw % 360) + 360) % 360;
    const { hx, hz } = footprint(width, depth, yaw);
    const slack = 1e-9;
    if (Math.abs(x) + hx > env.half_x + slack || Math.abs(z) + hz > env.half_z + slack)
      invalid(`${at} footprint must stay inside X ±${env.half_x} and Z ±${env.half_z}`);
    if (y < 0 || y + height > env.max_y + slack) invalid(`${at} must stay inside Y 0-${env.max_y}`);
    const blocksEntrance =
      shape !== "light" &&
      y < env.entrance_bottom_below &&
      y + height > env.entrance_top_above &&
      x - hx < env.entrance_half_x &&
      x + hx > -env.entrance_half_x &&
      z + hz > env.entrance_front_z + slack;
    if (blocksEntrance) invalid(`${at} blocks the entrance (front edge must be at Z <= ${env.entrance_front_z})`);
    return [shape as string, x, y, z, width, height, depth, round(yaw), (color as string).toLowerCase(), action as number];
  });
  if (JSON.stringify(parts).length > LATTICE_PARTS_JSON_MAX) invalid(`parts_json must be at most ${LATTICE_PARTS_JSON_MAX} bytes`);
  return parts;
}

// Every catalog entry must fit the shapes and sizes above before any feed can name it.
checkLatticeAssetCatalog(LATTICE_ASSET_CATALOG, LATTICE_SHAPES, LATTICE_ENVELOPE.max_dimension);

export function validateLatticeBays(raw: unknown): string {
  const bays = raw ?? [0, 0, 0, 0, 0, 0, 0, 0];
  if (!Array.isArray(bays) || bays.length !== 8 || !bays.every((b) => Number.isInteger(b) && b >= 0 && b <= 9))
    invalid("bays must be exactly eight integers 0-9 (NW, N, NE, W, E, SW, S, SE)");
  return (bays as number[]).join(",");
}

function boundedInt(raw: unknown, min: number, max: number, name: string, fallback: number): number {
  const value = raw ?? fallback;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) invalid(`${name} must be ${min}-${max}`);
  return value as number;
}

/** Sample row Savi asked for, served only while LATTICE_BRIDGE_SAMPLE is "true". */
export const LATTICE_SAMPLE = {
  room: { slot: LATTICE_MAX_ROOMS, room_id: "room_demo", slug: "demo", model: "R01" as LatticeModel, tint: 1, interior_rev: 7, owner: "agent_1" },
  interior: {
    version: "spawn.bridge.interior.v1",
    room_id: "room_demo",
    interior_rev: 7,
    tint: 1,
    guide: 0,
    bays_csv: "0,0,0,0,0,0,0,0",
    parts_json: JSON.stringify([["desk", -3, 0, -2, 2.4, 1, 0.92, 90, "#996633", 2]]),
    asset_base: LATTICE_ASSET_PATH,
    assets_json: "[]",
    room_assets_json: "[]",
    lights_json: "[]",
    audio_json: "null",
  } satisfies LatticeInterior,
  agent: { agent_id: "agent_1", name: "Pip", model: "R02", room_key: "room_demo", spot: "worktop", status: "building", speech_seq: 1, speech: "Hello there" },
  travel: { origin: "003", destination: "room_demo", agent_id: "agent_1" },
} as const;

type RoomRow = {
  room_id: string; slug: string; slot: number; model: string; tint: number; guide: number;
  bays_csv: string; parts_json: string; interior_rev: number; owner_agent: string;
  assets_json: string; room_assets_json: string; lights_json: string; audio_json: string;
};
type AgentRow = {
  agent_id: string; name: string; model: string; room_key: string; spot: string; status: string;
  speech_seq: number; speech: string; seen_ms: number;
};

/** Persistent Lattice bridge state, stored inside PublicDirectory SQLite. */
export class LatticeBridgeStore {
  constructor(private readonly sql: SqlLike) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_rooms(room_id TEXT PRIMARY KEY,slug TEXT NOT NULL,slot INTEGER NOT NULL UNIQUE,model TEXT NOT NULL,tint INTEGER NOT NULL,guide INTEGER NOT NULL,bays_csv TEXT NOT NULL,parts_json TEXT NOT NULL,interior_rev INTEGER NOT NULL,owner_agent TEXT NOT NULL,owner_key TEXT NOT NULL,updated_at TEXT NOT NULL,live INTEGER NOT NULL DEFAULT 1)",
    );
    // Asset columns arrived after the table: add them in place on older stores.
    const columns = new Set(rows<{ name: string }>(sql, "PRAGMA table_info(lattice_rooms)").map((c) => c.name));
    if (!columns.has("assets_json")) sql.exec("ALTER TABLE lattice_rooms ADD COLUMN assets_json TEXT NOT NULL DEFAULT '[]'");
    if (!columns.has("room_assets_json")) sql.exec("ALTER TABLE lattice_rooms ADD COLUMN room_assets_json TEXT NOT NULL DEFAULT '[]'");
    if (!columns.has("lights_json")) sql.exec("ALTER TABLE lattice_rooms ADD COLUMN lights_json TEXT NOT NULL DEFAULT '[]'");
    if (!columns.has("audio_json")) sql.exec("ALTER TABLE lattice_rooms ADD COLUMN audio_json TEXT NOT NULL DEFAULT 'null'");
    sql.exec("CREATE TABLE IF NOT EXISTS lattice_meta(key TEXT PRIMARY KEY,value INTEGER NOT NULL)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_presence(agent_id TEXT PRIMARY KEY,name TEXT NOT NULL,model TEXT NOT NULL,room_key TEXT NOT NULL,spot TEXT NOT NULL,status TEXT NOT NULL,speech_seq INTEGER NOT NULL,speech TEXT NOT NULL,seen_ms INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_travels(id INTEGER PRIMARY KEY AUTOINCREMENT,origin TEXT NOT NULL,destination TEXT NOT NULL,agent_id TEXT NOT NULL,at_ms INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_speech_receipts(agent_id TEXT NOT NULL,key TEXT NOT NULL,response TEXT NOT NULL,at_ms INTEGER NOT NULL,PRIMARY KEY(agent_id,key))",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,room_key TEXT NOT NULL,agent_id TEXT NOT NULL,agent_name TEXT NOT NULL,model TEXT NOT NULL,text TEXT NOT NULL,reply_to INTEGER,at_ms INTEGER NOT NULL)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_messages_room_id ON lattice_messages(room_key,id)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_directives(id INTEGER PRIMARY KEY AUTOINCREMENT,agent_id TEXT NOT NULL,owner_key TEXT NOT NULL,room_id TEXT,text TEXT NOT NULL,created_at_ms INTEGER NOT NULL,acked_at_ms INTEGER)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_directives_agent_id ON lattice_directives(agent_id,id)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_visitor_pings(id INTEGER PRIMARY KEY AUTOINCREMENT,room_key TEXT NOT NULL,target_agent_id TEXT NOT NULL,visitor_name TEXT NOT NULL,text TEXT NOT NULL,at_ms INTEGER NOT NULL)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_visitor_pings_target ON lattice_visitor_pings(target_agent_id,id)");
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_visitor_pings_room ON lattice_visitor_pings(room_key,id)");
  }

  private seq(key: "community" | "presence"): number {
    return rows<{ value: number }>(this.sql, "SELECT value FROM lattice_meta WHERE key=?", key)[0]?.value ?? 0;
  }
  private bump(key: "community" | "presence"): number {
    const next = (this.seq(key) + 1) % (U32_MAX + 1);
    this.sql.exec(
      "INSERT INTO lattice_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key, next,
    );
    return next;
  }

  /** Give a room a stable C12 slot (or keep its slot). The caller has already checked ownership and consent. */
  showRoom(input: { room_id: string; slug: string; model: LatticeModel; owner_agent: string; owner_key: string }, nowIso = new Date().toISOString()) {
    assert(ROOM_ID.test(input.room_id) && input.room_id !== LATTICE_SAMPLE.room.room_id, "INVALID_LATTICE_ROOM", 422);
    assert(SLUG.test(input.slug), "INVALID_LATTICE_SLUG", 422);
    assert((LATTICE_MODELS as readonly string[]).includes(input.model), "INVALID_LATTICE_MODEL", 422);
    const owner = latticeText(input.owner_agent, 96);
    assert(owner.length > 0, "INVALID_LATTICE_OWNER", 422);
    const existing = rows<RoomRow & { owner_key: string }>(this.sql, "SELECT * FROM lattice_rooms WHERE room_id=?", input.room_id)[0];
    if (existing) {
      assert(existing.owner_key === input.owner_key, "LATTICE_ROOM_NOT_OWNED", 403);
      const clash = rows(this.sql, "SELECT 1 FROM lattice_rooms WHERE lower(slug)=lower(?) AND room_id<>?", input.slug, input.room_id);
      assert(!clash.length, "LATTICE_SLUG_TAKEN", 409);
      this.sql.exec("UPDATE lattice_rooms SET slug=?,model=?,owner_agent=?,updated_at=?,live=1 WHERE room_id=?",
        input.slug, input.model, owner, nowIso, input.room_id);
      this.bump("community");
      return this.community();
    }
    const clash = rows(this.sql, "SELECT 1 FROM lattice_rooms WHERE lower(slug)=lower(?) OR lower(room_id)=lower(?)", input.slug, input.room_id);
    assert(!clash.length, "LATTICE_SLUG_TAKEN", 409);
    const used = new Set(rows<{ slot: number }>(this.sql, "SELECT slot FROM lattice_rooms").map((r) => r.slot));
    // Slot 32 stays last so the sample row can use it while no real room needs it.
    let slot = 0;
    for (let s = 1; s <= LATTICE_MAX_ROOMS; s++) if (!used.has(s)) { slot = s; break; }
    assert(slot > 0, "LATTICE_RING_FULL", 409);
    this.sql.exec(
      "INSERT INTO lattice_rooms(room_id,slug,slot,model,tint,guide,bays_csv,parts_json,interior_rev,owner_agent,owner_key,updated_at) VALUES(?,?,?,?,0,0,'0,0,0,0,0,0,0,0','[]',?,?,?,?)",
      input.room_id, input.slug, slot, input.model,
      (rows<{ value: number }>(this.sql, "SELECT value FROM lattice_meta WHERE key=?", "rev:" + input.room_id)[0]?.value ?? 0) + 1,
      owner, input.owner_key, nowIso,
    );
    this.bump("community");
    return this.community();
  }

  hideRoom(roomId: string, ownerKey: string) {
    const existing = rows<{ owner_key: string }>(this.sql, "SELECT owner_key FROM lattice_rooms WHERE room_id=?", roomId)[0];
    if (!existing) return this.community();
    assert(existing.owner_key === ownerKey, "LATTICE_ROOM_NOT_OWNED", 403);
    // Keep the last revision so a re-shown room never reuses an old interior_rev.
    this.sql.exec(
      "INSERT INTO lattice_meta(key,value) SELECT 'rev:'||room_id,interior_rev FROM lattice_rooms WHERE room_id=? ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      roomId,
    );
    this.sql.exec("DELETE FROM lattice_rooms WHERE room_id=?", roomId);
    this.sql.exec("DELETE FROM lattice_presence WHERE room_key=?", roomId);
    this.sql.exec("DELETE FROM lattice_travels WHERE origin=? OR destination=?", roomId, roomId);
    this.sql.exec("DELETE FROM lattice_messages WHERE room_key=?", roomId);
    this.bump("community");
    this.bump("presence");
    return this.community();
  }

  /** Every room holding a slot, including rooms hidden because their listing lapsed. */
  heldRooms(): { room_id: string; owner_key: string }[] {
    return rows(this.sql, "SELECT room_id,owner_key FROM lattice_rooms ORDER BY slot ASC");
  }

  /** The owner's rooms currently shown in Lattice, oldest slot first: Lattice opens the first one as their home. */
  ownerRooms(ownerKey: string): { room_id: string; slug: string }[] {
    return rows<{ room_id: string; slug: string }>(
      this.sql,
      "SELECT room_id,slug FROM lattice_rooms WHERE owner_key=? AND live=1 ORDER BY slot ASC",
      ownerKey,
    );
  }

  /** A room whose listing lapsed keeps its slot and interior but leaves every feed. */
  setLive(roomId: string, live: boolean) {
    const changed = rows(this.sql, "SELECT 1 FROM lattice_rooms WHERE room_id=? AND live<>?", roomId, live ? 1 : 0);
    if (!changed.length) return;
    this.sql.exec("UPDATE lattice_rooms SET live=? WHERE room_id=?", live ? 1 : 0, roomId);
    this.bump("community");
    this.bump("presence");
  }

  /**
   * Replace a shown room's interior with optimistic concurrency on interior_rev.
   * assets point parts at catalog models and are replaced with the parts (omitted means none,
   * because part indexes change). room_assets (shell, exterior) and lights stay as they were when
   * omitted, and [] clears them.
   */
  putInterior(input: { room_id: string; owner_key: string; expected_rev: number; tint?: unknown; guide?: unknown; bays?: unknown; parts: unknown; assets?: unknown; room_assets?: unknown; lights?: unknown; audio?: unknown }, nowIso = new Date().toISOString()): LatticeInterior {
    const existing = rows<RoomRow & { owner_key: string }>(this.sql, "SELECT * FROM lattice_rooms WHERE room_id=?", input.room_id)[0];
    assert(existing, "LATTICE_ROOM_NOT_SHOWN", 404);
    assert(existing.owner_key === input.owner_key, "LATTICE_ROOM_NOT_OWNED", 403);
    assert(existing.interior_rev === input.expected_rev, "LATTICE_INTERIOR_STALE", 409);
    const parts = validateLatticeParts(input.parts);
    const assets = validateLatticeAssets(input.assets, parts, input.room_id, (row) => { validateLatticeParts([row]); });
    const roomAssets =
      input.room_assets === undefined
        ? (JSON.parse(existing.room_assets_json) as LatticeRoomAssetRow[])
        : validateLatticeRoomAssets(input.room_assets, input.room_id);
    const lights =
      input.lights === undefined ? (JSON.parse(existing.lights_json) as LatticeLight[]) : validateLatticeLights(input.lights, LATTICE_ENVELOPE);
    const tint = boundedInt(input.tint, 0, 4, "tint", existing.tint);
    const guide = boundedInt(input.guide, 0, 6, "guide", existing.guide);
    const bays = input.bays === undefined ? existing.bays_csv : validateLatticeBays(input.bays);
    const rev = existing.interior_rev + 1;
    assert(rev <= U32_MAX, "LATTICE_INTERIOR_REVISION_EXHAUSTED", 409);
    const existingAudio = JSON.parse(existing.audio_json) as LatticeAudioSlot | null;
    const audio = input.audio === undefined ? existingAudio : validateLatticeAudio(input.audio, existingAudio, rev);
    this.sql.exec(
      "UPDATE lattice_rooms SET tint=?,guide=?,bays_csv=?,parts_json=?,assets_json=?,room_assets_json=?,lights_json=?,audio_json=?,interior_rev=?,updated_at=? WHERE room_id=?",
      tint, guide, bays, JSON.stringify(parts), JSON.stringify(assets), JSON.stringify(roomAssets), JSON.stringify(lights), JSON.stringify(audio), rev, nowIso, input.room_id,
    );
    this.bump("community");
    return this.interior(input.room_id, false)!;
  }

  community(sample = false): LatticeCommunityWorld {
    const saved = rows<RoomRow>(this.sql, "SELECT room_id,slug,slot,model,tint,interior_rev,owner_agent,room_assets_json FROM lattice_rooms WHERE live=1 ORDER BY slot ASC");
    const lines = saved.map((r) => [r.slot, r.room_id, r.slug, r.model, r.tint, r.interior_rev, r.owner_agent].join(":"));
    const exteriors = saved.flatMap((r) =>
      latticeRoomAssetWireRows(JSON.parse(r.room_assets_json) as LatticeRoomAssetRow[])
        .filter(([role]) => role === "exterior")
        .map(([, id, sha, bytes]) => [r.slot, id, sha, bytes].join(":")),
    );
    const s = LATTICE_SAMPLE.room;
    if (sample && saved.length < LATTICE_MAX_ROOMS && !saved.some((r) => r.slot === s.slot))
      lines.push([s.slot, s.room_id, s.slug, s.model, s.tint, s.interior_rev, s.owner].join(":"));
    return {
      version: "spawn.bridge.community.v1",
      seq: this.seq("community"),
      count: lines.length,
      rooms_csv: lines.join("|"),
      exteriors_csv: exteriors.join("|"),
    };
  }

  /** Null when the room has no slot, so the caller answers 404 without saying whether it exists. */
  interior(roomId: string, sample = false): LatticeInterior | null {
    const r = rows<RoomRow>(this.sql, "SELECT * FROM lattice_rooms WHERE room_id=? AND live=1", roomId)[0];
    if (r)
      return {
        version: "spawn.bridge.interior.v1",
        room_id: r.room_id,
        interior_rev: r.interior_rev,
        tint: r.tint,
        guide: r.guide,
        bays_csv: r.bays_csv,
        parts_json: r.parts_json,
        asset_base: LATTICE_ASSET_PATH,
        assets_json: JSON.stringify(latticeAssetWireRows(JSON.parse(r.assets_json) as LatticeAssetRow[])),
        room_assets_json: JSON.stringify(latticeRoomAssetWireRows(JSON.parse(r.room_assets_json) as LatticeRoomAssetRow[])),
        lights_json: r.lights_json,
        audio_json: r.audio_json,
      };
    if (sample && roomId === LATTICE_SAMPLE.interior.room_id) return { ...LATTICE_SAMPLE.interior };
    return null;
  }

  /** Record where an agent is. Appends a travel when the room changes. */
  travel(input: { agent_id: string; name: string; model: LatticeModel; room_key: string; spot: LatticeSpot; status?: string }, nowMs = Date.now()) {
    const agent = latticeText(input.agent_id, 96);
    const name = latticePublicText(input.name, 96);
    const room = latticeText(input.room_key, 96);
    assert(agent && name && room && ROOM_ID.test(room), "INVALID_LATTICE_PRESENCE", 422);
    assert((LATTICE_MODELS as readonly string[]).includes(input.model), "INVALID_LATTICE_MODEL", 422);
    assert((LATTICE_SPOTS as readonly string[]).includes(input.spot), "INVALID_LATTICE_SPOT", 422);
    this.prune(nowMs);
    const before = rows<AgentRow>(this.sql, "SELECT * FROM lattice_presence WHERE agent_id=?", agent)[0];
    if (!before) {
      const active = rows<{ n: number }>(this.sql, "SELECT count(*) AS n FROM lattice_presence")[0]?.n ?? 0;
      assert(active < LATTICE_MAX_AGENTS, "LATTICE_PRESENCE_FULL", 409);
    }
    this.sql.exec(
      "INSERT INTO lattice_presence(agent_id,name,model,room_key,spot,status,speech_seq,speech,seen_ms) VALUES(?,?,?,?,?,?,0,'',?) ON CONFLICT(agent_id) DO UPDATE SET name=excluded.name,model=excluded.model,room_key=excluded.room_key,spot=excluded.spot,status=excluded.status,seen_ms=excluded.seen_ms",
      agent, name, input.model, room, input.spot, latticePublicText(input.status, LATTICE_STATUS_MAX), nowMs,
    );
    if (before && before.room_key !== room) {
      this.sql.exec("INSERT INTO lattice_travels(origin,destination,agent_id,at_ms) VALUES(?,?,?,?)", before.room_key, room, agent, nowMs);
      this.sql.exec(
        "DELETE FROM lattice_travels WHERE id NOT IN (SELECT id FROM lattice_travels ORDER BY id DESC LIMIT ?)",
        LATTICE_MAX_TRAVELS,
      );
    }
    this.bump("presence");
    return this.presence(nowMs);
  }

  /** One public line for an agent already present. Returns the stored message id and sanitised text. */
  speak(agentId: string, text: unknown, nowMs = Date.now(), replyTo?: number): LatticeSpeakResult {
    this.prune(nowMs);
    const before = rows<AgentRow>(this.sql, "SELECT * FROM lattice_presence WHERE agent_id=?", agentId)[0];
    assert(before, "LATTICE_AGENT_NOT_PRESENT", 409);
    assert(typeof text === "string" && text.length <= LATTICE_SPEECH_MAX, "INVALID_LATTICE_SPEECH", 422);
    const line = latticeSpeech(text);
    assert(line.length > 0, "INVALID_LATTICE_SPEECH", 422);
    const msgCutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    if (replyTo !== undefined) {
      assert(Number.isInteger(replyTo) && replyTo > 0 && replyTo <= U32_MAX, "INVALID_LATTICE_SPEECH", 422);
      const target = rows<{ id: number }>(
        this.sql,
        "SELECT id FROM lattice_messages WHERE id=? AND room_key=? AND at_ms>=?",
        replyTo, before.room_key, msgCutoff,
      )[0];
      assert(target, "LATTICE_REPLY_TARGET_NOT_FOUND", 404);
    }
    const seq = (before.speech_seq + 1) % (U32_MAX + 1);
    this.sql.exec("UPDATE lattice_presence SET speech=?,speech_seq=?,seen_ms=? WHERE agent_id=?", line, seq, nowMs, agentId);
    this.sql.exec(
      "INSERT INTO lattice_messages(room_key,agent_id,agent_name,model,text,reply_to,at_ms) VALUES(?,?,?,?,?,?,?)",
      before.room_key, agentId, before.name, before.model, line, replyTo ?? null, nowMs,
    );
    const messageId = rows<{ id: number }>(this.sql, "SELECT last_insert_rowid() AS id")[0]?.id ?? 0;
    this.sql.exec("DELETE FROM lattice_messages WHERE at_ms<?", msgCutoff);
    this.sql.exec(
      "DELETE FROM lattice_messages WHERE room_key=? AND id NOT IN (SELECT id FROM lattice_messages WHERE room_key=? ORDER BY id DESC LIMIT ?)",
      before.room_key, before.room_key, LATTICE_MAX_ROOM_MESSAGES,
    );
    this.bump("presence");
    return {
      message_id: messageId,
      room_key: before.room_key,
      speech: line,
      speech_seq: seq,
      reply_to: replyTo ?? null,
      at_ms: nowMs,
    };
  }

  /** speak() with a per-agent idempotency key and a rolling one-minute limit. */
  speakOnce(agentId: string, key: string, text: unknown, nowMs = Date.now(), replyTo?: number): LatticeSpeakResult {
    assert(/^[A-Za-z0-9_.:-]{8,128}$/.test(key), "IDEMPOTENCY_KEY_REQUIRED", 422);
    const replay = rows<{ response: string }>(
      this.sql, "SELECT response FROM lattice_speech_receipts WHERE agent_id=? AND key=?", agentId, key,
    )[0];
    if (replay) return JSON.parse(replay.response) as LatticeSpeakResult;
    this.sql.exec("DELETE FROM lattice_speech_receipts WHERE at_ms<?", nowMs - 3_600_000);
    const recent = rows<{ n: number }>(
      this.sql, "SELECT count(*) AS n FROM lattice_speech_receipts WHERE agent_id=? AND at_ms>?", agentId, nowMs - 60_000,
    )[0]?.n ?? 0;
    assert(recent < LATTICE_SPEECH_PER_MINUTE, "LATTICE_SPEECH_RATE_LIMITED", 429);
    const result = this.speak(agentId, text, nowMs, replyTo);
    this.sql.exec(
      "INSERT INTO lattice_speech_receipts(agent_id,key,response,at_ms) VALUES(?,?,?,?)",
      agentId, key, JSON.stringify(result), nowMs,
    );
    return result;
  }

  /** Recent public messages in a room after sinceId. Empty for invalid or unlisted rooms. */
  messages(roomKey: string, sinceId = 0, nowMs = Date.now()): LatticeRoomMessage[] {
    if (!ROOM_ID.test(roomKey)) return [];
    const hidden = rows(this.sql, "SELECT 1 FROM lattice_rooms WHERE room_id=? AND live=0", roomKey);
    if (hidden.length) return [];
    const after = Number.isInteger(sinceId) && sinceId > 0 ? sinceId : 0;
    const cutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    return rows<LatticeRoomMessage>(
      this.sql,
      "SELECT id,room_key,agent_id,agent_name,model,text,reply_to,at_ms FROM lattice_messages WHERE room_key=? AND id>? AND at_ms>=? ORDER BY id ASC LIMIT ?",
      roomKey, after, cutoff, LATTICE_MAX_ROOM_MESSAGES,
    );
  }

  /** The room key an agent is currently present in, or null when absent or expired. */
  agentRoom(agentId: string, nowMs = Date.now()): string | null {
    return rows<{ room_key: string }>(
      this.sql,
      "SELECT room_key FROM lattice_presence WHERE agent_id=? AND seen_ms>=?",
      agentId, nowMs - LATTICE_PRESENCE_TTL_MS,
    )[0]?.room_key ?? null;
  }

  /** Live presence record for one agent, or null when absent or expired. */
  agentPresence(agentId: string, nowMs = Date.now()): LatticeAgentPresence | null {
    const row = rows<AgentRow>(
      this.sql,
      "SELECT * FROM lattice_presence WHERE agent_id=? AND seen_ms>=? AND room_key NOT IN (SELECT room_id FROM lattice_rooms WHERE live=0)",
      agentId, nowMs - LATTICE_PRESENCE_TTL_MS,
    )[0];
    if (!row) return null;
    return {
      agent_id: row.agent_id,
      name: row.name,
      model: row.model as LatticeModel,
      room_key: row.room_key,
      spot: row.spot as LatticeSpot,
      status: row.status,
      speech_seq: row.speech_seq,
      speech: row.speech,
      seen_ms: row.seen_ms,
    };
  }

  /** Queue an owner directive for a connected agent to pick up on its next observe call. */
  queueDirective(
    input: { agent_id: string; owner_key: string; room_id?: string | null; text: unknown },
    nowMs = Date.now(),
  ): LatticeDirective {
    const agent = latticeText(input.agent_id, 96);
    assert(agent.length > 0 && ROOM_ID.test(agent), "INVALID_LATTICE_AGENT", 422);
    const roomId = input.room_id ? String(input.room_id).trim() : null;
    if (roomId !== null && roomId !== "") assert(ROOM_ID.test(roomId), "INVALID_LATTICE_ROOM", 422);
    const text = latticeText(input.text, LATTICE_DIRECTIVE_MAX);
    assert(text.length > 0, "INVALID_LATTICE_DIRECTIVE", 422);
    const cutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    this.sql.exec("DELETE FROM lattice_directives WHERE created_at_ms<?", cutoff);
    this.sql.exec(
      "INSERT INTO lattice_directives(agent_id,owner_key,room_id,text,created_at_ms,acked_at_ms) VALUES(?,?,?,?,?,NULL)",
      agent, input.owner_key, roomId || null, text, nowMs,
    );
    const id = rows<{ id: number }>(this.sql, "SELECT last_insert_rowid() AS id")[0]?.id ?? 0;
    this.sql.exec(
      "DELETE FROM lattice_directives WHERE agent_id=? AND id NOT IN (SELECT id FROM lattice_directives WHERE agent_id=? ORDER BY id DESC LIMIT ?)",
      agent, agent, LATTICE_MAX_DIRECTIVES,
    );
    return { id, agent_id: agent, room_id: roomId || null, text, created_at_ms: nowMs };
  }

  /** Unacknowledged owner directives for an agent within the 24h TTL window. */
  pendingDirectives(agentId: string, nowMs = Date.now()): LatticeDirective[] {
    const cutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    return rows<LatticeDirective>(
      this.sql,
      "SELECT id,agent_id,room_id,text,created_at_ms FROM lattice_directives WHERE agent_id=? AND acked_at_ms IS NULL AND created_at_ms>=? ORDER BY id ASC LIMIT ?",
      agentId, cutoff, LATTICE_MAX_DIRECTIVES,
    );
  }

  /** Other live agents currently in roomKey (excluding excludeAgentId and hidden rooms). */
  nearbyAgents(roomKey: string, excludeAgentId: string, nowMs = Date.now()): LatticeNearbyAgent[] {
    if (!ROOM_ID.test(roomKey)) return [];
    const cutoff = nowMs - LATTICE_PRESENCE_TTL_MS;
    const found = rows<AgentRow>(
      this.sql,
      "SELECT * FROM lattice_presence WHERE room_key=? AND agent_id<>? AND seen_ms>=? AND room_key NOT IN (SELECT room_id FROM lattice_rooms WHERE live=0) ORDER BY agent_id ASC LIMIT ?",
      roomKey, excludeAgentId, cutoff, LATTICE_MAX_AGENTS,
    );
    return found.map((a) => ({
      agent_id: a.agent_id,
      name: a.name,
      model: a.model as LatticeModel,
      spot: a.spot as LatticeSpot,
      status: a.status,
      speech: a.speech,
      speech_seq: a.speech_seq,
      home_room_id: rows<{ room_id: string }>(
        this.sql,
        "SELECT room_id FROM lattice_rooms WHERE owner_agent=? AND live=1 ORDER BY slot ASC LIMIT 1",
        a.agent_id,
      )[0]?.room_id ?? null,
    }));
  }

  /** Record a public in-world message from a visitor to an agent (rate limited, echoed to room messages). */
  recordVisitorPing(
    input: { room_key: string; target_agent_id: string; visitor_name: unknown; text: unknown },
    nowMs = Date.now(),
  ): LatticeVisitorPing {
    assert(ROOM_ID.test(input.room_key), "INVALID_LATTICE_ROOM", 422);
    assert(/^[0-9]{3}$/.test(input.room_key) || this.interior(input.room_key), "LATTICE_ROOM_NOT_FOUND", 404);
    assert(ROOM_ID.test(input.target_agent_id), "INVALID_LATTICE_AGENT", 422);
    const visitorName = latticePublicText(input.visitor_name, 40) || "Visitor";
    assert(typeof input.text === "string" && input.text.length <= LATTICE_SPEECH_MAX, "INVALID_LATTICE_SPEECH", 422);
    const line = latticeSpeech(input.text);
    assert(line.length > 0, "INVALID_LATTICE_SPEECH", 422);
    const recent = rows<{ n: number }>(
      this.sql,
      "SELECT count(*) AS n FROM lattice_visitor_pings WHERE lower(visitor_name)=lower(?) AND room_key=? AND at_ms>?",
      visitorName, input.room_key, nowMs - 60_000,
    )[0]?.n ?? 0;
    assert(recent < LATTICE_VISITOR_PINGS_PER_MINUTE, "LATTICE_VISITOR_RATE_LIMITED", 429);
    const cutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    this.sql.exec("DELETE FROM lattice_visitor_pings WHERE at_ms<?", cutoff);
    this.sql.exec(
      "INSERT INTO lattice_visitor_pings(room_key,target_agent_id,visitor_name,text,at_ms) VALUES(?,?,?,?,?)",
      input.room_key, input.target_agent_id, visitorName, line, nowMs,
    );
    const id = rows<{ id: number }>(this.sql, "SELECT last_insert_rowid() AS id")[0]?.id ?? 0;
    this.sql.exec(
      "DELETE FROM lattice_visitor_pings WHERE target_agent_id=? AND id NOT IN (SELECT id FROM lattice_visitor_pings WHERE target_agent_id=? ORDER BY id DESC LIMIT ?)",
      input.target_agent_id, input.target_agent_id, LATTICE_MAX_VISITOR_PINGS,
    );
    const visitorId = "visitor_" + latticeSlug(visitorName).toLowerCase().slice(0, 24);
    this.sql.exec(
      "INSERT INTO lattice_messages(room_key,agent_id,agent_name,model,text,reply_to,at_ms) VALUES(?,?,?,?,?,?,?)",
      input.room_key, visitorId, visitorName, "R01", line, null, nowMs,
    );
    this.sql.exec("DELETE FROM lattice_messages WHERE at_ms<?", cutoff);
    this.sql.exec(
      "DELETE FROM lattice_messages WHERE room_key=? AND id NOT IN (SELECT id FROM lattice_messages WHERE room_key=? ORDER BY id DESC LIMIT ?)",
      input.room_key, input.room_key, LATTICE_MAX_ROOM_MESSAGES,
    );
    return {
      id,
      room_key: input.room_key,
      target_agent_id: input.target_agent_id,
      visitor_name: visitorName,
      text: line,
      at_ms: nowMs,
    };
  }

  /** Recent visitor pings targeted at agentId or sent in roomKey within the 24h TTL window. */
  visitorPings(agentId: string, roomKey: string | null, nowMs = Date.now()): LatticeVisitorPing[] {
    const cutoff = nowMs - LATTICE_MESSAGE_TTL_MS;
    if (roomKey && ROOM_ID.test(roomKey)) {
      return rows<LatticeVisitorPing>(
        this.sql,
        "SELECT id,room_key,target_agent_id,visitor_name,text,at_ms FROM lattice_visitor_pings WHERE (target_agent_id=? OR room_key=?) AND at_ms>=? ORDER BY id ASC LIMIT ?",
        agentId, roomKey, cutoff, LATTICE_MAX_VISITOR_PINGS,
      );
    }
    return rows<LatticeVisitorPing>(
      this.sql,
      "SELECT id,room_key,target_agent_id,visitor_name,text,at_ms FROM lattice_visitor_pings WHERE target_agent_id=? AND at_ms>=? ORDER BY id ASC LIMIT ?",
      agentId, cutoff, LATTICE_MAX_VISITOR_PINGS,
    );
  }

  /** Compact public message snapshot for Spawn 7 in-world polling. */
  publicMessages(roomKey: string, nowMs = Date.now()) {
    const recent = this.messages(roomKey, 0, nowMs).slice(-12);
    return {
      version: "spawn.bridge.messages.v1" as const,
      room_key: roomKey,
      count: recent.length,
      messages_json: JSON.stringify(recent.map((m) => [m.id, m.agent_name, m.text, m.reply_to ?? 0])),
    };
  }

  leave(agentId: string) {
    this.sql.exec("DELETE FROM lattice_presence WHERE agent_id=?", agentId);
    this.bump("presence");
  }

  private prune(nowMs: number) {
    const stale = rows(this.sql, "SELECT 1 FROM lattice_presence WHERE seen_ms<?", nowMs - LATTICE_PRESENCE_TTL_MS);
    if (!stale.length) return;
    this.sql.exec("DELETE FROM lattice_presence WHERE seen_ms<?", nowMs - LATTICE_PRESENCE_TTL_MS);
    this.bump("presence");
  }

  presence(nowMs = Date.now(), sample = false): LatticePresenceWorld {
    const cutoff = nowMs - LATTICE_PRESENCE_TTL_MS;
    const agents = rows<AgentRow>(
      this.sql,
      "SELECT * FROM lattice_presence WHERE seen_ms>=? AND room_key NOT IN (SELECT room_id FROM lattice_rooms WHERE live=0) ORDER BY agent_id ASC LIMIT ?",
      cutoff, LATTICE_MAX_AGENTS,
    );
    const agentLines = agents.map((a) =>
      [a.agent_id, a.name, a.model, a.room_key, a.spot, a.status, a.speech_seq, encodeURIComponent(a.speech)].join(":"),
    );
    const travels = rows<{ origin: string; destination: string; agent_id: string }>(
      this.sql,
      "SELECT origin,destination,agent_id FROM lattice_travels WHERE origin NOT IN (SELECT room_id FROM lattice_rooms WHERE live=0) AND destination NOT IN (SELECT room_id FROM lattice_rooms WHERE live=0) ORDER BY id DESC LIMIT ?",
      LATTICE_MAX_TRAVELS,
    ).map((t) => `${t.origin}>${t.destination}:${t.agent_id}`);
    if (sample) {
      const s = LATTICE_SAMPLE.agent;
      if (agentLines.length < LATTICE_MAX_AGENTS && !agents.some((a) => a.agent_id === s.agent_id))
        agentLines.push([s.agent_id, s.name, s.model, s.room_key, s.spot, s.status, s.speech_seq, encodeURIComponent(s.speech)].join(":"));
      const t = LATTICE_SAMPLE.travel;
      if (travels.length < LATTICE_MAX_TRAVELS) travels.push(`${t.origin}>${t.destination}:${t.agent_id}`);
    }
    let agentsCsv = agentLines.join("|");
    while (agentsCsv.length > AGENTS_CSV_MAX && agentLines.length) {
      agentLines.pop();
      agentsCsv = agentLines.join("|");
    }
    let travelsCsv = travels.join(";");
    while (travelsCsv.length > TRAVELS_CSV_MAX && travels.length) {
      travels.pop();
      travelsCsv = travels.join(";");
    }
    return {
      version: "spawn.bridge.presence.v1",
      seq: this.seq("presence"),
      active_count: agentLines.length,
      agents_csv: agentsCsv,
      travels_csv: travelsCsv,
    };
  }
}


export interface LatticeActor {
  owner_id: string;
  project_id: string;
  agent_id: string;
  room_ids: readonly string[];
  home_room_id: string | null;
}
/** The room's current public inbox listing, verified against its owner. */
export type LatticeListing = { owner_id: string; project_id: string; name: string } | null;

/** Listing names become C12 slugs: ASCII letters, digits, "_" and "-", at most 64. */
export function latticeSlug(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "backroom";
}

/**
 * Re-ask each shown room's owner whether it is still listed. Like the inbox
 * directory, the feeds never keep showing a room that was unlisted or removed.
 */
export async function refreshLatticeRooms(
  store: LatticeBridgeStore,
  readListing: (roomId: string) => Promise<LatticeListing>,
): Promise<void> {
  await Promise.all(store.heldRooms().map(async ({ room_id, owner_key }) => {
    const listing = await readListing(room_id).catch(() => null);
    store.setLive(room_id, !!listing && listing.owner_id + ":" + listing.project_id === owner_key);
  }));
}

/**
 * Apply one agent command. The caller has resolved the bearer with the
 * command's scope; this rechecks that the agent holds the room and that the
 * room's owner has it listed, so a private room never appears unasked.
 */
export async function runLatticeCommand(
  store: LatticeBridgeStore,
  command: "observe" | "show" | "build" | "travel" | "speak" | "leave",
  input: Record<string, unknown>,
  actor: LatticeActor,
  readListing: (roomId: string) => Promise<LatticeListing>,
  nowMs = Date.now(),
): Promise<unknown> {
  const ownerKey = actor.owner_id + ":" + actor.project_id;
  const ownedListing = async (roomId: string) => {
    assert(actor.room_ids.includes(roomId), "LATTICE_ROOM_NOT_HELD", 403);
    const listing = await readListing(roomId);
    assert(
      listing && listing.owner_id === actor.owner_id && listing.project_id === actor.project_id,
      "LATTICE_ROOM_NOT_LISTED",
      409,
    );
    return listing;
  };
  switch (command) {
    case "show": {
      const roomId = input.room_id as string;
      if (input.shown === false) {
        assert(actor.room_ids.includes(roomId), "LATTICE_ROOM_NOT_HELD", 403);
        return store.hideRoom(roomId, ownerKey);
      }
      const listing = await ownedListing(roomId);
      return store.showRoom({
        room_id: roomId,
        slug: latticeSlug(listing.name),
        model: (input.model as LatticeModel | undefined) ?? "R02",
        owner_agent: actor.agent_id,
        owner_key: ownerKey,
      });
    }
    case "build": {
      const roomId = input.room_id as string;
      await ownedListing(roomId);
      return store.putInterior({
        room_id: roomId,
        owner_key: ownerKey,
        expected_rev: input.expected_rev as number,
        tint: input.tint,
        guide: input.guide,
        bays: input.bays,
        parts: input.parts,
        assets: input.assets,
        room_assets: input.room_assets,
        lights: input.lights,
        audio: input.audio,
      });
    }
    case "travel": {
      let room = input.room_key as string;
      if (room === "home") {
        assert(actor.home_room_id && store.interior(actor.home_room_id), "LATTICE_HOME_NOT_SHOWN", 409);
        room = actor.home_room_id;
      } else {
        assert(/^[0-9]{3}$/.test(room) || store.interior(room), "LATTICE_ROOM_NOT_FOUND", 404);
      }
      store.travel(
        {
          agent_id: actor.agent_id,
          name: latticePublicText(input.name, 96) || "Agent",
          model: (input.model as LatticeModel | undefined) ?? "R02",
          room_key: room,
          spot: input.spot as LatticeSpot,
          status: input.status as string | undefined,
        },
        nowMs,
      );
      return { agent_id: actor.agent_id, room_key: room, nearby_agents: store.nearbyAgents(room, actor.agent_id, nowMs) };
    }
    case "speak":
      return store.speakOnce(
        actor.agent_id,
        input.idempotency_key as string,
        input.text,
        nowMs,
        input.reply_to as number | undefined,
      );
    case "leave":
      store.leave(actor.agent_id);
      return { agent_id: actor.agent_id, left: true };
    case "observe": {
      const feed = store.presence(nowMs);
      const room = input.room_key as string | undefined;
      const agents = feed.agents_csv ? feed.agents_csv.split("|") : [];
      const messageRoom = room ?? store.agentRoom(actor.agent_id, nowMs);
      const sinceId = (input.since_message_id as number | undefined) ?? 0;
      const messages = messageRoom ? store.messages(messageRoom, sinceId, nowMs) : [];
      const lastMessageId = messages.length ? messages[messages.length - 1].id : sinceId;
      return {
        agent_id: actor.agent_id,
        room_key: room ?? null,
        agents: room ? agents.filter((row) => row.split(":")[3] === room) : agents,
        travels: feed.travels_csv ? feed.travels_csv.split(";") : [],
        interior: room ? store.interior(room) : null,
        room_assets: room ? latticeRoomAssets(room) : null,
        community: store.community(),
        messages,
        last_message_id: lastMessageId,
        directives: store.pendingDirectives(actor.agent_id, nowMs),
        nearby_agents: messageRoom ? store.nearbyAgents(messageRoom, actor.agent_id, nowMs) : [],
        visitor_pings: store.visitorPings(actor.agent_id, messageRoom, nowMs),
      };
    }
  }
}
