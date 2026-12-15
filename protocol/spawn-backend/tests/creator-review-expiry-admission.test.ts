import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { CreatorPipelineRecords } from "../src/core/creator-pipeline-records";

function makeRecords() {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0)
        return stmt.all(...(params as never[])) as T[];
      stmt.run(...(params as never[]));
      return [] as T[];
    },
  };
  return {
    db,
    records: new CreatorPipelineRecords(sql, {
      owner_id: "owner-1",
      project_id: "proj-1",
    }),
  };
}

describe("creator review expiry admission", () => {
  it("refuses a review body whose expires_at pruneReviews can never compare", () => {
    const { db, records } = makeRecords();
    try {
      // pruneReviews deletes by json_extract(body,'$.expires_at')<=now.
      // In SQLite a TEXT/NULL/missing expiry never satisfies that against
      // an integer now, so admitting one stores a review that retention
      // can never prune.
      for (const body of [
        { expires_at: "1000" },
        { expires_at: null },
        {},
        { expires_at: 1.5 },
        { expires_at: 0 },
        { expires_at: -1 },
        { expires_at: true },
      ]) {
        expect(() => records.put("review", "room-1", "rev-1", body)).toThrow(
          expect.objectContaining({
            code: "CREATOR_RECORD_INVALID",
            status: 422,
          }),
        );
      }
      expect(records.count("review", "room-1")).toBe(0);

      records.put("review", "room-1", "rev-old", { expires_at: 1_000 });
      records.put("review", "room-1", "rev-live", { expires_at: 3_000 });
      records.pruneReviews("room-1", 2_000);
      expect(records.count("review", "room-1")).toBe(1);
      expect(records.read("review", "room-1", "rev-live")).toEqual({
        expires_at: 3_000,
      });
    } finally {
      db.close();
    }
  });
});
