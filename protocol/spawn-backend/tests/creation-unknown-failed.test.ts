import { describe, expect, it } from "vitest";
import { buildCreationPlan } from "../../src/features/creation/creationPlan";
import {
  beginCreationStep,
  createCreationProgress,
  markCreationStepFailed,
  markCreationStepUnknown,
  nextCreationStep,
} from "../../src/features/creation/creationProgress";

describe("creation step unknown outcome learned to have failed", () => {
  it("moves unknown to failed without a re-dispatch, keeping the same key", () => {
    const plan = buildCreationPlan({
      schema_version: "spawn.creation-draft.v1",
      draft_id: "draft-1",
      revision: 1,
      agents: [],
      rooms: [{
        key: "research",
        input: {
          kind: "research", name: "Lab", description: "", visibility: "private", brief: "",
          config: { kind: "research", questions: ["What changed?"], citation_policy: "provided_sources_only" },
        },
        roles: [],
      }],
      lineage: [],
    }, "owner-project");
    const step = plan.steps[0]!;
    const inflight = beginCreationStep(plan, createCreationProgress(plan), step.step_id);
    const unknown = markCreationStepUnknown(plan, inflight, step.step_id);
    const failed = markCreationStepFailed(plan, unknown, step.step_id);
    expect(failed.steps[0]?.state).toBe("failed");
    expect(failed.steps[0]?.idempotency_key).toBe(unknown.steps[0]?.idempotency_key);
    // Still retryable under the same immutable intent.
    expect(nextCreationStep(plan, failed)?.step_id).toBe(step.step_id);
    expect(beginCreationStep(plan, failed, step.step_id).steps[0]?.state).toBe("inflight");
  });
});
