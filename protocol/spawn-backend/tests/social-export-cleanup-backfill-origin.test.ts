import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { socialExportKey } from "../src/social/export-cleanup";
import { SocialJournal } from "../src/social/journal";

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
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  return { sql, tx };
}

const SCOPE = { owner_id: "owner-1", project_id: "proj-1" };
const TOKEN = "a".repeat(64);
const SHA64 = "b".repeat(64);
const CANONICAL = "https://app.example";
const ISSUED = `${CANONICAL}/_social/media/${TOKEN}`;

describe("social export backfill origin guard", () => {
  it("refuses an origin the exporter refuses without advancing the backfill cursor", async () => {
    const { sql, tx } = makeSqlite();
    const nowMs = 1_700_000_000_000;
    const journal = new SocialJournal(sql, tx, () => nowMs);
    journal.create({
      id: "rev-legacy",
      scope: SCOPE,
      body: { targets: [{ account_id: "acct-1" }], media: [{ url: ISSUED }] },
      request_hash: `sha256:${SHA64}`,
      idempotency_key: "idem-legacy",
      expires_at_ms: nowMs + 60_000,
      export_expires_at_ms: nowMs + 120_000,
      approved: false,
      preview: { url: ISSUED, content_sha256: SHA64 },
      artifact: { artifact_id: "art-1", content_sha256: SHA64 },
      targets: [{ account_id: "acct-1" }],
    });
    // A pre-receipt legacy review: backfill is its only path to a receipt.
    sql.exec("DELETE FROM social_export_receipts");

    // An origin spelling the exporter itself refuses derives no key for
    // any row. That is a configuration failure, not malformed stored
    // data: it must not consume the one-pass backfill cursor, or fixing
    // the origin afterwards could never register this export and the
    // object would leak past its expiry.
    for (const origin of [
      "http://app.example",
      "https://app.example/prefix",
      "https://user@app.example",
      "",
    ]) {
      await expect(journal.exports.backfill(SCOPE, origin)).rejects.toThrow(
        "SOCIAL_EXPORT_ORIGIN_INVALID",
      );
    }
    expect(
      Array.from(sql.exec("SELECT * FROM social_export_backfill")),
    ).toEqual([]);
    expect(
      Array.from(sql.exec("SELECT * FROM social_export_receipts")),
    ).toEqual([]);

    await journal.exports.backfill(SCOPE, CANONICAL);

    const registered = Array.from(
      sql.exec<{ key: string; review_id: string | null; confirmed: number }>(
        "SELECT key, review_id, confirmed FROM social_export_receipts",
      ),
    );
    expect(registered).toEqual([
      {
        key: await socialExportKey(ISSUED, CANONICAL),
        review_id: "rev-legacy",
        confirmed: 1,
      },
    ]);
  });
});
