import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

function makeWorkflow(artifactIds: string[]) {
  return {
    workflow_id: "wf-1",
    room_id: "room-1",
    revision: 1,
    kind: "research_findings",
    state: "succeeded",
    brief: "Summarize findings",
    context_snapshot: [],
    role_snapshot: [
      {
        role_id: "role-1",
        role: "researcher",
        agent_id: "agent-1",
        agent_version: 1,
        assigned_at: "2026-12-08T00:00:00.000Z",
      },
    ],
    steps: [
      {
        step_id: "step-1",
        role_id: "role-1",
        stage: "research",
        state: "succeeded",
        task_id: "task-1",
        run_id: "run-1",
        artifact_ids: ["art-1"],
        budget_cap_micro_usd: "1000",
        error_code: null,
      },
    ],
    artifact_ids: artifactIds,
    execution: null,
    reason: null,
    created_at: "2026-12-08T00:00:00.000Z",
    updated_at: "2026-12-08T00:00:00.000Z",
  };
}

describe("workflow.artifact_ids uniqueness", () => {
  it("accepts distinct artifact IDs on workflow", () => {
    const parsed = workflow.safeParse(makeWorkflow(["art-1", "art-2"]));
    expect(parsed.success).toBe(true);
  });

  it("rejects duplicate artifact IDs on workflow", () => {
    const parsed = workflow.safeParse(makeWorkflow(["art-1", "art-1"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(["artifact_ids", 1]);
    }
  });
});
