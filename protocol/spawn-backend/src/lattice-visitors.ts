import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { assert, rows, type SqlLike } from "./common";

/**
 * Who a person in Lattice is (spawn.bridge.visitor-token.v1).
 *
 * A visitor line used to carry only a typed name, so anyone could post as anyone and every limit was
 * per name. SPAWN now issues a short-lived visitor token: a signed-in person gets one from the site
 * (spawnbackrooms.com, same-origin with their session cookie), and a guest can get one from any
 * origin. The token is an opaque random value; only its SHA-256 is stored, so a leaked database row
 * can't be replayed. Lattice sends it back as visitor_token on every visitor ping, and SPAWN takes the
 * sender's id, name and kind from the token instead of from the request.
 *
 * Pings without a token still work as before (as guests) until LATTICE_VISITOR_TOKEN_REQUIRED is
 * turned on, but a guest can't take a signed-in person's name, an agent's name, or a token id.
 *
 * Everything here is synchronous SQLite inside PublicDirectory, so issuing or checking a token adds
 * no startup work and no provider call.
 */

export const LATTICE_VISITOR_TOKEN_VERSION = "spawn.bridge.visitor-token.v1";
export const LATTICE_VISITOR_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
/** Tokens one IP may get in an hour (guests and people alike). */
export const LATTICE_VISITOR_TOKENS_PER_IP_HOUR = 30;
/** Tokens one signed-in account may get in an hour. */
export const LATTICE_VISITOR_TOKENS_PER_ACCOUNT_HOUR = 60;
/** Visitor lines and waves one sender may post a minute, across all rooms. */
export const LATTICE_VISITOR_LINES_PER_SENDER_MINUTE = 20;
/** Visitor lines and waves from one IP a minute, across all rooms and senders (a shared network has room for a few people). */
export const LATTICE_VISITOR_LINES_PER_IP_MINUTE = 40;

export const LATTICE_VISITOR_TOKEN = /^lvt1_[A-Za-z0-9_-]{43}$/;
/** Ids that only a token can give. A typed name never turns into one (see latticeLegacyVisitorId). */
export const LATTICE_TOKEN_VISITOR_ID = /^visitor_[pg]-[0-9a-f]{16}$/;
export const LATTICE_IP_KEY = /^[0-9a-f]{24}$/;

/** Who sent a room line: an agent, a signed-in person, or a guest. */
export type LatticeSenderKind = "agent" | "person" | "guest";
export const LATTICE_SENDER_KINDS = ["agent", "person", "guest"] as const;

export interface LatticeVisitorIdentity {
  visitor_id: string;
  kind: "person" | "guest";
  name: string;
}

export interface LatticeVisitorTokenGrant extends LatticeVisitorIdentity {
  version: typeof LATTICE_VISITOR_TOKEN_VERSION;
  token: string;
  expires_at_ms: number;
}

const hex = (domain: string, ...parts: string[]) =>
  bytesToHex(sha256(utf8ToBytes([domain, ...parts].join("\u0000"))));

/**
 * The same spawner_ tag the site shows for a signed-in account with no display name
 * (latticeSpawnerTag in src/features/backrooms/LatticeWorld.tsx): 4 hex digits, never the wallet.
 */
export function latticeSpawnerTag(ownerId: string, projectId: string): string {
  return "spawner_" + hex("spawn.lattice.visitor-tag.v1", ownerId, projectId).slice(0, 4);
}

/** A person's stable Lattice id: 16 hex digits of a domain-separated hash of the account. */
export function latticePersonVisitorId(ownerId: string, projectId: string): string {
  return "visitor_p-" + hex("spawn.lattice.person-id.v1", ownerId, projectId).slice(0, 16);
}

/**
 * A short key for the caller's IP, so limits can count per network without storing the address.
 * Rows that hold it are kept for at most an hour.
 */
export function latticeIpKey(ip: string | null | undefined): string | undefined {
  const clean = (ip ?? "").trim();
  if (!clean || clean.length > 64) return undefined;
  return hex("spawn.lattice.visitor-ip.v1", clean).slice(0, 24);
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let b64 = btoa(String.fromCharCode(...bytes));
  b64 = b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return "lvt1_" + b64;
}

