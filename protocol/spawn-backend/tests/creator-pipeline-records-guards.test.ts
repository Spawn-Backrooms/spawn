import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DomainError, hash, type SqlLike } from "../src/common";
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

describe("creator-pipeline-records guards", () => {
  it("rejects negative retainedEvidenceBytes and corrupt archive usage in archive()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope, 50);
      const largePayload = { proposal_id: "p1", text: "x".repeat(120) };
      records.put("proposal", "room-1", "p1", largePayload);

      // Negative retainedEvidenceBytes must not shrink size below archiveBytes cap
      expect(() =>
        records.archive("proposal", "room-1", "p1", largePayload, "2026-12-01T00:00:00.000Z", -140),
      ).toThrow(expect.objectContaining({ code: "CREATOR_ARCHIVE_CAPACITY", status: 409 }));

      // Corrupt negative usage in creator_archive_usage must fail closed
      const small = { proposal_id: "p2", text: "ok" };
      records.put("proposal", "room-1", "p2", small);
      db.prepare("INSERT INTO creator_archive_usage VALUES(?,?,?)").run(
        scope.owner_id,
        scope.project_id,
        -1000,
      );
      expect(() =>
        records.archive("proposal", "room-1", "p2", small, "2026-12-01T00:00:00.000Z", 0),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }));
    } finally {
      db.close();
    }
  });

  it("throws DomainError 409 CREATOR_RECORD_ARCHIVED when archiving an already-archived record", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope, 10_000);
      const prop = { proposal_id: "p1", ok: true };
      records.put("proposal", "room-1", "p1", prop);
      records.archive("proposal", "room-1", "p1", prop, "2026-12-01T00:00:00.000Z");

      let caught: unknown;
      try {
        records.archive("proposal", "room-1", "p1", prop, "2026-12-01T00:01:00.000Z");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DomainError);
      expect((caught as DomainError).code).toBe("CREATOR_RECORD_ARCHIVED");
      expect((caught as DomainError).status).toBe(409);
    } finally {
      db.close();
    }
  });

  it("validates now in pruneReviews() and limit in all()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      records.put("review", "room-1", "rev-1", { expires_at: 2_000_000_000 });
      records.put("review", "room-1", "rev-2", { expires_at: 2_000_000_000 });

      for (const badNow of [Number.POSITIVE_INFINITY, Number.NaN, -1, 1.5]) {
        expect(() => records.pruneReviews("room-1", badNow)).toThrow(
          expect.objectContaining({ code: "CREATOR_RETENTION_INVALID", status: 422 }),
        );
      }
      // Unexpired reviews must still be intact
      expect(records.count("review", "room-1")).toBe(2);

      for (const badLimit of [-1, 0, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
        expect(() => records.all("review", "room-1", badLimit)).toThrow(
          expect.objectContaining({ code: "CREATOR_RETENTION_INVALID", status: 422 }),
        );
      }
      expect(records.all("review", "room-1", 1)).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it("maps corrupt JSON in read() to DomainError 500 CREATOR_RECORD_CORRUPT", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
        "proposal",
        "bad-1",
        scope.owner_id,
        scope.project_id,
        "room-1",
        "{corrupt",
        "sha256:0",
      );
      let caught: unknown;
      try {
        records.read("proposal", "room-1", "bad-1");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DomainError);
      expect((caught as DomainError).code).toBe("CREATOR_RECORD_CORRUPT");
      expect((caught as DomainError).status).toBe(500);
    } finally {
      db.close();
    }
  });

  it("validates run structure, pipeline_id, and next_attempt_at in put()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      expect(() => records.put("proposal", "room-1", "u1", undefined)).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
      );
      expect(() => records.put("run", "room-1", "r1", {})).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
      );
      expect(() =>
        records.put("run", "room-1", "r2", { run: { pipeline_id: "" } }),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      // Blank-rendering-only ids survive trim() but name no pipeline a
      // reader can see; they must not be indexed as a run's pipeline.
      for (const blank of ["\u2800", "\u200B", "\u115F", "\u0085"]) {
        expect(() =>
          records.put("run", "room-1", "r-blank", { run: { pipeline_id: blank } }),
        ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      }
      for (const badNext of [Number.NaN, Number.POSITIVE_INFINITY, -10, 0, 1.5, "100"]) {
        expect(() =>
          records.put("run", "room-1", "r3", {
            run: {
              pipeline_id: "pipe-1",
              automation: { next_attempt_at: badNext },
            },
          }),
        ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      }
    } finally {
      db.close();
    }
  });

  it("maps corrupt JSON in retentionRuns() and pruneReviews() to DomainError 500 CREATOR_RECORD_CORRUPT", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
        "run",
        "bad-run-1",
        scope.owner_id,
        scope.project_id,
        "room-2",
        "{corrupt",
        "sha256:0",
      );
      let caughtRun: unknown;
      try {
        records.retentionRuns("room-1");
      } catch (err) {
        caughtRun = err;
      }
      expect(caughtRun).toBeInstanceOf(DomainError);
      expect((caughtRun as DomainError).code).toBe("CREATOR_RECORD_CORRUPT");
      expect((caughtRun as DomainError).status).toBe(500);

      db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
        "review",
        "bad-rev-1",
        scope.owner_id,
        scope.project_id,
        "room-1",
        "{corrupt",
        "sha256:0",
      );
      let caughtReview: unknown;
      try {
        records.pruneReviews("room-1", 1_700_000_000_000);
      } catch (err) {
        caughtReview = err;
      }
      expect(caughtReview).toBeInstanceOf(DomainError);
      expect((caughtReview as DomainError).code).toBe("CREATOR_RECORD_CORRUPT");
      expect((caughtReview as DomainError).status).toBe(500);
    } finally {
      db.close();
    }
  });

  it("refuses to prune a review whose stored body no longer hashes to body_hash or whose expires_at is malformed", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      records.put("review", "room-1", "rev-good", { expires_at: 1_000 });
      records.put("review", "room-1", "rev-tampered", { expires_at: 1_000 });
      // Valid JSON with an earlier expiry, but body_hash still names the
      // original body: read() reports this row as corrupt, so pruning
      // must not silently delete it (or the sound expired review).
      db.prepare("UPDATE creator_records SET body=? WHERE kind='review' AND id='rev-tampered'").run(
        JSON.stringify({ expires_at: 1 }),
      );
      expect(() => records.pruneReviews("room-1", 2_000)).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
      );
      expect(records.count("review", "room-1")).toBe(2);
    } finally {
      db.close();
    }

    for (const body of [
      { expires_at: "1000" },
      { expires_at: 1.5 },
      { expires_at: 0 },
      { expires_at: -1 },
      { expires_at: null },
      {},
    ]) {
      const { db, sql } = makeDb();
      try {
        const records = new CreatorPipelineRecords(sql, scope);
        db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
          "review",
          "rev-malformed",
          scope.owner_id,
          scope.project_id,
          "room-1",
          JSON.stringify(body),
          hash(body),
        );
        expect(() => records.pruneReviews("room-1", 2_000)).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
        );
        expect(records.count("review", "room-1")).toBe(1);
      } finally {
        db.close();
      }
    }

    const clean = makeDb();
    try {
      const records = new CreatorPipelineRecords(clean.sql, scope);
      records.put("review", "room-1", "rev-expired", { expires_at: 1_000 });
      records.put("review", "room-1", "rev-live", { expires_at: 3_000 });
      records.pruneReviews("room-1", 2_000);
      expect(records.count("review", "room-1")).toBe(1);
      expect(records.read("review", "room-1", "rev-live")).toEqual({ expires_at: 3_000 });
    } finally {
      clean.db.close();
    }

    // Duplicate keys: JSON.parse keeps the last expires_at (the hashed one)
    // while SQLite json_extract returns the first, so a body edited to
    // prepend a past expiry is corrupt and nothing may be deleted on it.
    const dup = makeDb();
    try {
      const records = new CreatorPipelineRecords(dup.sql, scope);
      records.put("review", "room-1", "rev-expired", { expires_at: 1_000 });
      records.put("review", "room-1", "rev-live", { expires_at: 3_000 });
      dup.db
        .prepare("UPDATE creator_records SET body=? WHERE kind='review' AND id='rev-live'")
        .run('{"expires_at":1,"expires_at":3000}');
      expect(() => records.pruneReviews("room-1", 2_000)).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
      );
      expect(records.count("review", "room-1")).toBe(2);
    } finally {
      dup.db.close();
    }
  });

