import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DomainError, type SqlLike } from "../src/common";
import { CreatorPipelineRecords } from "../src/core/creator-pipeline-records";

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

const scope = { owner_id: "owner-1", project_id: "proj-1" };

function seedRun(sql: SqlLike): string {
  const records = new CreatorPipelineRecords(sql, scope);
  records.put("run", "room-1", "run-1", {
    run: {
      run_id: "run-1",
      room_id: "room-1",
      pipeline_id: "pipe-1",
      progression: "automatic",
      state: "running",
      nodes: [],
      revision: 1,
      updated_at: "2026-12-01T00:00:00.000Z",
      automation: { state: "ready", next_attempt_at: 1000 },
    },
  });
  return "run-1";
}

function corruptBody(db: DatabaseSync, kind: string, id: string): void {
  db.prepare("UPDATE creator_records SET body=? WHERE kind=? AND id=?").run(
    "not-json{",
    kind,
    id,
  );
}

describe("CreatorPipelineRecords.read corrupt stored JSON", () => {
  it("read fails closed with CREATOR_RECORD_CORRUPT on corrupt run JSON", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      const runId = seedRun(sql);
      corruptBody(db, "run", runId);
      expect(() => records.read("run", "room-1", runId)).toThrow(
        expect.objectContaining({
          code: "CREATOR_RECORD_CORRUPT",
          status: 500,
        }),
      );
      try {
        records.read("run", "room-1", runId);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).not.toBeInstanceOf(SyntaxError);
      }
    } finally {
      db.close();
    }
  });

  it("read fails closed with CREATOR_RECORD_CORRUPT on corrupt non-run JSON", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      records.put("proposal", "room-1", "prop-1", { title: "hello" });
      corruptBody(db, "proposal", "prop-1");
      expect(() =>
        records.read<{ title: string }>("proposal", "room-1", "prop-1"),
      ).toThrow(
        expect.objectContaining({
          code: "CREATOR_RECORD_CORRUPT",
          status: 500,
        }),
      );
      try {
        records.read<{ title: string }>("proposal", "room-1", "prop-1");
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).not.toBeInstanceOf(SyntaxError);
      }
    } finally {
      db.close();
    }
  });
});
