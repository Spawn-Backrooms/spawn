import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

function makeWorkflow(
  steps: Array<{
    step_id: string;
    task_id: string | null;
    run_id: string | null;
  }>,
) {
  return {
    workflow_id: "wf_1",
    room_id: "room_1",
    revision: 1,
    kind: "research_findings" as const,
    state: "running" as const,
    brief: "Investigate invariants",
    context_snapshot: [],
    role_snapshot: [
      {
        role_id: "role_1",
        role: "researcher" as const,
        agent_id: "agent_1",
        agent_version: 1,
        assigned_at: "2026-12-12T00:00:00.000Z",
      },
    ],
    steps: steps.map((step) => ({
      step_id: step.step_id,
      role_id: "role_1",
      stage: "research" as const,
      state: "running" as const,
      task_id: step.task_id,
      run_id: step.run_id,
      artifact_ids: [],
      budget_cap_micro_usd: "1000",
      error_code: null,
    })),
    artifact_ids: [],
    execution: null,
    reason: null,
    created_at: "2026-12-12T00:00:00.000Z",
    updated_at: "2026-12-12T00:00:00.000Z",
  };
}

describe("workflow step task_id and run_id coherence", () => {
  it("accepts distinct (task_id, run_id) pairs and pending steps with null task_id/run_id", () => {
    expect(
      workflow.safeParse(
        makeWorkflow([
          { step_id: "step_1", task_id: "task_1", run_id: "run_1" },
          { step_id: "step_2", task_id: "task_1", run_id: "run_2" },
          { step_id: "step_3", task_id: null, run_id: null },
        ]),
      ).success,
    ).toBe(true);
  });

  it("rejects a workflow step with non-null run_id when task_id is null", () => {
    expect(
      workflow.safeParse(
        makeWorkflow([
          { step_id: "step_1", task_id: null, run_id: "run_orphan" },
        ]),
      ).success,
    ).toBe(false);
  });

  it("rejects duplicate (task_id, run_id) pairs across distinct workflow steps", () => {
    expect(
      workflow.safeParse(
        makeWorkflow([
          { step_id: "step_1", task_id: "task_1", run_id: "run_1" },
          { step_id: "step_2", task_id: "task_1", run_id: "run_1" },
        ]),
      ).success,
    ).toBe(false);
  });
});
