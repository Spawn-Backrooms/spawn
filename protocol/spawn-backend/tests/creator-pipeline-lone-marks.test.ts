import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SqlLike } from "../src/common";
import { CreatorPipelineRecords } from "../src/core/creator-pipeline-records";

function makeRecords() {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0) return stmt.all(...(params as never[])) as T[];
      stmt.run(...(params as never[]));
      return [] as T[];
    },
  };
  return { db, records: new CreatorPipelineRecords(sql, { owner_id: "owner-1", project_id: "proj-1" }) };
}

describe("creator pipeline record pipeline_id lone combining marks", () => {
  it("rejects a pipeline_id of only lone combining marks", () => {
    const { db, records } = makeRecords();
    try {
      // U+0301 combining acute (Mn), U+20D0 combining harpoon (Me):
      // without a base character they render as nothing.
      for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
        expect(() => records.put("run", "room-1", "r-blank", { run: { pipeline_id: blank } }))
          .toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      }
    } finally { db.close(); }
  });
  it("accepts marks attached to a base character", () => {
    const { db, records } = makeRecords();
    try {
      expect(() => records.put("run", "room-1", "r1", { run: { pipeline_id: "pipe-e\u0301" } })).not.toThrow();
    } finally { db.close(); }
  });
});
