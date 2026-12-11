import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { SocialJournal, type SocialReview } from "../src/social/journal";
import type { PublisherPost } from "../src/social/publisher-client";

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

function makeReview(): SocialReview {
  return {
    id: "rev-1",
    scope: SCOPE,
    body: { targets: [{ account_id: "acct-1" }], media: [{ url: MEDIA }] },
    request_hash: `sha256:${SHA64}`,
    idempotency_key: "idem-1",
    expires_at_ms: 61_000,
    export_expires_at_ms: 121_000,
    approved: false,
    preview: { url: MEDIA, content_sha256: SHA64 },
    artifact: { artifact_id: "art-1", content_sha256: SHA64 },
    targets: [{ account_id: "acct-1" }],
  };
}

function post(version: number, status: string): PublisherPost {
  return {
    id: "post-1",
    status,
    version,
    publish_at: new Date(0).toISOString(),
    targets: [
      { id: "tgt-1", account_id: "acct-1", platform: "x", status },
    ],
  };
}

describe("SocialJournal same-version observations", () => {
  it("does not let a same-version status flip turn the observation terminal", () => {
    const { sql, tx } = makeSqlite();
    const journal = new SocialJournal(sql, tx, () => 500);
    const review = makeReview();
    journal.create(review);
    journal.approve(SCOPE, review.id, review.request_hash);
    journal.link(SCOPE, review.id, "post-1");

    const stored = () =>
      JSON.parse(
        [...sql.exec<{ body: string }>(
          "SELECT body FROM social_publish_observations WHERE review_id = ?",
          review.id,
        )][0].body,
      ) as { state: string; status: string | null; version: number | null };

    // Version 2 says the post is still queued.
    journal.observe(SCOPE, review.id, journal.beginObservation(SCOPE, review.id), post(2, "queued"));
    expect(stored()).toMatchObject({ state: "active", status: "queued", version: 2 });

    // The same version now claims published. One version is one publisher
    // state: the contradiction must not become the terminal observation
    // that lets the export be cleaned up.
    journal.observe(SCOPE, review.id, journal.beginObservation(SCOPE, review.id), post(2, "published"));
    expect(stored().state).toBe("unknown");
    expect(stored().status).toBe("queued");

    // Re-observing the identical version-2 state restores it, and a newer
    // version may still move the post to terminal.
    journal.observe(SCOPE, review.id, journal.beginObservation(SCOPE, review.id), post(2, "queued"));
    expect(stored()).toMatchObject({ state: "active", status: "queued", version: 2 });
    journal.observe(SCOPE, review.id, journal.beginObservation(SCOPE, review.id), post(3, "published"));
    expect(stored()).toMatchObject({ state: "terminal", status: "published", version: 3 });
  });
});
