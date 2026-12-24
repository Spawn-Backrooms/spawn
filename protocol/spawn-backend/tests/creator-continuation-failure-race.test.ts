import { describe, expect, it } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { CreatorPipelineRecords } from "../src/core/creator-pipeline-records";
import {
  creatorContinuationNextAt,
  creatorContinuations,
  recordCreatorContinuationFailure,
} from "../src/core/creator-pipeline-continuation";
import type { SqlLike } from "../src/common";

const scope = { owner_id: "owner", project_id: "project" };
const session = {
  session_ref: "sess_1",
  session_epoch: 1,
  scope,
  expires_at_ms: 999_999_999,
};
const DUE = 1_000;
const NOW = 10_000;

describe("creator continuation failure recording race", () => {
  it("does not reschedule when a concurrent save wins the body_hash compare-and-swap", () => {
    const db = new DatabaseSync(":memory:");
    let raced = false;
    const sql: SqlLike = {
      exec<T>(query: string, ...args: unknown[]): T[] {
        if (!raced && query.startsWith("UPDATE creator_records SET body=?")) {
          raced = true;
          // A concurrent save lands between the failure handler's read and
          // its guarded update, so the update matches no row.
          db.prepare(
            "UPDATE creator_records SET body_hash='concurrent-save' WHERE kind='run' AND id='run_1'",
          ).run();
        }
        const statement = db.prepare(query);
        if (/^\s*(SELECT|PRAGMA)/i.test(query))
          return statement.all(...(args as SQLInputValue[])) as T[];
        statement.run(...(args as SQLInputValue[]));
        return [];
      },
    };
    const records = new CreatorPipelineRecords(sql, scope);
    records.put("run", "room_1", "run_1", {
      run: {
        run_id: "run_1",
        pipeline_id: "pipe_1",
        room_id: "room_1",
        revision: 1,
        state: "running",
        progression: "automatic",
        cancellation_pending: false,
        automation: { state: "ready", next_attempt_at: DUE },
        nodes: [{ node_id: "gen_1", state: "running" }],
        updated_at: new Date(DUE).toISOString(),
      },
      continuation_session: session,
    });
    const due = creatorContinuations(sql, scope, NOW);
    expect(due).toHaveLength(1);
    recordCreatorContinuationFailure(sql, scope, due[0], { code: "TEMPORARY" }, NOW);
    // The stale failure copy never landed, so its backoff must not move the
    // schedule row either: the continuation stays due at its original time
    // for the state that is actually stored.
    expect(creatorContinuationNextAt(sql, scope)).toBe(DUE);
    db.close();
  });
});
