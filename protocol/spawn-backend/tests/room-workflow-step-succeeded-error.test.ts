import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

function makeWorkflow(stepState: string, errorCode: string | null) {
  return {
    workflow_id: "wf-1",
    room_id: "room-1",
    revision: 1,
    kind: "research_findings" as const,
    state: "succeeded" as const,
    brief: "Brief",
    context_snapshot: [],
    role_snapshot: [
      {
        role_id: "role-1",
        role: "researcher" as const,
        agent_id: "agent-1",
        agent_version: 1,
        assigned_at: "2026-12-01T00:00:00Z",
      },
    ],
    steps: [
      {
        step_id: "step-1",
        role_id: "role-1",
        stage: "research" as const,
        state: stepState,
        task_id: "task-1",
        run_id: "run-1",
        artifact_ids: [],
        budget_cap_micro_usd: "100",
        error_code: errorCode,
      },
    ],
    artifact_ids: [],
    execution: null,
    reason: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

describe("workflow step succeeded/error_code consistency", () => {
  it("accepts a succeeded step without an error and a failed step with one", () => {
    expect(workflow.safeParse(makeWorkflow("succeeded", null)).success).toBe(
      true,
    );
    expect(workflow.safeParse(makeWorkflow("failed", "BOOM")).success).toBe(
      true,
    );
  });

  it("rejects a succeeded step carrying an error_code", () => {
    const parsed = workflow.safeParse(makeWorkflow("succeeded", "BOOM"));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["steps", 0, "error_code"],
            message: "succeeded workflow steps must not include an error_code",
          }),
        ]),
      );
    }
  });
});
