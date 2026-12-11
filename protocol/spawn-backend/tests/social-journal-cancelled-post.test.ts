import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { SocialJournal, type SocialReview } from "../src/social/journal";

const SCOPE = { owner_id: "owner-1", project_id: "proj-1" };
const TOKEN = "a".repeat(64);
const SHA64 = "b".repeat(64);
const MEDIA = `https://app.example/_social/media/${TOKEN}`;
const EXPORT_EXPIRES = 61_000;

function setup() {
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
  let now = 500;
  const journal = new SocialJournal(sql, tx, () => now);
  const review: SocialReview = {
    id: "rev-1",
    scope: SCOPE,
    body: { targets: [{ account_id: "acct-1" }], media: [{ url: MEDIA }] },
    request_hash: `sha256:${SHA64}`,
    idempotency_key: "idem-1",
    expires_at_ms: 1_000,
    export_expires_at_ms: EXPORT_EXPIRES,
    approved: false,
    preview: {
      url: MEDIA,
      content_sha256: SHA64,
      expires_at: new Date(EXPORT_EXPIRES).toISOString(),
    },
    artifact: { artifact_id: "art-1", content_sha256: SHA64 },
    targets: [{ account_id: "acct-1" }],
  };
  journal.create(review);
  journal.approve(SCOPE, review.id, review.request_hash);
  journal.link(SCOPE, review.id, "post-1");
  const observe = (status: string, targetStatus: string) =>
    journal.observe(SCOPE, review.id, journal.beginObservation(SCOPE, review.id), {
      id: "post-1",
      status,
      version: 1,
      publish_at: new Date(0).toISOString(),
      targets: [
        { id: "t-1", account_id: "acct-1", platform: "x", status: targetStatus },
      ],
    });
  const state = () => {
    const [row] = sql.exec<{ body: string }>(
      "SELECT body FROM social_publish_observations WHERE review_id = ?",
      review.id,
    );
    return (JSON.parse(row.body) as { state: string }).state;
  };
  const referenceState = () => {
    now = EXPORT_EXPIRES + 1;
    return journal.referenceState({
      ...SCOPE,
      key:
        "social-exports/v1/" +
        createHash("sha256").update(TOKEN).digest("hex"),
      etag: "etag-1",
      expires_at_ms: EXPORT_EXPIRES,
      artifact_id: "art-1",
      content_sha256: SHA64,
    });
  };
  return { observe, state, referenceState };
}

describe("SocialJournal cancelled post observation", () => {
  it("treats a wholly cancelled post as terminal so its expired export is inactive", () => {
    const { observe, state, referenceState } = setup();
    observe("cancelled", "cancelled");
    expect(state()).toBe("terminal");
    expect(referenceState()).toBe("inactive");
  });

  it.each([
    ["cancelled", "queued"],
    ["cancelled", "failed"],
    ["partially_published", "cancelled"],
  ])("keeps %s/%s non-terminal", (status, targetStatus) => {
    const { observe, state, referenceState } = setup();
    observe(status, targetStatus);
    expect(state()).not.toBe("terminal");
    expect(referenceState()).not.toBe("inactive");
  });
});
