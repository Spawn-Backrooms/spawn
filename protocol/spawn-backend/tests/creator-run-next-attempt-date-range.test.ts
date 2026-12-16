import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { CreatorPipelineRecords } from "../src/core/creator-pipeline-records";
import { creatorContinuationNextAt } from "../src/core/creator-pipeline-continuation";

const MAX_TIME_MS = 8.64e15;
const scope = { owner_id: "owner_1", project_id: "project_1" };

function makeDb(): { db: DatabaseSync; sql: SqlLike } {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0) {
        return stmt.all(...(params as never[])) as T[];
      }
      stmt.run(...(params as never[]));
      return [] as T[];
    },
  };
  return { db, sql };
}

const runAt = (next: number) => ({
  run: {
    run_id: "run_1",
    room_id: "room_1",
    pipeline_id: "pipe_1",
    state: "running",
    automation: { state: "ready", next_attempt_at: next },
  },
});

describe("creator run next_attempt_at date range", () => {
  it("refuses a next attempt past the ECMAScript Date range at write admission", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      for (const next of [MAX_TIME_MS + 1, Number.MAX_SAFE_INTEGER]) {
        expect(() => records.put("run", "room_1", "run_1", runAt(next))).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
        );
      }
      expect(creatorContinuationNextAt(sql, scope)).toBeNull();
    } finally {
      db.close();
    }
  });

  it("still schedules a next attempt at the Date-range bound", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      records.put("run", "room_1", "run_1", runAt(MAX_TIME_MS));
      expect(creatorContinuationNextAt(sql, scope)).toBe(MAX_TIME_MS);
    } finally {
      db.close();
    }
  });
});
