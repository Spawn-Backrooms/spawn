import { describe, expect, it } from "vitest";
import { workflow } from "../../src/api/roomSchemas";

function makeWorkflow(
  budgetCaps: string[],
  execution: { mode: "live"; max_budget_micro_usd: string; allow_model_calls: true } | null,
) {
  return {
    workflow_id: "wf-1",
    room_id: "room-1",
    revision: 1,
    kind: "research_findings" as const,
    state: "running" as const,
    brief: "A brief.",
    context_snapshot: [],
    role_snapshot: [
      {
        role_id: "role-1",
        role: "researcher" as const,
        agent_id: "agent-1",
        agent_version: 1,
        assigned_at: "2026-12-16T00:00:00Z",
      },
    ],
    steps: budgetCaps.map((budgetCap, index) => ({
      step_id: `step-${index + 1}`,
      role_id: "role-1",
      stage: "research" as const,
      state: "running" as const,
      task_id: null,
      run_id: null,
      artifact_ids: [],
      budget_cap_micro_usd: budgetCap,
      error_code: null,
    })),
    artifact_ids: [],
    execution,
    reason: null,
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z",
  };
}

const consent = (max: string) => ({
  mode: "live" as const,
  max_budget_micro_usd: max,
  allow_model_calls: true as const,
});

describe("roomSchemas workflow step budget caps within execution consent", () => {
  it("rejects step caps that sum above the consented execution maximum", () => {
    const parsed = workflow.safeParse(
      makeWorkflow(["600", "600"], consent("1000")),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["steps"],
            message:
              "workflow step budget_cap_micro_usd values must not sum above execution.max_budget_micro_usd",
          }),
        ]),
      );
    }
  });

  it("accepts step caps summing to at most the maximum, and any caps without consent yet", () => {
    expect(
      workflow.safeParse(makeWorkflow(["600", "400"], consent("1000"))).success,
    ).toBe(true);
    expect(
      workflow.safeParse(makeWorkflow(["600", "399"], consent("1000"))).success,
    ).toBe(true);
    // A draft has no execution consent yet, so its planned step caps are
    // not bounded by a maximum that does not exist.
    expect(workflow.safeParse(makeWorkflow(["600", "600"], null)).success).toBe(
      true,
    );
  });
});
