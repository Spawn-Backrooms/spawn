import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import {
  SocialJournal,
  type SocialReview,
} from "../src/social/journal";
import type { PublisherPost } from "../src/social/publisher-client";

function makeSqlite(): { sql: SqlLike; tx: <T>(fn: () => T) => T } {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      const upper = query.trimStart().toUpperCase();
      if (upper.startsWith("SELECT")) {
        return stmt.all(...(params as never[])) as T[];
      }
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
const T0 = 1_700_000_000_000;
const MEDIA_URL = `https://app.example/_social/media/${HEX64}`;
const EXPORT_KEY =
  "social-exports/v1/" +
  createHash("sha256").update(HEX64).digest("hex");

function makeReview(
  id: string,
  platforms: [string, string],
): SocialReview {
  const targets = [
    { account_id: "acct-1" },
    { account_id: "acct-2" },
  ];
  return {
    id,
    scope: SCOPE,
    body: {
      targets,
      media: [{ url: MEDIA_URL }],
    },
    request_hash: `sha256:${SHA64}`,
    idempotency_key: "idem-1",
    expires_at_ms: T0 + 60_000,
    export_expires_at_ms: T0 + 120_000,
    approved: false,
    preview: {
      url: MEDIA_URL,
      content_sha256: SHA64,
      expires_at: new Date(T0 + 120_000).toISOString(),
    },
    artifact: { artifact_id: "art-1", content_sha256: SHA64 },
    targets,
  };
}

function publishedPost(platforms: [string, string]): PublisherPost {
  return {
    id: "post-1",
    status: "published",
    version: 1,
    publish_at: "",
    targets: [
      {
        id: "t-1",
        account_id: "acct-1",
        platform: platforms[0] as "x",
        status: "published",
      },
      {
        id: "t-2",
        account_id: "acct-2",
        platform: platforms[1] as "x",
        status: "published",
      },
    ],
  };
}

function observePublished(platforms: [string, string]) {
  const { sql, tx } = makeSqlite();
  let clock = T0;
  const journal = new SocialJournal(sql, tx, () => clock);
  const review = makeReview("rev-1", platforms);
  journal.create(review);
  journal.approve(SCOPE, review.id, review.request_hash);
  journal.link(SCOPE, review.id, "post-1");
  const revision = journal.beginObservation(SCOPE, review.id);
  journal.observe(SCOPE, review.id, revision, publishedPost(platforms));
  clock = T0 + 200_000;
  return journal.referenceState({
    owner_id: SCOPE.owner_id,
    project_id: SCOPE.project_id,
    key: EXPORT_KEY,
    etag: "etag-1",
    expires_at_ms: T0 + 120_000,
    artifact_id: "art-1",
    content_sha256: SHA64,
  });
}

describe("SocialJournal same-platform targets", () => {
  it("records a terminal observation when two accounts publish on the same platform", () => {
    expect(observePublished(["x", "x"])).toBe("inactive");
  });

  it("records a terminal observation when the accounts are on different platforms", () => {
    expect(observePublished(["x", "instagram"])).toBe("inactive");
  });
});
