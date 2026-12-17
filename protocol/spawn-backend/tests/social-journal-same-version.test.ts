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

function setup() {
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
  const observe = (version: number, status: string) => {
    const revision = journal.beginObservation(SCOPE, review.id);
    journal.observe(SCOPE, review.id, revision, {
      id: "post-1",
      status,
      version,
      publish_at: new Date(0).toISOString(),
      targets: TARGETS.map((target) => ({
        ...target,
        status,
        ...(status === "published" ? { remote_id: `remote-${target.id}` } : {}),
      })),
    });
    const [row] = sql.exec<{ body: string }>(
      "SELECT body FROM social_publish_observations WHERE review_id = ?",
      review.id,
    );
    return JSON.parse(row.body) as {
      state: string;
      status: string | null;
      version: number | null;
    };
  };
  return { observe };
}

describe("SocialJournal same-version observation", () => {
  it("does not let a conflicting same-version snapshot undo a published post", () => {
    const { observe } = setup();
    expect(observe(2, "published")).toMatchObject({
      state: "terminal",
      status: "published",
      version: 2,
    });
    // Same publisher version, different status: one version is one
    // snapshot, so this is a stale/conflicting replica, not a change.
    const after = observe(2, "queued");
    expect(after.status).toBe("published");
    expect(after.state).not.toBe("active");
  });

  it("still accepts an identical same-version replay and a newer version", () => {
    const { observe } = setup();
    expect(observe(2, "published").state).toBe("terminal");
    expect(observe(2, "published").state).toBe("terminal");
    expect(observe(3, "queued")).toMatchObject({
      state: "active",
      status: "queued",
      version: 3,
    });
  });
});
