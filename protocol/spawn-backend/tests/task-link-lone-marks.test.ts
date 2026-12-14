import { describe, expect, it } from "vitest";
import { taskLink } from "../../src/api/roomSchemas";

function makeTaskLink(overrides: Record<string, unknown> = {}) {
  return {
    task_id: "task-1",
    run_id: "run-1",
    role_id: "role-1",
    agent_id: "agent-1",
    agent_version: 1,
    workflow_id: "wf-1",
    state: "succeeded" as const,
    artifact_ids: ["art-1"],
    created_at: "2026-12-14T00:00:00Z",
    ...overrides,
  };
}

describe("taskLink identifiers of only lone combining marks", () => {
  it("rejects identifiers made only of lone combining marks", () => {
    // U+0301 combining acute (Mn), U+20D0 combining harpoon (Me):
    // without a base character they render as nothing.
    for (const field of ["task_id", "run_id", "role_id", "agent_id", "workflow_id"]) {
      for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
        const parsed = taskLink.safeParse(makeTaskLink({ [field]: blank }));
        expect(parsed.success, `${field}=${JSON.stringify(blank)}`).toBe(false);
      }
    }
    expect(
      taskLink.safeParse(makeTaskLink({ artifact_ids: ["art-1", "\u0301"] })).success,
    ).toBe(false);
  });

  it("accepts marks attached to a base character", () => {
    expect(
      taskLink.safeParse(makeTaskLink({ task_id: "task-e\u0301" })).success,
    ).toBe(true);
  });
});
