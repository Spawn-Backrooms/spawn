import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { SocialJournal, type SocialReview } from "../src/social/journal";

function makeSqlite(): { sql: SqlLike; tx: <T>(fn: () => T) => T } {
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
    try {
      const res = fn();
      db.exec("COMMIT");
      return res;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  return { sql, tx };
}

const SCOPE = { owner_id: "owner-1", project_id: "proj-1" };
const HEX64 = "a".repeat(64);
const SHA64 = "b".repeat(64);
const MEDIA = `https://app.example/_social/media/${HEX64}`;
const TARGETS = [
  { id: "t-1", account_id: "acct-1", platform: "x" },
  { id: "t-2", account_id: "acct-2", platform: "instagram" },
] as const;

function observe(status: string, targetStatuses: [string, string]): string {
  const { sql, tx } = makeSqlite();
  const journal = new SocialJournal(sql, tx, () => 500);
  const targets = TARGETS.map(({ account_id }) => ({ account_id }));
  const review: SocialReview = {
    id: "rev-1",
    scope: SCOPE,
    body: { targets, media: [{ url: MEDIA }] },
    request_hash: `sha256:${SHA64}`,
    idempotency_key: "idem-1",
    expires_at_ms: 1_700_000_000_000,
    export_expires_at_ms: 1_700_000_060_000,
    approved: false,
    preview: { url: MEDIA, content_sha256: SHA64 },
    artifact: { artifact_id: "art-1", content_sha256: SHA64 },
    targets,
  };
  journal.create(review);
  journal.approve(SCOPE, review.id, review.request_hash);
  journal.link(SCOPE, review.id, "post-1");
  const revision = journal.beginObservation(SCOPE, review.id);
  journal.observe(SCOPE, review.id, revision, {
    id: "post-1",
    status,
    version: 1,
    publish_at: new Date(0).toISOString(),
    targets: TARGETS.map((target, index) => ({
      ...target,
      status: targetStatuses[index],
    })),
  });
  const [row] = sql.exec<{ body: string }>(
    "SELECT body FROM social_publish_observations WHERE review_id = ?",
    review.id,
  );
  return (JSON.parse(row.body) as { state: string }).state;
}

describe("SocialJournal cancelled post observation", () => {
  // Export cleanup treats a cancelled post as finished because the
  // publisher moves no target out of "cancelled". The journal must agree,
  // or referenceState keeps the export "unknown" (retained) forever.
  it("records a fully cancelled post as terminal", () => {
    expect(observe("cancelled", ["cancelled", "cancelled"])).toBe("terminal");
  });

  it("does not call a cancelled post with a published target terminal", () => {
    expect(observe("cancelled", ["published", "cancelled"])).not.toBe(
      "terminal",
    );
  });
});
