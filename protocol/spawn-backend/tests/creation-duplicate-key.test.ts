import { describe, expect, it } from "vitest";
import { buildCreationPlan, creationPlanDigest } from "../../src/features/creation/creationPlan";
import { createCreationProgress } from "../../src/features/creation/creationProgress";

const draft = {
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [{
    key: "critic",
    input: {
      name: "Critic", model_route_id: "route-1",
      system_instructions: "Review the work.", backstory: "", visibility: "private",
    },
  }],
  rooms: [],
  lineage: [],
};

describe("creation plan agent/room keys", () => {
  it("refuses two agent steps sharing one key before any step runs", () => {
    const plan = buildCreationPlan(draft, "owner-project");
    // A second creation step for the same agent key under a distinct
    // step_id: its receipt could never be recorded after the first
    // succeeds, so the plan must be refused up front.
    plan.steps.push({ ...plan.steps[0], step_id: "agent:critic-again" });
    plan.digest = creationPlanDigest(plan);
    expect(() => createCreationProgress(plan)).toThrow("CREATION_PLAN_INVALID");
  });

  it("still accepts the ordinary single-agent plan", () => {
    const plan = buildCreationPlan(draft, "owner-project");
    expect(createCreationProgress(plan).steps).toHaveLength(1);
  });
});
