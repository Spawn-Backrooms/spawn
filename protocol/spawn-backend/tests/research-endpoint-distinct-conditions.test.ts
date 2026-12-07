import { describe, expect, it } from "vitest";
import {
  RESEARCH_CONTROLS,
  RESEARCH_MATCHING_DIMENSIONS,
  researchPreregistration,
} from "../../src/api/researchExperimentSchemas";

const HASH = `sha256:${"a".repeat(64)}`;
const ARTIFACT = { ref: "artifact-1", sha256: HASH, version: "1.0.0" };

function makePreregistration(
  controlConditionId: string,
  treatmentConditionId: string,
) {
  return {
    schema_version: "spawn.research-preregistration.v1" as const,
    experiment_id: "exp-1",
    question: "Does treatment improve score?",
    registered_at: "2026-12-08T00:00:00Z",
    phase: "pilot" as const,
    assignment_manifest_sha256: HASH,
    models: [
      {
        id: "model-1",
        provider: "openrouter",
        name: "test-model",
        revision: { status: "pinned" as const, value: "v1" },
        configuration_sha256: HASH,
      },
    ],
    tools: [],
    conditions: [
      {
        condition_id: "control",
        description: "Control arm",
        intervention: ARTIFACT,
        model_ids: ["model-1"],
        tool_ids: [],
      },
      {
        condition_id: "treatment",
        description: "Treatment arm",
        intervention: ARTIFACT,
        model_ids: ["model-1"],
        tool_ids: [],
      },
    ],
    controls: RESEARCH_CONTROLS.map((control) => ({
      control,
      disposition: "not_applicable" as const,
      condition_ids: [],
      rationale: "N/A for test",
    })),
    matching: RESEARCH_MATCHING_DIMENSIONS.map((dimension) => ({
      dimension,
      status: "matched" as const,
      basis: ARTIFACT,
      explanation: "Matched across arms",
    })),
    assignment: {
      unit: "room" as const,
      analysis_unit: "room" as const,
      sharing_interference: false,
      method: "randomized" as const,
      procedure: ARTIFACT,
    },
    tasks: [
      {
        task_id: "task-1",
        split: "heldout" as const,
        artifact: ARTIFACT,
        rights: ARTIFACT,
      },
    ],
    endpoints: [
      {
        endpoint_id: "ep-1",
        claim: "transfer" as const,
        role: "primary" as const,
        metric: "accuracy",
        unit: "ratio",
        direction: "higher_is_better" as const,
        control_condition_id: controlConditionId,
        treatment_condition_id: treatmentConditionId,
        evaluator: ARTIFACT,
        decision_rule: ARTIFACT,
        uncertainty_method: ARTIFACT,
      },
    ],
    sampling: { kind: "pilot" as const, feasibility_rule: ARTIFACT },
    analysis_plan: ARTIFACT,
    missing_outcomes_rule: ARTIFACT,
  };
}

describe("researchPreregistration endpoint condition distinctness", () => {
  it("accepts distinct control and treatment condition IDs", () => {
    const parsed = researchPreregistration.safeParse(
      makePreregistration("control", "treatment"),
    );
    expect(parsed.success).toBe(true);
  });

  it("rejects endpoints whose control_condition_id equals treatment_condition_id", () => {
    const parsed = researchPreregistration.safeParse(
      makePreregistration("control", "control"),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["endpoints", 0, "treatment_condition_id"],
            message:
              "treatment_condition_id must differ from control_condition_id",
          }),
        ]),
      );
    }
  });
});
