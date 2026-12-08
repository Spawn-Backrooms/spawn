import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchPreregistration,
  researchPreregistrationStrict,
} from "../../src/api/researchExperimentSchemas";

function basePreregistration() {
  const record = JSON.parse(
    readFileSync(
      new URL(
        "./fixtures/research-experiment.negative.synthetic.v1.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const parsed = researchPreregistrationStrict.safeParse(record.preregistration);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("fixture preregistration must parse");
  return parsed.data;
}

describe("schemas researchPreregistrationStrict reference uniqueness", () => {
  it("accepts the released synthetic fixture preregistration", () => {
    expect(researchPreregistrationStrict.safeParse(basePreregistration()).success).toBe(true);
  });

  it("leaves duplicate references to the structural schema and the domain validator", () => {
    // The structural schema parses the plan; only the strict schema
    // rejects it. Precedence for plans that reach the domain validator
    // stays there (roster, then coverage, then references).
    const plan = basePreregistration();
    const condition = plan.conditions[0];
    const duplicate = {
      ...plan,
      conditions: [
        { ...condition, model_ids: [condition.model_ids[0], condition.model_ids[0]] },
        ...plan.conditions.slice(1),
      ],
    };
    expect(researchPreregistration.safeParse(duplicate).success).toBe(true);
    expect(researchPreregistrationStrict.safeParse(duplicate).success).toBe(false);
  });

  it("rejects a duplicate model_id inside one condition", () => {
    const plan = basePreregistration();
    const condition = plan.conditions[0];
    const parsed = researchPreregistrationStrict.safeParse({
      ...plan,
      conditions: [
        { ...condition, model_ids: [condition.model_ids[0], condition.model_ids[0]] },
        ...plan.conditions.slice(1),
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a duplicate tool_id inside one condition", () => {
    const plan = basePreregistration();
    const condition = plan.conditions[0];
    const parsed = researchPreregistrationStrict.safeParse({
      ...plan,
      conditions: [
        { ...condition, tool_ids: [condition.tool_ids[0], condition.tool_ids[0]] },
        ...plan.conditions.slice(1),
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a duplicate condition_id inside one control", () => {
    const plan = basePreregistration();
    const control = plan.controls.find((item) => item.condition_ids.length > 0)!;
    const parsed = researchPreregistrationStrict.safeParse({
      ...plan,
      controls: plan.controls.map((item) =>
        item.control === control.control
          ? { ...item, condition_ids: [item.condition_ids[0], item.condition_ids[0]] }
          : item,
      ),
    });
    expect(parsed.success).toBe(false);
  });
});
