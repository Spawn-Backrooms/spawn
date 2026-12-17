import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { SocialExportCleanup } from "../src/social/export-cleanup";
import { SocialJournal } from "../src/social/journal";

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
const MAX_TIME_MS = 8.64e15;

describe("social export cleanup deadline saturation", () => {
  it("does not strand a receipt whose recheck deadline is past the Date range", async () => {
    const { sql, tx } = makeSqlite();
    const journal = new SocialJournal(sql, tx, () => MAX_TIME_MS);
    const key = `social-exports/v1/${HEX64}`;

    journal.exports.register({
      key,
      url: `https://app.example/_social/media/${HEX64}`,
      scope: SCOPE,
      artifact_id: "art-1",
      content_sha256: SHA64,
      expires_at_ms: MAX_TIME_MS,
    });
    // Simulate a receipt deferred by the old now + RECHECK_MS arithmetic
    // at the largest accepted clock value. No accepted clock can ever
    // reach this stored deadline, so waiting would strand the receipt.
    sql.exec(
      "UPDATE social_export_receipts SET next_check_at_ms = ? WHERE key = ?",
      MAX_TIME_MS + 3_600_000,
      key,
    );

    const deletedKeys: string[] = [];
    const cleanup = new SocialExportCleanup({
      scope: SCOPE,
      origin: "https://app.example",
      journal,
      bucket: {
        async head() {
          return null;
        },
        async delete(k) {
          deletedKeys.push(String(k));
        },
      },
      now: () => MAX_TIME_MS,
    });

    // The unconfirmed receipt is retained (its object is missing), but it
    // is scanned again and re-deferred at a representable time instead of
    // being stranded past the Date range.
    const first = await cleanup.run();
    expect(first.scanned).toBe(1);
    expect(first.deleted).toBe(0);
    expect(first.completed).toBe(0);
    expect(first.next_at_ms).toBe(MAX_TIME_MS);
    expect(deletedKeys).toEqual([]);
    const row = Array.from(
      sql.exec<{ next_check_at_ms: number }>(
        "SELECT next_check_at_ms FROM social_export_receipts WHERE key = ?",
        key,
      ),
    )[0];
    expect(row?.next_check_at_ms).toBe(MAX_TIME_MS);

    const second = await cleanup.run();
    expect(second.scanned).toBe(1);
    expect(second.next_at_ms).toBe(MAX_TIME_MS);
  });
});
