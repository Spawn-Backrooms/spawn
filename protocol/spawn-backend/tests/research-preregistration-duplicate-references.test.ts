import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchPreregistration,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";
import { validateResearchPreregistration } from "../src/core/research-experiment-record";

function fixture(): ResearchExperimentRecord {
  return JSON.parse(
    readFileSync(
      new URL(
        "./fixtures/research-experiment.negative.synthetic.v1.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
}

describe("researchPreregistration duplicate references (schema alone)", () => {
  it("accepts the unmodified fixture preregistration", () => {
    expect(
      researchPreregistration.safeParse(fixture().preregistration).success,
    ).toBe(true);
  });

  it("rejects a repeated model reference in a condition", () => {
    const record = fixture();
    record.preregistration.conditions[0]!.model_ids.push(
      record.preregistration.conditions[0]!.model_ids[0]!,
    );
    const parsed = researchPreregistration.safeParse(record.preregistration);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["conditions", 0, "model_ids", 1],
          }),
        ]),
      );
    }
  });

  it("rejects a repeated tool reference in a condition", () => {
    const record = fixture();
    record.preregistration.conditions[0]!.tool_ids.push(
      record.preregistration.conditions[0]!.tool_ids[0]!,
    );
    expect(
      researchPreregistration.safeParse(record.preregistration).success,
    ).toBe(false);
  });

  it("preserves the typed duplicate-reference codes in the production validator", () => {
    const model = fixture();
    model.preregistration.conditions[0]!.model_ids.push(
      model.preregistration.conditions[0]!.model_ids[0]!,
    );
    expect(() => validateResearchPreregistration(model.preregistration)).toThrow(
      "RESEARCH_DUPLICATE_MODEL_REFERENCE",
    );
    const tool = fixture();
    tool.preregistration.conditions[0]!.tool_ids.push(
      tool.preregistration.conditions[0]!.tool_ids[0]!,
    );
    expect(() => validateResearchPreregistration(tool.preregistration)).toThrow(
      "RESEARCH_DUPLICATE_TOOL_REFERENCE",
    );
    const control = fixture();
    const included = control.preregistration.controls.find(
      (item) => item.condition_ids.length > 0,
    )!;
    included.condition_ids.push(included.condition_ids[0]!);
    expect(() => validateResearchPreregistration(control.preregistration)).toThrow(
      "RESEARCH_DUPLICATE_CONTROL_REFERENCE",
    );
    // A duplicate alongside any other failure keeps the generic code.
    const mixed = fixture();
    mixed.preregistration.conditions[0]!.model_ids.push(
      mixed.preregistration.conditions[0]!.model_ids[0]!,
    );
    (mixed.preregistration as { phase: string }).phase = "bogus";
    expect(() => validateResearchPreregistration(mixed.preregistration)).toThrow(
      "RESEARCH_PREREGISTRATION_INVALID",
    );
    // The unmodified fixture still validates end to end.
    expect(validateResearchPreregistration(fixture().preregistration)).toBeTruthy();
  });

  it("rejects a repeated condition reference in a control", () => {
    const record = fixture();
    const included = record.preregistration.controls.find(
      (item) => item.condition_ids.length > 0,
    )!;
    included.condition_ids.push(included.condition_ids[0]!);
    expect(
      researchPreregistration.safeParse(record.preregistration).success,
    ).toBe(false);
  });
});
