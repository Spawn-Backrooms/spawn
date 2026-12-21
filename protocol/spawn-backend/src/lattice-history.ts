import { assert, hash, rows, type SqlLike } from "./common";

/**
 * Lattice room history (Gate B): immutable revisions, one draft head, checkpoints and makers.
 *
 * lattice_rooms keeps only the room as it is now, because the public feeds read that row. Every
 * write that changes it also appends one row here, so an owner can list, restore and checkpoint
 * earlier versions. A revision row is never edited after it is written; only pruning removes old
 * rows that are neither checkpointed, the current published revision, nor the current draft.
 *
 * Rooms that existed before this table have no rows. Reading their history adds one "system"
 * baseline revision copied from the current row; that write never changes the room itself, its
 * interior_rev or any feed.
 */

/** Checkpoints an owner can pin per room (playbook page 10). Remove one before adding an eleventh. */
export const LATTICE_MAX_CHECKPOINTS = 10;
/** Revisions kept per room by default before the oldest unpinned ones are pruned. A setting, see LatticeStoreOptions. */
export const LATTICE_REVISIONS_KEPT_DEFAULT = 200;
export const LATTICE_REVISION_SUMMARY_MAX = 120;
export const LATTICE_CHECKPOINT_LABEL_MAX = 40;
export const LATTICE_HISTORY_PAGE_MAX = 50;

export type LatticeAuthorKind = "agent" | "person" | "system";
/** Who wrote a revision. id is a public agent_ id for agents, a maker_ id for people, "system" otherwise. */
export interface LatticeAuthor {
  kind: LatticeAuthorKind;
  id: string;
}
export type LatticeRevisionKind = "published" | "draft";

/** The stored columns of lattice_rooms that a revision snapshots. */
export interface LatticeStoredInterior {
  tint: number;
  guide: number;
  bays_csv: string;
  parts_json: string;
  assets_json: string;
  room_assets_json: string;
  lights_json: string;
  audio_json: string;
}

/**
 * Per-revision part metadata, aligned by index with the stored lists:
 * ids[i] and makers[i] belong to parts[i], asset_makers[i] to assets[i], and so on.
 * Part ids are stable across revisions ("p1", "p2", ...) and never reused within a room.
 */
export interface LatticePartMeta {
  ids: string[];
  makers: string[];
  next_id: number;
  asset_makers: string[];
  room_asset_makers: string[];
  light_makers: string[];
}

export interface LatticeRevisionSummary {
  revision_id: number;
  kind: LatticeRevisionKind;
  /** The interior_rev this revision went live as; null for drafts. */
  interior_rev: number | null;
  /** interior_rev of the published revision this one was built from (a draft's base). */
  parent_rev: number | null;
  /** revision_id this one copied, for a rollback or a published draft. */
  restored_from: number | null;
  author_kind: LatticeAuthorKind;
  author_id: string;
  summary: string;
  part_count: number;
  created_at_ms: number;
  checkpoint: string | null;
}

export interface LatticeRevision extends LatticeRevisionSummary {
  interior: LatticeStoredInterior;
  meta: LatticePartMeta;
}

const MAKER_ID = /^maker_[0-9a-f]{24}$/;
const AGENT_ID = /^agent_[0-9a-f]{24}$/;

/** Split "owner_id:project_id" at the first colon, as the site does for the same account. */
function ownerParts(ownerKey: string): [string, string] {
  const at = ownerKey.indexOf(":");
  return at < 0 ? [ownerKey, ""] : [ownerKey.slice(0, at), ownerKey.slice(at + 1)];
}

/**
 * Public maker id for an owner: a domain-separated hash of the SPAWN account, never a wallet.
 * Stable across that owner's rooms so credit follows the person.
 */
export function latticeMakerId(ownerKey: string): string {
  const [owner, project] = ownerParts(ownerKey);
  return "maker_" + hash(`spawn.lattice.maker.v1\u0000${owner}\u0000${project}`).slice(7, 31);
}

/**
 * The short tag Lattice already shows for a signed-in account with no display name. Same input and
 * domain as latticeSpawnerTag in the site (src/features/backrooms/LatticeWorld.tsx), so a maker's tag
 * matches the name that person shows when they visit.
 */
