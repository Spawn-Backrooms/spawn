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

describe("creator proposal identity binding", () => {
  it("refuses a proposal body whose proposal_id or room_id is not its storage slot in put() and archive()", () => {
    const { db, records } = makeRecords();
    try {
      // creatorProposal bodies carry proposal_id + room_id; retention and
      // readers key rows by (kind, id, room), so a body naming another
      // proposal or room is a poison row under this slot.
      for (const bad of [
        { proposal_id: "other", room_id: "room-1" },
        { proposal_id: "p1", room_id: "room-2" },
        { proposal_id: 42, room_id: "room-1" },
        { proposal_id: "p1", room_id: null },
      ]) {
        expect(() => records.put("proposal", "room-1", "p1", bad)).toThrow(
          expect.objectContaining({
            code: "CREATOR_RECORD_INVALID",
            status: 422,
          }),
        );
      }
      expect(records.count("proposal", "room-1")).toBe(0);

      // Matching identity, and legacy bodies without identity fields,
      // stay accepted.
      records.put("proposal", "room-1", "p1", {
        proposal_id: "p1",
        room_id: "room-1",
        text: "real",
      });
      records.put("proposal", "room-1", "legacy", { text: "old" });
      expect(records.count("proposal", "room-1")).toBe(2);

      // Archiving under a foreign body identity is refused the same way
      // and leaves the live record intact.
      for (const bad of [
        { proposal_id: "other", room_id: "room-1" },
        { proposal_id: "p1", room_id: "room-2" },
      ]) {
        expect(() =>
          records.archive(
            "proposal",
            "room-1",
            "p1",
            bad,
            "2026-12-02T00:00:00.000Z",
          ),
        ).toThrow(
          expect.objectContaining({
            code: "CREATOR_RECORD_INVALID",
            status: 422,
          }),
        );
      }
      expect(
        records.read<{ text: string }>("proposal", "room-1", "p1"),
      ).toEqual({ proposal_id: "p1", room_id: "room-1", text: "real" });

      records.archive(
        "proposal",
        "room-1",
        "p1",
        { proposal_id: "p1", room_id: "room-1", text: "real" },
        "2026-12-02T00:00:00.000Z",
      );
      expect(
        records.read<{ text: string }>("proposal", "room-1", "p1").text,
      ).toBe("real");
    } finally {
      db.close();
    }
  });
});
