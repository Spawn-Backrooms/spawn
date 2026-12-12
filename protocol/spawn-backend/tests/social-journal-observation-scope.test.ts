import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import {
  SocialJournal,
  SocialJournalError,
  type SocialReview,
} from "../src/social/journal";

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

describe("SocialJournal observation save scope fence", () => {
  it("fails closed instead of returning a revision it did not persist", () => {
    const { sql, tx } = makeSqlite();
    const journal = new SocialJournal(sql, tx, () => 500);
    const targets = [{ account_id: "acct-1" }];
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
    // A stored observation row for this review under another scope: the
    // upsert's scope fence updates zero rows. beginObservation must not
    // hand back a durable revision that was never written, or observe()
    // silently drops every later publisher state.
    sql.exec(
      "INSERT INTO social_publish_observations VALUES(?,?,?,?,?)",
      review.id,
      "other-owner",
      "other-project",
      "{}",
      "stale",
    );
    let caught: unknown;
    try {
      journal.beginObservation(SCOPE, review.id);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(SocialJournalError);
    expect((caught as SocialJournalError).code).toBe(
      "SOCIAL_OBSERVATION_INTEGRITY_FAILED",
    );
  });
});