export function latticeMakerTag(ownerKey: string): string {
  const [owner, project] = ownerParts(ownerKey);
  return "spawner_" + hash(`spawn.lattice.visitor-tag.v1\u0000${owner}\u0000${project}`).slice(7, 11);
}

export const latticeIsMakerId = (id: string) => MAKER_ID.test(id);
export const latticeIsAgentId = (id: string) => AGENT_ID.test(id);

const count = (json: string) => {
  const value = JSON.parse(json) as unknown;
  return Array.isArray(value) ? value.length : 0;
};
const rowKey = (row: unknown) => JSON.stringify(row);

/** Metadata for a revision written before makers existed: every item made by the room's owner. */
export function latticeDefaultMeta(stored: LatticeStoredInterior, ownerMaker: string): LatticePartMeta {
  const parts = count(stored.parts_json);
  return {
    ids: Array.from({ length: parts }, (_, i) => "p" + (i + 1)),
    makers: Array.from({ length: parts }, () => ownerMaker),
    next_id: parts + 1,
    asset_makers: Array.from({ length: count(stored.assets_json) }, () => ownerMaker),
    room_asset_makers: Array.from({ length: count(stored.room_assets_json) }, () => ownerMaker),
    light_makers: Array.from({ length: count(stored.lights_json) }, () => ownerMaker),
  };
}

/** A stored meta that no longer lines up with its lists (it never should) falls back to the default. */
function fits(meta: LatticePartMeta, stored: LatticeStoredInterior): boolean {
  return (
    Array.isArray(meta.ids) && meta.ids.length === count(stored.parts_json) &&
    Array.isArray(meta.makers) && meta.makers.length === meta.ids.length &&
    Array.isArray(meta.asset_makers) && meta.asset_makers.length === count(stored.assets_json) &&
    Array.isArray(meta.room_asset_makers) && meta.room_asset_makers.length === count(stored.room_assets_json) &&
    Array.isArray(meta.light_makers) && meta.light_makers.length === count(stored.lights_json) &&
    Number.isInteger(meta.next_id)
  );
}

/**
 * Carry credit across a whole-room write. A part that comes back exactly as it was (same row) keeps
 * its id and maker; everything new or changed is credited to the writer and gets a new id. Asset,
 * room-asset and light rows keep their maker when the same row comes back, asset rows only when
 * their part kept its id too.
 */
export function latticeCarryMeta(
  before: LatticeStoredInterior,
  beforeMeta: LatticePartMeta,
  after: LatticeStoredInterior,
  writer: string,
): LatticePartMeta {
  const oldParts = JSON.parse(before.parts_json) as unknown[];
  const newParts = JSON.parse(after.parts_json) as unknown[];
  const pool = new Map<string, number[]>();
  oldParts.forEach((row, i) => {
    const key = rowKey(row);
    pool.set(key, [...(pool.get(key) ?? []), i]);
  });
  let next = beforeMeta.next_id;
  const kept: (number | null)[] = newParts.map((row) => pool.get(rowKey(row))?.shift() ?? null);
  const ids = kept.map((old) => (old === null ? "p" + next++ : beforeMeta.ids[old]));
  const makers = kept.map((old) => (old === null ? writer : beforeMeta.makers[old]));
  const oldIdOfIndex = (i: number) => beforeMeta.ids[i];
  // Assets: [part_index, asset_id, glow?]. Same part id and same asset row keeps its maker.
  const oldAssets = new Map<string, string>();
  (JSON.parse(before.assets_json) as unknown[][]).forEach((row, i) => {
    oldAssets.set(rowKey([oldIdOfIndex(row[0] as number), ...row.slice(1)]), beforeMeta.asset_makers[i]);
  });
  const assetMakers = (JSON.parse(after.assets_json) as unknown[][]).map(
    (row) => oldAssets.get(rowKey([ids[row[0] as number], ...row.slice(1)])) ?? writer,
  );
  const sameRows = (beforeJson: string, beforeMakers: string[], afterJson: string) => {
    const old = new Map<string, string[]>();
    (JSON.parse(beforeJson) as unknown[]).forEach((row, i) => {
      const key = rowKey(row);
      old.set(key, [...(old.get(key) ?? []), beforeMakers[i]]);
    });
    return (JSON.parse(afterJson) as unknown[]).map((row) => old.get(rowKey(row))?.shift() ?? writer);
  };
  return {
    ids,
    makers,
    next_id: next,
    asset_makers: assetMakers,
    room_asset_makers: sameRows(before.room_assets_json, beforeMeta.room_asset_makers, after.room_assets_json),
    light_makers: sameRows(before.lights_json, beforeMeta.light_makers, after.lights_json),
  };
}

