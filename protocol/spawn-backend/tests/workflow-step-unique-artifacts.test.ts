import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

function makeWorkflow(stepArtifactIds: string[]) {
  return {
    workflow_id: "wf-1",
    room_id: "room-1",
    revision: 1,
    kind: "coding_review" as const,
    state: "running" as const,
    brief: "Review PR",
    context_snapshot: [],
    role_snapshot: [
      {
        role_id: "role-1",
        role: "reviewer" as const,
        agent_id: "agent-1",
        agent_version: 1,
        assigned_at: "2026-12-08T00:00:00Z",
      },
    ],
    steps: [
      {
        step_id: "step-1",
        role_id: "role-1",
        stage: "review" as const,
        state: "succeeded" as const,
        task_id: "task-1",
        run_id: "run-1",
        artifact_ids: stepArtifactIds,
        budget_cap_micro_usd: "1000",
        error_code: null,
      },
    ],
    artifact_ids: [],
    execution: null,
    reason: null,
    created_at: "2026-12-08T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
  };
}

describe("workflow step artifact_ids uniqueness", () => {
  it("accepts distinct artifact IDs in a workflow step", () => {
    const parsed = workflow.safeParse(makeWorkflow(["art-1", "art-2"]));
    expect(parsed.success).toBe(true);
  });

  it("rejects duplicate artifact IDs in a workflow step", () => {
    const parsed = workflow.safeParse(makeWorkflow(["art-1", "art-1"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["steps", 0, "artifact_ids"],
            message: "Duplicate artifact_id in workflow step artifact_ids",
          }),
        ]),
      );
    }
  });
});
