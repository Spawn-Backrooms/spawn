import { describe, expect, it } from "vitest";
import { memory } from "../../src/api/schemas";

const baseMemory = {
  memory_id: "mem-1",
  agent_id: "agent-1",
  scope: "room",
  visibility: "private" as const,
  text: "Observed fact",
  trust: "tool_observed" as const,
  provenance: [
    {
      kind: "tool_call",
      id: "prov-1",
      run_id: "run-1",
      attempt_id: "att-1",
    },
  ],
};

describe("memory.provenance identifier guards", () => {
  it("accepts visible provenance identifiers and omitted optional run_id/attempt_id", () => {
    expect(memory.safeParse(baseMemory).success).toBe(true);
    expect(
      memory.safeParse({
        ...baseMemory,
        provenance: [{ kind: "tool_call", id: "prov-1" }],
      }).success,
    ).toBe(true);
  });

  it("rejects empty, whitespace-only, or blank-rendering provenance id, run_id, and attempt_id", () => {
    for (const bad of ["", "   ", "\u200b", "\u2800", "\u2800\u0085"]) {
      const badId = memory.safeParse({
        ...baseMemory,
        provenance: [{ kind: "tool_call", id: bad }],
      });
      expect(badId.success).toBe(false);
      if (!badId.success) {
        expect(badId.error.issues[0]?.path).toEqual(["provenance", 0, "id"]);
      }

      const badRunId = memory.safeParse({
        ...baseMemory,
        provenance: [{ kind: "tool_call", id: "prov-1", run_id: bad }],
      });
      expect(badRunId.success).toBe(false);
      if (!badRunId.success) {
        expect(badRunId.error.issues[0]?.path).toEqual([
          "provenance",
          0,
          "run_id",
        ]);
      }

      const badAttemptId = memory.safeParse({
        ...baseMemory,
        provenance: [{ kind: "tool_call", id: "prov-1", attempt_id: bad }],
      });
      expect(badAttemptId.success).toBe(false);
      if (!badAttemptId.success) {
        expect(badAttemptId.error.issues[0]?.path).toEqual([
          "provenance",
          0,
          "attempt_id",
        ]);
      }
    }
  });
});
