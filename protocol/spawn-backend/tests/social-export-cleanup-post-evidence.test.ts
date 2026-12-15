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
const REVIEW_EXPIRES = T0 + 30_000;
const HOUR = 3_600_000;
const targets = [{ account_id: "acct-x" }, { account_id: "acct-ig" }];

async function sweep(post: PublisherPost) {
  const { sql, tx } = makeSqlite();
  let now = T0;
  const journal = new SocialJournal(sql, tx, () => now);
  const url = `${ORIGIN}/_social/media/${TOKEN}`;
  const key = (await socialExportKey(url, ORIGIN))!;
  journal.exports.register({ key, url, scope: SCOPE, artifact_id: "art-1", content_sha256: SHA, expires_at_ms: EXPORT_EXPIRES });
  journal.exports.confirm(key, SCOPE);
  journal.create({
    id: "rev-1", scope: SCOPE, body: { media: [{ url }], targets }, request_hash: "h1",
    idempotency_key: "k1", expires_at_ms: REVIEW_EXPIRES, export_expires_at_ms: EXPORT_EXPIRES,
    approved: false, preview: { url, content_sha256: SHA, expires_at: new Date(EXPORT_EXPIRES).toISOString() },
    artifact: { artifact_id: "art-1", content_sha256: SHA }, targets,
  });
  journal.approve(SCOPE, "rev-1", "h1");
  journal.link(SCOPE, "rev-1", "post_1");
  const deleted: string[] = [];
  const shaBytes = Uint8Array.from(SHA.match(/.{2}/g)!.map((h) => parseInt(h, 16))).buffer;
  const cleanup = new SocialExportCleanup({
    scope: SCOPE, origin: ORIGIN, journal,
    bucket: {
      async head(k) {
        if (deleted.includes(String(k))) return null;
        return { key: k, size: 128, checksums: { sha256: shaBytes }, customMetadata: {
          schema: "spawn-social-export-v1", owner_id: SCOPE.owner_id, project_id: SCOPE.project_id,
          artifact_id: "art-1", content_sha256: SHA, expires_at_ms: String(EXPORT_EXPIRES), size_bytes: "128",
        } } as unknown as R2Object;
      },
      async delete(k) { deleted.push(String(k)); },
    },
    publisher: { async request<T>() { return { data: post as T, status: 200, headers: new Headers() }; } } as never,
    now: () => now,
  });
  for (let i = 0; i < 3; i++) {
    now = EXPORT_EXPIRES + 1 + i * HOUR;
    await cleanup.run();
  }
  const receipts = Array.from(sql.exec("SELECT key FROM social_export_receipts")).length;
  return { deleted: deleted.length, receipts };
}

const target = (id: string, account_id: string, platform: string) =>
  ({ id, account_id, platform, status: "published", remote_id: "remote-" + account_id }) as PublisherPost["targets"][number];
const published = (overrides: Partial<PublisherPost> = {}): PublisherPost => ({
  id: "post_1", status: "published", version: 3, publish_at: "",
  targets: [target("target_1", "acct-x", "x"), target("target_2", "acct-ig", "instagram")],
  ...overrides,
});

describe("expired export of an approved, linked post", () => {
  it("deletes the export of a well-formed published post", async () => {
    expect(await sweep(published())).toEqual({ deleted: 1, receipts: 0 });
  });

  // The journal only confirms a post whose targets carry distinct ids on a
  // known platform under a valid version (qualifiedPost). The cleanup sweep
  // deletes the export object on the same evidence, so a malformed post
  // response must confer no deletion authority here either.
  const malformed: [string, PublisherPost][] = [
    ["both targets share one target id", published({
      targets: [target("target_1", "acct-x", "x"), target("target_1", "acct-ig", "instagram")],
    })],
    ["a target names an unknown platform", published({
      targets: [target("target_1", "acct-x", "myspace"), target("target_2", "acct-ig", "instagram")],
    })],
    ["the post version is not a positive integer", published({ version: 0 })],
  ];
  for (const [name, post] of malformed)
    it("keeps the export when " + name, async () => {
      expect(await sweep(post)).toEqual({ deleted: 0, receipts: 1 });
    });
});
