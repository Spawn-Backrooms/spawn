import { describe, expect, it } from "vitest";
import { hash, type SqlLike } from "../src/common";
import {
  recordCreatorContinuationFailure,
  type CreatorContinuation,
} from "../src/core/creator-pipeline-continuation";

// creatorContinuations refuses a clock past the ECMAScript Date range, so
// recording a failure near that boundary must not schedule the retry past
// it: a due time beyond MAX_TIME_MS could never become due.
const SCOPE = { owner_id: "owner_a", project_id: "proj_a" };
const SESSION = {
  session_ref: "sess_a",
  session_epoch: 1,
  scope: SCOPE,
  expires_at_ms: 999_999_999,
};
const CONTINUATION: CreatorContinuation = {
  run_id: "run_a",
  room_id: "room_a",
  session: SESSION,
  next_at: 1_000,
};
const MAX_TIME_MS = 8.64e15;

function fakeSql(writes: unknown[][]): SqlLike {
  const stored = {
    run: {
      run_id: "run_a",
      room_id: "room_a",
      progression: "automatic",
      cancellation_pending: false,
      state: "running",
      revision: 1,
      updated_at: new Date(1_000).toISOString(),
      automation: { state: "ready", next_attempt_at: 1_000 },
      nodes: [{ state: "running" }],
    },
    continuation_session: SESSION,
  };
  const row = { body: JSON.stringify(stored), body_hash: hash(stored) };
  return {
    exec(query: string, ...args: unknown[]) {
      if (query.startsWith("SELECT body,body_hash FROM creator_records"))
        return [row] as never;
      if (query.startsWith("SELECT attempts FROM creator_run_continuations"))
        return [{ attempts: 0 }] as never;
      writes.push([query, ...args]);
      return [] as never;
    },
  };
}

describe("creator continuation next attempt at the Date-range boundary", () => {
  it("saturates the retry due time at the last representable time", () => {
    for (const now of [MAX_TIME_MS - 1_000, MAX_TIME_MS]) {
      const writes: unknown[][] = [];
      recordCreatorContinuationFailure(
        fakeSql(writes),
        SCOPE,
        CONTINUATION,
        { code: "TEMPORARY" },
        now,
      );
      const record = writes.find(([query]) =>
        String(query).startsWith("UPDATE creator_records"),
      );
      expect(JSON.parse(String(record?.[1])).run.automation).toEqual({
        state: "ready",
        next_attempt_at: MAX_TIME_MS,
      });
      const schedule = writes.find(([query]) =>
        String(query).startsWith("INSERT INTO creator_run_continuations"),
      );
      // due_at is the fourth bound value in the schedule upsert.
      expect(schedule?.[4]).toBe(MAX_TIME_MS);
    }
  });
});