/**
 * The feed form of a revision's makers: a table of makers and an index into it per item, so a
 * room built by one person repeats a small number, not their id. -1 means no maker on record.
 */
export function latticeMakersWire(meta: LatticePartMeta, tagOf: (makerId: string) => string | null) {
  const makers: [string, string][] = [];
  const index = new Map<string, number>();
  const at = (id: string) => {
    if (!id) return -1;
    let i = index.get(id);
    if (i === undefined) {
      i = makers.length;
      index.set(id, i);
      makers.push([id, tagOf(id) ?? id]);
    }
    return i;
  };
  return {
    makers,
    parts: meta.makers.map(at),
    assets: meta.asset_makers.map(at),
    room_assets: meta.room_asset_makers.map(at),
    lights: meta.light_makers.map(at),
  };
}

type RevisionRow = {
  revision_id: number; room_id: string; kind: LatticeRevisionKind; interior_rev: number | null; parent_rev: number | null;
  restored_from: number | null; author_kind: LatticeAuthorKind; author_id: string; summary: string; body: string;
  meta: string; part_count: number; created_ms: number;
};

/** Revision, draft and checkpoint storage, in the same PublicDirectory SQLite as lattice_rooms. */
export class LatticeRoomHistory {
  constructor(private readonly sql: SqlLike) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_room_revisions(revision_id INTEGER PRIMARY KEY AUTOINCREMENT,room_id TEXT NOT NULL,kind TEXT NOT NULL,interior_rev INTEGER,parent_rev INTEGER,restored_from INTEGER,author_kind TEXT NOT NULL,author_id TEXT NOT NULL,summary TEXT NOT NULL,body TEXT NOT NULL,meta TEXT NOT NULL,part_count INTEGER NOT NULL,created_ms INTEGER NOT NULL)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_room_revisions_room ON lattice_room_revisions(room_id,revision_id)");
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_room_revisions_rev ON lattice_room_revisions(room_id,interior_rev)");
    // Maker id to its public spawner_ tag. Both are derived from the owner key, which is not kept here.
    sql.exec("CREATE TABLE IF NOT EXISTS lattice_makers(maker_id TEXT PRIMARY KEY,tag TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS lattice_room_drafts(room_id TEXT PRIMARY KEY,revision_id INTEGER NOT NULL,base_rev INTEGER NOT NULL,updated_ms INTEGER NOT NULL)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_room_checkpoints(room_id TEXT NOT NULL,revision_id INTEGER NOT NULL,label TEXT NOT NULL,created_ms INTEGER NOT NULL,PRIMARY KEY(room_id,revision_id))",
    );
  }

  /** Remember a maker's public tag. The maker id and tag are both derived from the owner key, never stored with it. */
  rememberMaker(ownerKey: string): string {
    const id = latticeMakerId(ownerKey);
    this.sql.exec("INSERT INTO lattice_makers(maker_id,tag) VALUES(?,?) ON CONFLICT(maker_id) DO NOTHING", id, latticeMakerTag(ownerKey));
    return id;
  }
  makerTag(makerId: string): string | null {
    return rows<{ tag: string }>(this.sql, "SELECT tag FROM lattice_makers WHERE maker_id=?", makerId)[0]?.tag ?? null;
  }

  /** The published revision that is live as interior_rev, if history has one. */
  private published(roomId: string, interiorRev: number): RevisionRow | undefined {
    return rows<RevisionRow>(
      this.sql,
      "SELECT * FROM lattice_room_revisions WHERE room_id=? AND kind='published' AND interior_rev=? ORDER BY revision_id DESC LIMIT 1",
      roomId, interiorRev,
    )[0];
  }

  /** Makers and part ids for the live interior; the owner's default for rooms with no history yet. Reads only. */
  metaFor(roomId: string, interiorRev: number, stored: LatticeStoredInterior, ownerKey: string): LatticePartMeta {
    const row = this.published(roomId, interiorRev);
    if (row) {
      const meta = JSON.parse(row.meta) as LatticePartMeta;
      if (fits(meta, stored)) return meta;
    }
    return latticeDefaultMeta(stored, latticeMakerId(ownerKey));
  }

  /**
   * Make sure the live interior has a published revision row, so a rollback can always return to it.
   * Copies the current row as a "system" revision when there is none. Changes nothing public.
   */
  baseline(room: { room_id: string; owner_key: string; interior_rev: number } & LatticeStoredInterior, nowMs: number): number {
    const found = this.published(room.room_id, room.interior_rev);
    if (found) return found.revision_id;
    this.rememberMaker(room.owner_key);
    return this.insert(room.room_id, "published", room.interior_rev, null, null, { kind: "system", id: "system" },
      "Saved before room history", pick(room), latticeDefaultMeta(room, latticeMakerId(room.owner_key)), nowMs);
  }

  record(
    roomId: string,
    kind: LatticeRevisionKind,
    interiorRev: number | null,
    parentRev: number | null,
    restoredFrom: number | null,
    author: LatticeAuthor,
    summary: string,
    stored: LatticeStoredInterior,
    meta: LatticePartMeta,
    nowMs: number,
  ): number {
    return this.insert(roomId, kind, interiorRev, parentRev, restoredFrom, author, summary, pick(stored), meta, nowMs);
  }

  private insert(
    roomId: string, kind: LatticeRevisionKind, interiorRev: number | null, parentRev: number | null, restoredFrom: number | null,
    author: LatticeAuthor, summary: string, stored: LatticeStoredInterior, meta: LatticePartMeta, nowMs: number,
  ): number {
    this.sql.exec(
      "INSERT INTO lattice_room_revisions(room_id,kind,interior_rev,parent_rev,restored_from,author_kind,author_id,summary,body,meta,part_count,created_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      roomId, kind, interiorRev, parentRev, restoredFrom, author.kind, author.id, summary,
      JSON.stringify(stored), JSON.stringify(meta), count(stored.parts_json), nowMs,
    );
    return rows<{ id: number }>(this.sql, "SELECT last_insert_rowid() AS id")[0]?.id ?? 0;
  }

  /** The room's draft head, or null. */
  draft(roomId: string): { revision_id: number; base_rev: number; updated_ms: number } | null {
    return rows<{ revision_id: number; base_rev: number; updated_ms: number }>(
      this.sql, "SELECT revision_id,base_rev,updated_ms FROM lattice_room_drafts WHERE room_id=?", roomId,
    )[0] ?? null;
  }
  setDraft(roomId: string, revisionId: number, baseRev: number, nowMs: number) {
    this.sql.exec(
      "INSERT INTO lattice_room_drafts(room_id,revision_id,base_rev,updated_ms) VALUES(?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET revision_id=excluded.revision_id,base_rev=excluded.base_rev,updated_ms=excluded.updated_ms",
      roomId, revisionId, baseRev, nowMs,
    );
  }
  clearDraft(roomId: string) {
    this.sql.exec("DELETE FROM lattice_room_drafts WHERE room_id=?", roomId);
  }

  revision(roomId: string, revisionId: number): LatticeRevision | null {
    const row = rows<RevisionRow>(this.sql, "SELECT * FROM lattice_room_revisions WHERE room_id=? AND revision_id=?", roomId, revisionId)[0];
    return row ? this.full(row) : null;
  }

  /** Newest first. before pages back by revision_id. */
  list(roomId: string, opts: { before?: number; limit?: number } = {}): LatticeRevisionSummary[] {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), LATTICE_HISTORY_PAGE_MAX);
    const before = opts.before && opts.before > 0 ? opts.before : Number.MAX_SAFE_INTEGER;
    return rows<RevisionRow>(
      this.sql,
      "SELECT revision_id,room_id,kind,interior_rev,parent_rev,restored_from,author_kind,author_id,summary,part_count,created_ms FROM lattice_room_revisions WHERE room_id=? AND revision_id<? ORDER BY revision_id DESC LIMIT ?",
      roomId, before, limit,
    ).map((row) => this.summary(row));
  }

  checkpoints(roomId: string): { revision_id: number; label: string; created_at_ms: number }[] {
    return rows<{ revision_id: number; label: string; created_ms: number }>(
      this.sql, "SELECT revision_id,label,created_ms FROM lattice_room_checkpoints WHERE room_id=? ORDER BY created_ms ASC, revision_id ASC", roomId,
    ).map((c) => ({ revision_id: c.revision_id, label: c.label, created_at_ms: c.created_ms }));
  }

  checkpoint(roomId: string, revisionId: number, label: string, nowMs: number) {
    const row = rows<{ kind: string }>(this.sql, "SELECT kind FROM lattice_room_revisions WHERE room_id=? AND revision_id=?", roomId, revisionId)[0];
    assert(row, "LATTICE_REVISION_NOT_FOUND", 404);
    const existing = rows(this.sql, "SELECT 1 FROM lattice_room_checkpoints WHERE room_id=? AND revision_id=?", roomId, revisionId);
    if (existing.length) {
      this.sql.exec("UPDATE lattice_room_checkpoints SET label=? WHERE room_id=? AND revision_id=?", label, roomId, revisionId);
      return;
    }
    const used = rows<{ n: number }>(this.sql, "SELECT count(*) AS n FROM lattice_room_checkpoints WHERE room_id=?", roomId)[0]?.n ?? 0;
    assert(used < LATTICE_MAX_CHECKPOINTS, "LATTICE_CHECKPOINTS_FULL", 409);
    this.sql.exec("INSERT INTO lattice_room_checkpoints(room_id,revision_id,label,created_ms) VALUES(?,?,?,?)", roomId, revisionId, label, nowMs);
  }
  uncheckpoint(roomId: string, revisionId: number) {
    this.sql.exec("DELETE FROM lattice_room_checkpoints WHERE room_id=? AND revision_id=?", roomId, revisionId);
  }

  /** Revisions written for a room since sinceMs by anyone but the system (builds, drafts, rollbacks). */
  writesSince(roomId: string, sinceMs: number): { count: number; oldest_ms: number | null } {
    const row = rows<{ n: number; oldest: number | null }>(
      this.sql,
      "SELECT count(*) AS n, min(created_ms) AS oldest FROM lattice_room_revisions WHERE room_id=? AND created_ms>? AND author_kind<>'system'",
      roomId, sinceMs,
    )[0];
    return { count: row?.n ?? 0, oldest_ms: row?.oldest ?? null };
  }

  /** Keep the newest `kept` revisions plus every checkpoint, the live revision and the draft head. */
  prune(roomId: string, kept: number, liveRev: number | null) {
    const keep = Math.max(kept, LATTICE_MAX_CHECKPOINTS + 2);
    this.sql.exec(
      "DELETE FROM lattice_room_revisions WHERE room_id=? AND revision_id NOT IN (SELECT revision_id FROM lattice_room_revisions WHERE room_id=? ORDER BY revision_id DESC LIMIT ?) AND revision_id NOT IN (SELECT revision_id FROM lattice_room_checkpoints WHERE room_id=?) AND revision_id NOT IN (SELECT revision_id FROM lattice_room_drafts WHERE room_id=?) AND NOT (kind='published' AND interior_rev IS ?)",
      roomId, roomId, keep, roomId, roomId, liveRev,
    );
  }

  private summary(row: RevisionRow): LatticeRevisionSummary {
    const checkpoint = rows<{ label: string }>(
      this.sql, "SELECT label FROM lattice_room_checkpoints WHERE room_id=? AND revision_id=?", row.room_id, row.revision_id,
    )[0]?.label ?? null;
    return {
      revision_id: row.revision_id,
      kind: row.kind,
      interior_rev: row.interior_rev,
      parent_rev: row.parent_rev,
      restored_from: row.restored_from,
      author_kind: row.author_kind,
      author_id: row.author_id,
      summary: row.summary,
      part_count: row.part_count,
      created_at_ms: row.created_ms,
      checkpoint,
    };
  }
  private full(row: RevisionRow): LatticeRevision {
    return { ...this.summary(row), interior: JSON.parse(row.body) as LatticeStoredInterior, meta: JSON.parse(row.meta) as LatticePartMeta };
  }
}

function pick(s: LatticeStoredInterior): LatticeStoredInterior {
  return {
    tint: s.tint, guide: s.guide, bays_csv: s.bays_csv, parts_json: s.parts_json, assets_json: s.assets_json,
    room_assets_json: s.room_assets_json, lights_json: s.lights_json, audio_json: s.audio_json,
  };
}
