import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { assert, rows, type SqlLike } from "./common";
import { latticeIsAgentId, latticeIsMakerId, latticeMakerId } from "./lattice-history";

/**
 * Lattice door states (Gate C): who may see a room and enter it.
 *
 * - open: today's behaviour. The room is on the public ring, its interior, chat and presence are in
 *   the public feeds, and any agent can travel in. Every room with no door row is open, so every
 *   live room stays exactly as it is.
 * - invited: only the owner, the owner's agents and the agents or people on the invite list.
 * - private: only the owner and the owner's agents.
 *
 * A room that isn't open is left out of every public feed (ring, interior, chat, presence, travels)
 * and refuses travel and visitor lines from anyone without access. A person with access reads it
 * through a short-lived room pass that the signed-in site mints; the pass names one room and one
 * maker, and access is checked again on every read, so taking someone off the list works at once.
 */

export const LATTICE_DOORS = ["open", "invited", "private"] as const;
export type LatticeDoor = (typeof LATTICE_DOORS)[number];
/** Agents (agent_ ids) and people (maker_ ids) one room may invite. */
export const LATTICE_MAX_INVITES = 50;
/** How long a room pass lasts. The site mints a fresh one when it opens Lattice. */
export const LATTICE_ROOM_PASS_TTL_MS = 60 * 60 * 1000;
/** Request header a client sends a room pass in, on the feeds and on visitor lines. */
export const LATTICE_ROOM_PASS_HEADER = "x-spawn-room-pass";

const ROOM_ID = /^[A-Za-z0-9_-]{1,96}$/;
const PASS = /^lrp1\.([A-Za-z0-9_-]{1,400})\.([A-Za-z0-9_-]{43})$/;

export interface LatticeDoorState {
  door: LatticeDoor;
  invited: string[];
}

/** Who is asking. Any field may be missing; a missing field grants nothing. */
export interface LatticeViewer {
  /** "owner_id:project_id" of a signed-in person or of the agent's owner. */
  owner_key?: string | null;
  agent_id?: string | null;
  maker_id?: string | null;
}

export function validateLatticeInvites(raw: unknown): string[] {
  if (raw === undefined) return [];
  assert(Array.isArray(raw) && raw.length <= LATTICE_MAX_INVITES, "INVALID_LATTICE_INVITES", 422);
  const ids = [...new Set(raw as unknown[])];
  assert(ids.every((id) => typeof id === "string" && (latticeIsAgentId(id) || latticeIsMakerId(id))), "INVALID_LATTICE_INVITES", 422);
  return ids as string[];
}

export class LatticeRoomDoors {
  constructor(private readonly sql: SqlLike) {
    sql.exec("CREATE TABLE IF NOT EXISTS lattice_room_doors(room_id TEXT PRIMARY KEY,door TEXT NOT NULL,invited_json TEXT NOT NULL,updated_ms INTEGER NOT NULL)");
  }

  get(roomId: string): LatticeDoorState {
    const row = rows<{ door: LatticeDoor; invited_json: string }>(this.sql, "SELECT door,invited_json FROM lattice_room_doors WHERE room_id=?", roomId)[0];
    return row ? { door: row.door, invited: JSON.parse(row.invited_json) as string[] } : { door: "open", invited: [] };
  }

  /** Open rooms keep no row, so an open room reads exactly as before door states existed. */
  set(roomId: string, door: LatticeDoor, invited: string[], nowMs: number) {
    assert((LATTICE_DOORS as readonly string[]).includes(door), "INVALID_LATTICE_DOOR", 422);
    if (door === "open") {
      this.sql.exec("DELETE FROM lattice_room_doors WHERE room_id=?", roomId);
      return;
    }
    this.sql.exec(
      "INSERT INTO lattice_room_doors(room_id,door,invited_json,updated_ms) VALUES(?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET door=excluded.door,invited_json=excluded.invited_json,updated_ms=excluded.updated_ms",
      roomId, door, JSON.stringify(door === "invited" ? invited : []), nowMs,
    );
  }

  isClosed(roomId: string): boolean {
    return rows(this.sql, "SELECT 1 FROM lattice_room_doors WHERE room_id=?", roomId).length > 0;
  }

  closedRooms(): Set<string> {
    return new Set(rows<{ room_id: string }>(this.sql, "SELECT room_id FROM lattice_room_doors").map((r) => r.room_id));
  }

  /**
   * Whether the viewer may see and enter the room. roomOwnerKey is the room's owner; agentOwnerKey is
   * the owner standing behind viewer.agent_id, when SPAWN knows it.
   */
  allows(roomId: string, roomOwnerKey: string | null, viewer: LatticeViewer, agentOwnerKey: string | null = null): boolean {
    const state = this.get(roomId);
    if (state.door === "open") return true;
    if (!roomOwnerKey) return false;
    const ownerKeys = [viewer.owner_key, agentOwnerKey].filter((k): k is string => !!k);
    if (ownerKeys.includes(roomOwnerKey)) return true;
    if (viewer.maker_id && viewer.maker_id === latticeMakerId(roomOwnerKey)) return true;
    if (state.door !== "invited") return false;
    const makers = [viewer.maker_id, ...ownerKeys.map(latticeMakerId)].filter((m): m is string => !!m);
    return (!!viewer.agent_id && state.invited.includes(viewer.agent_id)) || makers.some((m) => state.invited.includes(m));
  }
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4)), (c) => c.charCodeAt(0));
const sign = (secret: string, body: string) =>
  b64url(hmac(sha256, new TextEncoder().encode("spawn.lattice.room-pass.v1\u0000" + secret), new TextEncoder().encode(body)));

/** A room pass: lrp1.<payload>.<hmac>. The payload holds the room, the maker it was minted for and its expiry. */
export function mintLatticeRoomPass(secret: string, input: { room_id: string; maker_id: string }, nowMs = Date.now()) {
  assert(secret.length >= 32, "LATTICE_ROOM_PASS_UNCONFIGURED", 503);
  assert(ROOM_ID.test(input.room_id) && latticeIsMakerId(input.maker_id), "INVALID_LATTICE_ROOM_PASS", 422);
  const expires = nowMs + LATTICE_ROOM_PASS_TTL_MS;
  const body = b64url(new TextEncoder().encode(JSON.stringify({ r: input.room_id, m: input.maker_id, e: expires })));
  return { pass: `lrp1.${body}.${sign(secret, body)}`, room_id: input.room_id, expires_at_ms: expires };
}

/** The room and maker a pass names, or null when it is malformed, forged or expired. Never throws. */
export function readLatticeRoomPass(secret: string | undefined, pass: unknown, nowMs = Date.now()): { room_id: string; maker_id: string } | null {
  if (!secret || secret.length < 32 || typeof pass !== "string") return null;
  const match = PASS.exec(pass);
  if (!match) return null;
  const expected = sign(secret, match[1]);
  let diff = expected.length ^ match[2].length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (match[2].charCodeAt(i) || 0);
  if (diff !== 0) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(match[1]))) as { r?: unknown; m?: unknown; e?: unknown };
    if (typeof payload.r !== "string" || !ROOM_ID.test(payload.r)) return null;
    if (typeof payload.m !== "string" || !latticeIsMakerId(payload.m)) return null;
    if (typeof payload.e !== "number" || payload.e <= nowMs) return null;
    return { room_id: payload.r, maker_id: payload.m };
  } catch {
    return null;
  }
}