it("does not let a twice-spelled cross-room run prove retention eligibility", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      const insert = (id: string, room: string, body: string) =>
        db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
          "run", id, scope.owner_id, scope.project_id, room, body,
          hash(JSON.parse(body)),
        );
      // Sound cross-room shared-budget run, no longer running: eligible.
      insert("sound", "room-2", JSON.stringify({
        run: { run_id: "sound", pipeline_id: "p1", shared_budget_id: "b1", state: "completed" },
      }));
      // SQL json_extract reads the first spelling, JSON.parse the last:
      // parsed state is "running", so this run must not enter retention.
      insert("dup-state", "room-2",
        '{"run":{"run_id":"dup-state","pipeline_id":"p1","shared_budget_id":"b1","state":"completed","st\\u0061te":"running"}}');
      // Parsed shared_budget_id is null: no shared budget, not eligible.
      insert("dup-budget", "room-2",
        '{"run":{"run_id":"dup-budget","pipeline_id":"p1","shared_budget_id":"b1","shared_budget_id":null,"state":"completed"}}');
      const ids = records.retentionRuns<{ run: { run_id: string } }>("room-1")
        .map(({ run }) => run.run_id);
      expect(ids).toEqual(["sound"]);
    } finally {
      db.close();
    }
  });

  it("refuses to archive a proposal that was never stored", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      expect(() =>
        records.archive("proposal", "room-1", "never-stored", { title: "phantom" }, "2026-12-02T00:00:00.000Z"),
      ).toThrow(expect.objectContaining({ code: "NOT_FOUND", status: 404 }));
      expect(
        db.prepare("SELECT COUNT(*) AS n FROM creator_record_archive").get() as { n: number },
      ).toEqual({ n: 0 });
      records.put("proposal", "room-1", "never-stored", { title: "real" });
      expect(records.read<{ title: string }>("proposal", "room-1", "never-stored")).toEqual({ title: "real" });
    } finally {
      db.close();
    }
  });

  it("refuses to archive a planning_goal that was never stored", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      expect(() =>
        records.archive("planning_goal", "room-1", "never-stored-goal", { goal: "phantom" }, "2026-12-02T00:00:00.000Z"),
      ).toThrow(expect.objectContaining({ code: "NOT_FOUND", status: 404 }));
    } finally {
      db.close();
    }
  });

  it("still archives a stored proposal and reads it back", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      records.put("proposal", "room-1", "prop-1", { title: "hello" });
      records.archive("proposal", "room-1", "prop-1", { title: "hello" }, "2026-12-02T00:00:00.000Z");
      expect(records.read<{ title: string }>("proposal", "room-1", "prop-1")).toEqual({ title: "hello" });
    } finally {
      db.close();
    }
  });

  it("refuses to archive a body that is not the stored body", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      const stored = { proposal_id: "p1", text: "stored version", amount: 100 };
      records.put("proposal", "room-1", "p1", stored);

      // A body never stored under this slot must not become the record's
      // archived history, and the live record stays intact.
      expect(() =>
        records.archive(
          "proposal",
          "room-1",
          "p1",
          { proposal_id: "p1", text: "never stored", amount: 999999 },
          "2026-12-02T00:00:00.000Z",
        ),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_CHANGED", status: 409 }));
      expect(records.read<typeof stored>("proposal", "room-1", "p1")).toEqual(stored);

      // A stale snapshot taken before a newer put() must not destroy the
      // newer stored body either.
      const snapshot = records.read<typeof stored>("proposal", "room-1", "p1");
      const newer = { proposal_id: "p1", text: "newer version", amount: 200 };
      records.put("proposal", "room-1", "p1", newer);
      expect(() =>
        records.archive("proposal", "room-1", "p1", snapshot, "2026-12-02T00:00:00.000Z"),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_CHANGED", status: 409 }));
      expect(records.read<typeof stored>("proposal", "room-1", "p1")).toEqual(newer);

      // The stored body itself still archives, in any key order.
      records.archive(
        "proposal",
        "room-1",
        "p1",
        { amount: 200, text: "newer version", proposal_id: "p1" },
        "2026-12-02T00:00:00.000Z",
      );
      expect(records.read<typeof stored>("proposal", "room-1", "p1")).toEqual(newer);
    } finally {
      db.close();
    }
  });

  it("keeps the existing run guard: a never-stored run still fails scope conflict", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      expect(() =>
        records.archive("run", "room-1", "never-stored-run",
          { run: { run_id: "never-stored-run", pipeline_id: "pipe-1" } },
          "2026-12-02T00:00:00.000Z"),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_SCOPE_CONFLICT", status: 409 }));
    } finally {
      db.close();
    }
  });

  it("rejects a run whose body run_id is not its storage id in put() and archive()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      // A body run_id that differs from the storage id must fail fast: the
      // continuation rows are keyed by the storage id while
      // creatorContinuations() reports the run_id from the body, so a
      // mismatch makes recordCreatorContinuationFailure() silently no-op
      // (it looks the record up by the body's run_id and finds nothing).
      for (const badRunId of ["other-run", 42, null]) {
        expect(() =>
          records.put("run", "room-1", "r1", {
            run: { run_id: badRunId, pipeline_id: "pipe-1" },
          }),
        ).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
        );
      }
      expect(records.count("run", "room-1")).toBe(0);
      expect(
        db.prepare("SELECT COUNT(*) AS n FROM creator_run_continuations").get() as { n: number },
      ).toEqual({ n: 0 });
      expect(
        db.prepare("SELECT COUNT(*) AS n FROM creator_run_index").get() as { n: number },
      ).toEqual({ n: 0 });

      // A body without run_id stays accepted (legacy rows predate the field;
      // the continuation reader already fails closed on those).
      records.put("run", "room-1", "r1", { run: { pipeline_id: "pipe-1" } });
      expect(records.count("run", "room-1")).toBe(1);

      // A matching run_id is accepted and reads back unchanged.
      records.put("run", "room-1", "r2", {
        run: { run_id: "r2", pipeline_id: "pipe-1" },
      });
      expect(
        records.read<{ run: { run_id: string } }>("run", "room-1", "r2"),
      ).toEqual({ run: { run_id: "r2", pipeline_id: "pipe-1" } });

      // Archiving under a foreign body run_id is rejected the same way and
      // leaves the live record intact.
      expect(() =>
        records.archive(
          "run",
          "room-1",
          "r2",
          { run: { run_id: "other-run", pipeline_id: "pipe-1" } },
          "2026-12-02T00:00:00.000Z",
        ),
      ).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
      );
      expect(
        records.read<{ run: { run_id: string } }>("run", "room-1", "r2"),
      ).toEqual({ run: { run_id: "r2", pipeline_id: "pipe-1" } });
    } finally {
      db.close();
    }
  });

  it("reports a valid-JSON wrong-shape stored record as CREATOR_RECORD_CORRUPT", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope, 50);
      const prop = { proposal_id: "p1", text: "hello" };
      records.put("proposal", "room-1", "p1", prop);
      for (const body of ["null", '"x"', "42", "true", "[]"]) {
        // Keep body_hash matching so only the shape guard can reject the row.
        db.prepare(
          "UPDATE creator_records SET body=?, body_hash=? WHERE kind=? AND id=?",
        ).run(body, hash(JSON.parse(body)), "proposal", "p1");
        expect(() => records.read("proposal", "room-1", "p1")).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
        );
      }
    } finally {
      db.close();
    }
  });

  it("rejects non-object and unserializable values in put() and archive() with DomainError 422 instead of bricking read()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      for (const bad of [null, "x", 42, true, [], { toJSON: () => [1, 2] }, { n: 1n }, circular]) {
        expect(() => records.put("proposal", "room-1", "bad-put", bad)).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
        );
      }
      expect(records.count("proposal", "room-1")).toBe(0);

      records.put("proposal", "room-1", "p1", { title: "valid" });
      for (const bad of [null, "x", 42, true, [], { toJSON: () => null }, { n: 1n }, circular]) {
        expect(() =>
          records.archive("proposal", "room-1", "p1", bad, "2026-12-02T00:00:00.000Z"),
        ).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
        );
      }
      expect(records.read<{ title: string }>("proposal", "room-1", "p1")).toEqual({ title: "valid" });
    } finally {
      db.close();
    }
  });

  it("snapshots put() and archive() once so getters and toJSON() cannot bypass run validation or corrupt body_hash", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);

      // A getter whose value changes across reads must not cause body vs body_hash mismatch.
      let titleReads = 0;
      const fluctuating = {
        get title() {
          titleReads++;
          return titleReads === 1 ? "first" : "second";
        },
      };
      records.put("proposal", "room-1", "p-getter", fluctuating);
      expect(titleReads).toBe(1);
      expect(records.read<{ title: string }>("proposal", "room-1", "p-getter")).toEqual({
        title: "first",
      });

      // Archiving a fluctuating getter object must also serialize once and remain readable.
      // Archive moves the stored body, so the getter's first read reproduces
      // it; a second serialization would read "second", fail the stored-body
      // hash check, and throw instead of archiving.
      let archReads = 0;
      const archFluctuating = {
        get title() {
          archReads++;
          return archReads === 1 ? "first" : "second";
        },
      };
      records.archive("proposal", "room-1", "p-getter", archFluctuating, "2026-12-02T00:00:00.000Z");
      expect(archReads).toBe(1);
      expect(records.read<{ title: string }>("proposal", "room-1", "p-getter")).toEqual({
        title: "first",
      });

      // A toJSON() payload that swaps run_id or empties pipeline_id must not bypass run validation.
      expect(() =>
        records.put("run", "room-1", "r-tojson", {
          run: { run_id: "r-tojson", pipeline_id: "pipe-1" },
          toJSON() {
            return { run: { run_id: "foreign-run", pipeline_id: "" } };
          },
        }),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      expect(records.count("run", "room-1")).toBe(0);

      // Same toJSON() bypass in archive() must be rejected and keep the live run intact.
      records.put("run", "room-1", "r-arch", { run: { run_id: "r-arch", pipeline_id: "pipe-1" } });
      expect(() =>
        records.archive(
          "run",
          "room-1",
          "r-arch",
          {
            run: { run_id: "r-arch", pipeline_id: "pipe-1" },
            toJSON() {
              return { run: { run_id: "foreign-run", pipeline_id: "pipe-1" } };
            },
          },
          "2026-12-02T00:00:00.000Z",
        ),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      expect(records.read<{ run: { run_id: string } }>("run", "room-1", "r-arch")).toEqual({
        run: { run_id: "r-arch", pipeline_id: "pipe-1" },
      });
    } finally {
      db.close();
    }
  });

  it("enforces run shape, indexed pipeline_id, and finite next_attempt_at when archiving a run", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      const original = { run: { run_id: "r1", pipeline_id: "p1" } };
      records.put("run", "room", "r1", original);

      // Blank pipeline_id, non-object run, and non-finite next_attempt_at are rejected (422).
      for (const bad of [
        { run: { run_id: "r1", pipeline_id: "" } },
        { run: { run_id: "r1", pipeline_id: "   " } },
        { run: null },
        { run: { run_id: "r1", pipeline_id: "p1", automation: { next_attempt_at: Number.NaN } } },
        { run: { run_id: "r1", pipeline_id: "p1", automation: { next_attempt_at: 0 } } },
      ]) {
        expect(() =>
          records.archive("run", "room", "r1", bad, "2026-12-02T00:00:00Z"),
        ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
      }

      // Foreign pipeline_id conflicts with the stored run index (409).
      expect(() =>
        records.archive(
          "run",
          "room",
          "r1",
          { run: { run_id: "r1", pipeline_id: "p2" } },
          "2026-12-02T00:00:00Z",
        ),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_SCOPE_CONFLICT", status: 409 }));

      // Original live run and pipeline history remain intact after all rejections.
      const historyBefore = records.history<typeof original>("room", "p1", {});
      expect(historyBefore.runs.map(({ run }) => run.pipeline_id)).toEqual(["p1"]);

      // Archiving with matching run_id and pipeline_id succeeds and stays readable in history.
      records.archive("run", "room", "r1", original, "2026-12-02T00:00:00Z");
      const historyAfter = records.history<typeof original>("room", "p1", {});
      expect(historyAfter.runs.map(({ run }) => run.pipeline_id)).toEqual(["p1"]);
    } finally {
      db.close();
    }
  });

  it("rejects zero and non-positive now timestamps in pruneReviews()", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope, 1024);
      for (const badNow of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
        expect(() => records.pruneReviews("room-1", badNow)).toThrow(
          expect.objectContaining({ code: "CREATOR_RETENTION_INVALID", status: 422 }),
        );
      }
    } finally {
      db.close();
    }
  });

  it("refuses to prune a review whose body carries duplicate expires_at keys", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      // SQLite json_extract keeps the first duplicate key while JSON.parse
      // (read()) keeps the last, so a damaged body naming expires_at twice
      // is unexpired to read() yet expired to the prune DELETE. The row is
      // corrupt either way round and must fail closed, not be pruned or
      // silently retained.
      for (const body of [
        '{"expires_at":1000,"expires_at":2000000000000}',
        '{"expires_at":2000000000000,"expires_at":1000}',
      ]) {
        db.exec("DELETE FROM creator_records");
        db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
          "review",
          "rev-dup",
          scope.owner_id,
          scope.project_id,
          "room-1",
          body,
          hash(JSON.parse(body)),
        );
        expect(() => records.pruneReviews("room-1", 1_700_000_000_000)).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
        );
        expect(records.count("review", "room-1")).toBe(1);
      }
      // A plain expired review still prunes, and an unexpired one stays.
      db.exec("DELETE FROM creator_records");
      records.put("review", "room-1", "rev-old", { expires_at: 1000 });
      records.put("review", "room-1", "rev-new", { expires_at: 2_000_000_000_000 });
      records.pruneReviews("room-1", 1_700_000_000_000);
      expect(records.count("review", "room-1")).toBe(1);
      expect(records.read("review", "room-1", "rev-new")).toEqual({
        expires_at: 2_000_000_000_000,
      });
    } finally {
      db.close();
    }
  });


  it("refuses a review body whose review_id or room_id is not its storage slot", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope);
      // A review body is the creatorReview itself: review_id/room_id are
      // top-level, so a body naming another review or room must not be
      // stored (or read back) under this slot.
      for (const bad of [
        { review_id: "rev-other", room_id: "room-1", expires_at: 2_000_000_000 },
        { review_id: "rev-1", room_id: "room-other", expires_at: 2_000_000_000 },
      ]) {
        expect(() => records.put("review", "room-1", "rev-1", bad)).toThrow(
          expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }),
        );
      }
      expect(records.count("review", "room-1")).toBe(0);
      // A retained row written before the guard fails closed on read too.
      const retained = { review_id: "rev-other", room_id: "room-1", expires_at: 2_000_000_000 };
      db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
        "review", "rev-1", scope.owner_id, scope.project_id, "room-1",
        JSON.stringify(retained), hash(retained),
      );
      expect(() => records.read("review", "room-1", "rev-1")).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
      );
      // Pruning must not act on that other review's expiry either: the
      // retained row is corrupt for this slot, so pruneReviews fails
      // closed instead of deleting it on $.expires_at alone.
      expect(() => records.pruneReviews("room-1", 3_000_000_000)).toThrow(
        expect.objectContaining({ code: "CREATOR_RECORD_CORRUPT", status: 500 }),
      );
      expect(records.count("review", "room-1")).toBe(1);
      // Matching identity and legacy partial bodies stay accepted.
      records.put("review", "room-2", "rev-2", { review_id: "rev-2", room_id: "room-2", expires_at: 2_000_000_000 });
      records.put("review", "room-2", "rev-3", { expires_at: 2_000_000_000 });
      expect(records.count("review", "room-2")).toBe(2);
    } finally {
      db.close();
    }
  });

  it("archives a retained legacy settled/blocked run body carrying next_attempt_at", () => {
    const { db, sql } = makeDb();
    try {
      const records = new CreatorPipelineRecords(sql, scope, 10_000);
      // Legacy rows predate the fresh-write scheduling rules: a settled run
      // (and a blocked automation) may retain a numeric next_attempt_at.
      // read()/retentionRuns() keep such bodies readable, so retention must
      // be able to archive the exact retained body; archiving deletes the
      // continuation row and never schedules.
      const legacy = [
        {
          run: {
            run_id: "legacy-settled",
            pipeline_id: "p1",
            state: "completed",
            automation: { state: "ready", next_attempt_at: 1_700_000_000_000 },
          },
        },
        {
          run: {
            run_id: "legacy-blocked",
            pipeline_id: "p1",
            state: "running",
            automation: { state: "blocked_review", next_attempt_at: 1_700_000_000_000 },
          },
        },
      ];
      for (const body of legacy) {
        db.prepare("INSERT INTO creator_records VALUES(?,?,?,?,?,?,?)").run(
          "run", body.run.run_id, scope.owner_id, scope.project_id, "room",
          JSON.stringify(body), hash(body),
        );
        db.prepare(
          "INSERT INTO creator_run_index(run_id,owner,project,room,pipeline,archived) VALUES(?,?,?,?,?,0)",
        ).run(body.run.run_id, scope.owner_id, scope.project_id, "room", "p1");
        db.prepare("INSERT INTO creator_run_continuations VALUES(?,?,?,?,?,?)").run(
          body.run.run_id, scope.owner_id, scope.project_id, 1_700_000_000_000, 0, 0,
        );
        const retained = records.read<typeof body>("run", "room", body.run.run_id);
        records.archive("run", "room", body.run.run_id, retained, "2026-12-02T00:00:00Z");
        expect(records.read("run", "room", body.run.run_id)).toEqual(body);
        expect(
          db.prepare("SELECT run_id FROM creator_run_continuations WHERE run_id=?")
            .all(body.run.run_id),
        ).toEqual([]);
      }
      // Fresh writes still refuse to newly schedule a settled run.
      expect(() =>
        records.put("run", "room", "fresh-settled", {
          run: {
            run_id: "fresh-settled",
            pipeline_id: "p1",
            state: "completed",
            automation: { state: "ready", next_attempt_at: 1_700_000_000_000 },
          },
        }),
      ).toThrow(expect.objectContaining({ code: "CREATOR_RECORD_INVALID", status: 422 }));
    } finally {
      db.close();
    }
  });

});
