import { describe, expect, it } from "vitest";
import { task } from "../../src/api/schemas";

const baseTask = {
  task_id: "task-1",
  agent_id: "agent-1",
  brief: "Do the thing",
  visibility: "private" as const,
  run: { run_id: "run-1", revision: 1, state: "succeeded" as const },
};

describe("task output visible-text guard", () => {
  it("accepts visible output, and null/absent output", () => {
    expect(task.safeParse(baseTask).success).toBe(true);
    expect(task.safeParse({ ...baseTask, output: null }).success).toBe(true);
    expect(
      task.safeParse({ ...baseTask, output: "\u200bDone\u2800" }).success,
    ).toBe(true);
  });

  it("rejects blank-rendering output at its own path", () => {
    for (const bad of [
      "",
      "   ",
      "\u200b",
      "\u2800",
      "\u0085",
      "\u0007",
      "\uFFF9",
      "\u{13430}",
    ]) {
      const parsed = task.safeParse({ ...baseTask, output: bad });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.path).toEqual(["output"]);
        expect(parsed.error.issues[0]?.message).toBe(
          "task.output must contain visible text when present",
        );
      }
    }
  });
});
