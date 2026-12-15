import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

const makeWorkflow = (state: string, stepState: string) => ({
  workflow_id: "wf-1",
  room_id: "room-1",
  revision: 1,
  kind: "research_findings" as const,
  state,
  brief: "A brief.",
  context_snapshot: [],
  role_snapshot: [
    {
      role_id: "role-1",
      role: "researcher" as const,
      agent_id: "agent-1",
      agent_version: 1,
      assigned_at: "2026-11-20T00:00:00Z",
    },
  ],
  steps: [
    {
      step_id: "step-1",
      role_id: "role-1",
      stage: "research" as const,
      state: stepState,
      task_id: null,
      run_id: null,
      artifact_ids: [],
      budget_cap_micro_usd: "100",
      error_code: null,
    },
  ],
  artifact_ids: [],
  execution: null,
  reason: null,
  created_at: "2026-11-20T00:00:00Z",
  updated_at: "2026-11-20T00:00:00Z",
});

describe("draft workflow steps", () => {
  it("rejects a succeeded step in a draft workflow", () => {
    const parsed = workflow.safeParse(makeWorkflow("draft", "succeeded"));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["steps", 0, "state"] }),
        ]),
      );
    }
  });

  it("accepts pending steps in a draft and succeeded steps once running", () => {
    expect(workflow.safeParse(makeWorkflow("draft", "pending")).success).toBe(
      true,
    );
    expect(
      workflow.safeParse(makeWorkflow("running", "succeeded")).success,
    ).toBe(true);
  });
});
