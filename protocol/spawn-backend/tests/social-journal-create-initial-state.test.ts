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
const SHA64 = "b".repeat(64);

function makeReview(id: string, media = "a".repeat(64)): SocialReview {
  const url = `https://app.example/_social/media/${media}`;
  return {
    id,
    scope: SCOPE,
    body: { targets: [{ account_id: "acct-1" }], media: [{ url }] },
    request_hash: `sha256:${SHA64}`,
    idempotency_key: `idem-${id}`,
    expires_at_ms: 1_000,
    export_expires_at_ms: 61_000,
    approved: false,
    preview: { url, content_sha256: SHA64 },
    artifact: { artifact_id: "art-1", content_sha256: SHA64 },
    targets: [{ account_id: "acct-1" }],
  };
}

describe("SocialJournal.create initial state", () => {
  it("refuses a review created already approved or already linked to a post", () => {
    // approved/post_id are the stored shape after approve()/link(), whose
    // hash, expiry and one-review-per-post checks are the only gates.
    // Creating a review in that state skips both gates, and the body then
    // claims a post_id the post_id column never recorded, so post()
    // cannot find it and a second review can link the same post.
    const { sql, tx } = makeSqlite();
    const journal = new SocialJournal(sql, tx, () => 500);

    expect(() =>
      journal.create({ ...makeReview("rev-a"), approved: true }),
    ).toThrowError(
      expect.objectContaining({ code: "SOCIAL_REVIEW_CONFLICT", status: 409 }),
    );
    expect(journal.get(SCOPE, "rev-a")).toBeNull();

    expect(() =>
      journal.create({ ...makeReview("rev-b", "c".repeat(64)), post_id: "post-1" }),
    ).toThrowError(
      expect.objectContaining({ code: "SOCIAL_REVIEW_CONFLICT", status: 409 }),
    );
    expect(journal.get(SCOPE, "rev-b")).toBeNull();
    expect(journal.post(SCOPE, "post-1")).toBeNull();
  });

  it("still runs the normal create, approve and link flow", () => {
    const { sql, tx } = makeSqlite();
    const journal = new SocialJournal(sql, tx, () => 500);
    const review = makeReview("rev-a");
    journal.create(review);
    journal.approve(SCOPE, "rev-a", review.request_hash);
    journal.link(SCOPE, "rev-a", "post-1");
    expect(journal.post(SCOPE, "post-1")?.id).toBe("rev-a");
  });
});