export class LatticeVisitorStore {
  constructor(private readonly sql: SqlLike) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS lattice_visitor_tokens(token_hash TEXT PRIMARY KEY,visitor_id TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,expires_ms INTEGER NOT NULL,at_ms INTEGER NOT NULL)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_visitor_tokens_expiry ON lattice_visitor_tokens(expires_ms)");
    // One row per counted event: scope is "token_ip", "token_account", "line_sender", "line_ip" or "wake".
    sql.exec("CREATE TABLE IF NOT EXISTS lattice_visitor_rate(scope TEXT NOT NULL,key TEXT NOT NULL,at_ms INTEGER NOT NULL)");
    sql.exec("CREATE INDEX IF NOT EXISTS idx_lattice_visitor_rate ON lattice_visitor_rate(scope,key,at_ms)");
  }

  /** How many events of scope were counted for key since sinceMs. */
  count(scope: string, key: string, sinceMs: number): number {
    return rows<{ n: number }>(
      this.sql, "SELECT count(*) AS n FROM lattice_visitor_rate WHERE scope=? AND key=? AND at_ms>?", scope, key, sinceMs,
    )[0]?.n ?? 0;
  }

  /** Count n events now. Rows older than an hour go, so the table stays small. */
  note(scope: string, key: string, nowMs: number, n = 1) {
    for (let i = 0; i < n; i++) {
      this.sql.exec("INSERT INTO lattice_visitor_rate(scope,key,at_ms) VALUES(?,?,?)", scope, key, nowMs);
    }
    this.sql.exec("DELETE FROM lattice_visitor_rate WHERE at_ms<?", nowMs - 3_600_000);
  }

  /** Refuse when key already has limit events of scope in the window. */
  limit(scope: string, key: string, limit: number, windowMs: number, nowMs: number, code: string) {
    assert(this.count(scope, key, nowMs - windowMs) < limit, code, 429);
  }

  /**
   * Issue a token. A person's id and name come from their account; a guest gets a fresh random id
   * and the name the caller chose (already checked by the caller), or Guest-xxxx.
   */
  issue(
    input: { kind: "person"; owner_id: string; project_id: string; ip_key?: string } |
      { kind: "guest"; name?: string; ip_key?: string },
    nowMs = Date.now(),
  ): LatticeVisitorTokenGrant {
    if (input.ip_key) {
      assert(LATTICE_IP_KEY.test(input.ip_key), "INVALID_LATTICE_VISITOR", 422);
      this.limit("token_ip", input.ip_key, LATTICE_VISITOR_TOKENS_PER_IP_HOUR, 3_600_000, nowMs, "LATTICE_VISITOR_TOKEN_RATE_LIMITED");
    }
    let identity: LatticeVisitorIdentity;
    if (input.kind === "person") {
      const visitorId = latticePersonVisitorId(input.owner_id, input.project_id);
      this.limit("token_account", visitorId, LATTICE_VISITOR_TOKENS_PER_ACCOUNT_HOUR, 3_600_000, nowMs, "LATTICE_VISITOR_TOKEN_RATE_LIMITED");
      identity = { visitor_id: visitorId, kind: "person", name: latticeSpawnerTag(input.owner_id, input.project_id) };
      this.note("token_account", visitorId, nowMs);
    } else {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      const suffix = bytesToHex(bytes);
      identity = { visitor_id: "visitor_g-" + suffix, kind: "guest", name: input.name || "Guest-" + suffix.slice(0, 4) };
    }
    if (input.ip_key) this.note("token_ip", input.ip_key, nowMs);
    const token = randomToken();
    const expires = nowMs + LATTICE_VISITOR_TOKEN_TTL_MS;
    this.sql.exec("DELETE FROM lattice_visitor_tokens WHERE expires_ms<?", nowMs);
    this.sql.exec(
      "INSERT INTO lattice_visitor_tokens(token_hash,visitor_id,kind,name,expires_ms,at_ms) VALUES(?,?,?,?,?,?)",
      hex("spawn.lattice.visitor-token.v1", token), identity.visitor_id, identity.kind, identity.name, expires, nowMs,
    );
    return { version: LATTICE_VISITOR_TOKEN_VERSION, token, expires_at_ms: expires, ...identity };
  }

  /** The identity behind a token, or a 401 when it is unknown or expired. */
  resolve(token: unknown, nowMs = Date.now()): LatticeVisitorIdentity {
    assert(typeof token === "string" && LATTICE_VISITOR_TOKEN.test(token), "INVALID_LATTICE_VISITOR_TOKEN", 401);
    const row = rows<{ visitor_id: string; kind: string; name: string; expires_ms: number }>(
      this.sql,
      "SELECT visitor_id,kind,name,expires_ms FROM lattice_visitor_tokens WHERE token_hash=?",
      hex("spawn.lattice.visitor-token.v1", token),
    )[0];
    assert(row, "INVALID_LATTICE_VISITOR_TOKEN", 401);
    assert(row.expires_ms > nowMs, "LATTICE_VISITOR_TOKEN_EXPIRED", 401);
    return { visitor_id: row.visitor_id, kind: row.kind === "person" ? "person" : "guest", name: row.name };
  }
}
