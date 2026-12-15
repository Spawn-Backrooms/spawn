import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { SocialExportCleanup, socialExportKey } from "../src/social/export-cleanup";
import { SocialJournal } from "../src/social/journal";
import type { PublisherPost } from "../src/social/publisher-client";

function makeSqlite() {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      if (query.trimStart().toUpperCase().startsWith("SELECT"))
        return stmt.all(...(params as never[])) as T[];
      stmt.run(...(params as never[]));
      return [] as T[];
    },
  };
  const tx = <T>(fn: () => T): T => {
    db.exec("BEGIN");
    try { const r = fn(); db.exec("COMMIT"); return r; }
    catch (e) { db.exec("ROLLBACK"); throw e; }
  };
  return { sql, tx };
}

const SCOPE = { owner_id: "owner-1", project_id: "proj-1" };
const ORIGIN = "https://app.example";
const TOKEN = "a".repeat(64);
const SHA = "b".repeat(64);
const T0 = 1_700_000_000_000;
const EXPORT_EXPIRES = T0 + 60_000;
const targets = [{ account_id: "acct-x" }, { account_id: "acct-ig" }];

// The publisher request body is what the publisher acts on; the top-level
// targets copy is what cleanup compares the post against. When the body
// names a target the copy does not, that target may still fetch the export.
async function sweep(bodyTargets: { account_id: string }[]) {
  const { sql, tx } = makeSqlite();
  const journal = new SocialJournal(sql, tx, () => T0);
  const url = `${ORIGIN}/_social/media/${TOKEN}`;
  const key = (await socialExportKey(url, ORIGIN))!;
  journal.exports.register({ key, url, scope: SCOPE, artifact_id: "art-1", content_sha256: SHA, expires_at_ms: EXPORT_EXPIRES });
  journal.exports.confirm(key, SCOPE);
  journal.create({
    id: "rev-1", scope: SCOPE, body: { media: [{ url }], targets: bodyTargets }, request_hash: "h1",
    idempotency_key: "k1", expires_at_ms: T0 + 30_000, export_expires_at_ms: EXPORT_EXPIRES,
    approved: false, preview: { url, content_sha256: SHA, expires_at: new Date(EXPORT_EXPIRES).toISOString() },
    artifact: { artifact_id: "art-1", content_sha256: SHA }, targets,
  });
  journal.approve(SCOPE, "rev-1", "h1");
  journal.link(SCOPE, "rev-1", "post_1");
  const post: PublisherPost = {
    id: "post_1", status: "published", version: 3, publish_at: "",
    targets: [
      { id: "target_1", account_id: "acct-x", platform: "x", status: "published", remote_id: "1" },
      { id: "target_2", account_id: "acct-ig", platform: "instagram", status: "published", remote_id: "2" },
    ] as PublisherPost["targets"],
  };
  const deleted: string[] = [];
  const shaBytes = Uint8Array.from(SHA.match(/.{2}/g)!.map((h) => parseInt(h, 16))).buffer;
  const cleanup = new SocialExportCleanup({
    scope: SCOPE, origin: ORIGIN, journal,
    bucket: {
      async head(k) {
        return { key: k, size: 128, checksums: { sha256: shaBytes }, customMetadata: {
          schema: "spawn-social-export-v1", owner_id: SCOPE.owner_id, project_id: SCOPE.project_id,
          artifact_id: "art-1", content_sha256: SHA, expires_at_ms: String(EXPORT_EXPIRES), size_bytes: "128",
        } } as unknown as R2Object;
      },
      async delete(k) { deleted.push(String(k)); },
    },
    publisher: { async request<T>() { return { data: post as T, status: 200, headers: new Headers() }; } } as never,
    now: () => EXPORT_EXPIRES + 1,
  });
  const result = await cleanup.run();
  const receipts = Array.from(sql.exec("SELECT key FROM social_export_receipts")).length;
  return { deleted: deleted.length, receipts, completed: result.completed };
}

describe("expired export whose request body targets disagree with the review targets", () => {
  it("deletes when the body targets are the review targets", async () => {
    expect(await sweep(targets)).toEqual({ deleted: 1, receipts: 0, completed: 1 });
  });

  it("retains when the body names a target the review copy does not", async () => {
    expect(await sweep([...targets, { account_id: "acct-tt" }]))
      .toEqual({ deleted: 0, receipts: 1, completed: 0 });
  });

  it("retains when the body targets are a different set of accounts", async () => {
    expect(await sweep([{ account_id: "acct-x" }, { account_id: "acct-tt" }]))
      .toEqual({ deleted: 0, receipts: 1, completed: 0 });
  });
});
