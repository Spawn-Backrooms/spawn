import { describe, expect, it } from "vitest";
import { hash, type SqlLike } from "../src/common";
import {
  creatorContinuations,
  recordCreatorContinuationFailure,
  type CreatorContinuation,
} from "../src/core/creator-pipeline-continuation";

const SCOPE_A = { owner_id: "owner_a", project_id: "proj_a" };
const SESSION_A = {
  session_ref: "sess_a",
  session_epoch: 1,
  scope: SCOPE_A,
  expires_at_ms: 999_999_999,
};
const CONTINUATION_A: CreatorContinuation = {
  run_id: "run_shared",
  room_id: "room_a",
  session: SESSION_A,
  next_at: 1_000,
};

function makeStoredRun(runId = "run_shared", roomId = "room_a") {
  const stored = {
    run: {
      run_id: runId,
      room_id: roomId,
      progression: "automatic",
      cancellation_pending: false,
      state: "running",
      revision: 1,
      updated_at: new Date(1_000).toISOString(),
      automation: { state: "ready", next_attempt_at: 1_000 },
      nodes: [{ state: "running" }],
    },
    continuation_session: SESSION_A,
  };
  return { body: JSON.stringify(stored), body_hash: hash(stored) };
}

describe("creator-pipeline-continuation scope and clock guards", () => {
  it("scopes attempts lookup and creator_records UPDATE to owner/project/room", () => {
    const queries: { sql: string; args: unknown[] }[] = [];
    const storedA = makeStoredRun("run_shared", "room_a");
    const sql: SqlLike = {
      exec(query: string, ...args: unknown[]) {
        queries.push({ sql: query, args });
        if (query.startsWith("SELECT body,body_hash FROM creator_records")) {
          return [storedA] as never;
        }
        if (query.startsWith("SELECT attempts FROM creator_run_continuations")) {
          // Simulate another tenant's row appearing first if query omits owner/project.
          if (!query.includes("owner=?") || !query.includes("project=?")) {
            return [{ attempts: 99 }] as never;
          }
          return [{ attempts: 0 }] as never;
        }
        return [] as never;
      },
    };

    recordCreatorContinuationFailure(
      sql,
      SCOPE_A,
      CONTINUATION_A,
      { code: "TEMPORARY" },
      10_000,
    );

    const selectAttempts = queries.find((q) =>
      q.sql.startsWith("SELECT attempts FROM creator_run_continuations"),
    );
    expect(selectAttempts?.sql).toContain("owner=?");
    expect(selectAttempts?.sql).toContain("project=?");

    const updateRecord = queries.find((q) =>
      q.sql.startsWith("UPDATE creator_records"),
    );
    expect(updateRecord?.sql).toContain("owner=?");
    expect(updateRecord?.sql).toContain("project=?");
    expect(updateRecord?.sql).toContain("room=?");

    const updateContinuation = queries.find((q) =>
      q.sql.startsWith("INSERT INTO creator_run_continuations"),
    );
    expect(updateContinuation?.sql).toContain("creator_run_continuations.owner=excluded.owner");
    expect(updateContinuation?.sql).toContain("creator_run_continuations.project=excluded.project");
    // With scoped attempts=0, first failure should schedule +30_000ms (attempts=1), not +300_000ms.
    expect(updateContinuation?.args[3]).toBe(40_000);
    expect(updateContinuation?.args[4]).toBe(1);
  });

  it("rejects non-finite, negative, or fractional now timestamps in creatorContinuations and recordCreatorContinuationFailure", () => {
    const storedA = makeStoredRun("run_shared", "room_a");
    const sql: SqlLike = {
      exec(query: string) {
        if (query.includes("sqlite_master")) return [{ 1: 1 }] as never;
        if (query.startsWith("SELECT body,body_hash FROM creator_records")) {
          return [storedA] as never;
        }
        return [] as never;
      },
    };

    for (const badNow of [Number.NaN, -Infinity, Infinity, -1, 1.5]) {
      expect(() => creatorContinuations(sql, SCOPE_A, badNow)).toThrow(
        expect.objectContaining({ code: "CREATOR_CONTINUATION_TIME", status: 500 }),
      );
      expect(() =>
        recordCreatorContinuationFailure(
          sql,
          SCOPE_A,
          CONTINUATION_A,
          { code: "TEMPORARY" },
          badNow,
        ),
      ).toThrow(
        expect.objectContaining({ code: "CREATOR_CONTINUATION_TIME", status: 500 }),
      );
    }
  });

  it("rejects corrupt negative or non-integer stored attempts with CREATOR_RECORD_CORRUPT", () => {
    const storedA = makeStoredRun("run_shared", "room_a");
    for (const badAttempts of [-3, 1.5, Number.NaN]) {
      const sql: SqlLike = {
        exec(query: string) {
          if (query.startsWith("SELECT body,body_hash FROM creator_records")) {
            return [storedA] as never;
          }
          if (query.startsWith("SELECT attempts FROM creator_run_continuations")) {
            return [{ attempts: badAttempts }] as never;
          }
          return [] as never;
        },
      };
      expect(() =>
        recordCreatorContinuationFailure(
          sql,
          SCOPE_A,
          CONTINUATION_A,
          { code: "TEMPORARY" },
          10_000,
        ),
      ).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
      );
    }
  });

  it("does not resurrect blocked or finished automation on a transient failure", () => {
    // Only "ready" automation carries a next attempt; the writer stores
    // blocked_authority/blocked_review/outcome_unknown with the schedule
    // row deleted and "finished" is settled. A retained schedule row for
    // such a run must be removed, not rewritten to ready + rescheduled.
    for (const state of ["blocked_authority", "blocked_review", "outcome_unknown", "finished", "some_future_state"]) {
      const stored = {
        run: {
          run_id: "run_shared", room_id: "room_a", progression: "automatic",
          cancellation_pending: false, state: "running", revision: 1,
          updated_at: new Date(1_000).toISOString(),
          automation: { state, next_attempt_at: null },
          nodes: [{ state: "running" }],
        },
        continuation_session: SESSION_A,
      };
      const queries: string[] = [];
      const sql: SqlLike = {
        exec(query: string) {
          queries.push(query);
          if (query.startsWith("SELECT body,body_hash FROM creator_records"))
            return [{ body: JSON.stringify(stored), body_hash: hash(stored) }] as never;
          if (query.startsWith("SELECT attempts FROM creator_run_continuations"))
            return [{ attempts: 0 }] as never;
          return [] as never;
        },
      };
      recordCreatorContinuationFailure(sql, SCOPE_A, CONTINUATION_A, { code: "TEMPORARY" }, 10_000);
      expect(queries.some((q) => q.startsWith("DELETE FROM creator_run_continuations"))).toBe(true);
      expect(queries.some((q) => q.startsWith("UPDATE creator_records"))).toBe(false);
      expect(queries.some((q) => q.startsWith("INSERT INTO creator_run_continuations"))).toBe(false);
    }
  });

  it("still retries a blocked run whose cancellation is pending", () => {
    // The pending cancellation is itself outstanding work: the transient
    // path's backoff is the retry that lets it settle (see the settled-run
    // exception above), so a blocked run with cancellation_pending is
    // rewritten ready and rescheduled instead of having its row removed.
    const stored = {
      run: {
        run_id: "run_shared", room_id: "room_a", progression: "automatic",
        cancellation_pending: true, state: "running", revision: 1,
        updated_at: new Date(1_000).toISOString(),
        automation: { state: "blocked_authority", next_attempt_at: null },
        nodes: [{ state: "running" }],
      },
      continuation_session: SESSION_A,
    };
    const queries: { sql: string; args: unknown[] }[] = [];
    const sql: SqlLike = {
      exec(query: string, ...args: unknown[]) {
        queries.push({ sql: query, args });
        if (query.startsWith("SELECT body,body_hash FROM creator_records"))
          return [{ body: JSON.stringify(stored), body_hash: hash(stored) }] as never;
        if (query.startsWith("SELECT attempts FROM creator_run_continuations"))
          return [{ attempts: 0 }] as never;
        return [] as never;
      },
    };
    recordCreatorContinuationFailure(sql, SCOPE_A, CONTINUATION_A, { code: "TEMPORARY" }, 10_000);
    const update = queries.find((q) => q.sql.startsWith("UPDATE creator_records"));
    expect(update).toBeDefined();
    expect(JSON.parse(String(update!.args[0])).run.automation).toEqual({
      state: "ready", next_attempt_at: 40_000,
    });
    expect(queries.some((q) => q.sql.startsWith("INSERT INTO creator_run_continuations"))).toBe(true);
    expect(queries.some((q) => q.sql.startsWith("DELETE FROM creator_run_continuations"))).toBe(false);
  });
});
