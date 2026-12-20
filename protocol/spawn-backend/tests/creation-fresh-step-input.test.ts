import { describe, expect, it } from "vitest";
import {
  buildCreationPlan,
  creationPlanDigest,
} from "../../src/features/creation/creationPlan";
import {
  createCreationProgress,
  markCreationStepUnknown,
  nextCreationStep,
  type CreationProgress,
} from "../../src/features/creation/creationProgress";

const draft = {
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [{
    key: "builder",
    input: {
      name: "Builder",
      model_route_id: "route-1",
      system_instructions: "Build carefully.",
      backstory: "",
      visibility: "private",
    },
  }],
  rooms: [{
    key: "lab",
    input: {
      kind: "coding", name: "Lab", description: "", visibility: "private", brief: "",
    },
    roles: [{ role: "builder", agent_key: "builder" }],
  }],
  lineage: [],
};

describe("fresh creation step input admission", () => {
  it("refuses a never-attempted retained plan whose agent step is not a draft agent input", () => {
    const plan = buildCreationPlan(draft, "owner-project");
    const forged = structuredClone(plan);
    const step = forged.steps[0];
    if (step.kind !== "agent") throw new Error("Expected agent fixture");
    // The draft schema only ever emits private agents; a retained plan
    // naming a public one was never builder-emitted and must not be
    // offered as the next fresh step for the host to dispatch.
    (step.input as { visibility: string }).visibility = "public";
    forged.digest = creationPlanDigest(forged);
    expect(() => nextCreationStep(forged, createCreationProgress(forged)))
      .toThrow("CREATION_STEP_INPUT_INVALID");
  });

  it("refuses a never-attempted retained plan whose room config kind differs from the room", () => {
    const plan = buildCreationPlan(draft, "owner-project");
    const forged = structuredClone(plan);
    const step = forged.steps[1];
    if (step.kind !== "room") throw new Error("Expected room fixture");
    step.input.config = { kind: "art", style_notes: "" } as never;
    forged.digest = creationPlanDigest(forged);
    const progress = createCreationProgress(forged);
    progress.steps[0] = {
      ...progress.steps[0],
      state: "succeeded",
      receipt: { kind: "agent", agent_id: "agent_1", version: 1 },
    };
    expect(() => nextCreationStep(forged, progress))
      .toThrow("CREATION_ROOM_CONFIG_INVALID");
  });

  it("still offers the exact step for recovery after an attempted dispatch", () => {
    const plan = buildCreationPlan(draft, "owner-project");
    const forged = structuredClone(plan);
    const step = forged.steps[0];
    if (step.kind !== "agent") throw new Error("Expected agent fixture");
    (step.input as { visibility: string }).visibility = "public";
    forged.digest = creationPlanDigest(forged);
    const pending = createCreationProgress(forged);
    const inflight: CreationProgress = {
      ...pending,
      steps: pending.steps.map((entry, index) =>
        index === 0 ? { ...entry, state: "inflight" } : entry),
    };
    const unknown = markCreationStepUnknown(forged, inflight, step.step_id);
    expect(nextCreationStep(forged, unknown)).toEqual(step);
  });
});
