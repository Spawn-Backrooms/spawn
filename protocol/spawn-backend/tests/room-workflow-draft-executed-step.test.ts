import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

const role = {
  role_id: "role-1",
  role: "researcher" as const,
  agent_id: "agent-1",
  agent_version: 1,
  assigned_at: "2026-12-16T00:00:00Z",
};

const step = (state: string) => ({
  step_id: "step-1",
  role_id: "role-1",
  stage: "research" as const,
  state,
  task_id: null,
  run_id: null,
  artifact_ids: [],
  budget_cap_micro_usd: "100",
  error_code: state === "failed" ? "provider_timeout" : null,
});

const makeWorkflow = (state: string, stepState: string) => ({
  workflow_id: "wf-1",
  room_id: "room-1",
  revision: 1,
  kind: "research_findings" as const,
  state,
  brief: "A brief.",
  context_snapshot: [],
  role_snapshot: [role],
  steps: [step(stepState)],
  artifact_ids: [],
  execution: null,
  reason: null,
  created_at: "2026-12-16T00:00:00Z",
  updated_at: "2026-12-16T00:00:00Z",
});

describe("draft workflow steps have not run", () => {
  it("rejects a draft workflow whose step was already dispatched", () => {
    for (const stepState of [
      "queued",
      "running",
      "awaiting_input",
      "succeeded",
      "failed",
    ] as const) {
      const parsed = workflow.safeParse(makeWorkflow("draft", stepState));
      expect(parsed.success, stepState).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["steps", 0, "state"],
              message:
                "draft workflow steps must not already be queued, running, awaiting input, succeeded or failed",
            }),
          ]),
        );
      }
    }
  });

  it("keeps planned and pre-start-cancelled steps valid on a draft", () => {
    for (const stepState of ["pending", "blocked", "cancelled"] as const) {
      expect(
        workflow.safeParse(makeWorkflow("draft", stepState)).success,
        stepState,
      ).toBe(true);
    }
  });

  it("keeps executed steps valid once the workflow has started", () => {
    expect(
      workflow.safeParse(makeWorkflow("running", "succeeded")).success,
    ).toBe(true);
    expect(
      workflow.safeParse(makeWorkflow("awaiting_input", "awaiting_input"))
        .success,
    ).toBe(true);
  });
});
