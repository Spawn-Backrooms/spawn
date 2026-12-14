import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { researchPreregistration } from "../../src/api/researchExperimentSchemas";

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
  const parsed = researchPreregistration.safeParse(record.preregistration);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("fixture preregistration must parse");
  return parsed.data;
}

// Lone combining marks (Mn/Me) have no base character to attach to, so a
// value made only of them renders as nothing even though trim().min(1)
// and a Default_Ignorable-only blank check both keep them.
const LONE_MARKS = ["\u0301", "\u20d0", "\u0301\u20d0", "\u200b\u0301"];

describe("researchPreregistration lone combining marks", () => {
  it("accepts the released synthetic fixture preregistration", () => {
    expect(
      researchPreregistration.safeParse(basePreregistration()).success,
    ).toBe(true);
  });

  it("rejects a question of only lone combining marks", () => {
    const plan = basePreregistration();
    for (const question of LONE_MARKS) {
      expect(
        researchPreregistration.safeParse({ ...plan, question }).success,
      ).toBe(false);
    }
  });

  it("rejects lone-mark component provider, name and artifact version", () => {
    const plan = basePreregistration();
    const model = plan.models[0]!;
    for (const marks of LONE_MARKS) {
      expect(
        researchPreregistration.safeParse({
          ...plan,
          models: [{ ...model, provider: marks }, ...plan.models.slice(1)],
        }).success,
      ).toBe(false);
      expect(
        researchPreregistration.safeParse({
          ...plan,
          models: [{ ...model, name: marks }, ...plan.models.slice(1)],
        }).success,
      ).toBe(false);
      expect(
        researchPreregistration.safeParse({
          ...plan,
          analysis_plan: { ...plan.analysis_plan, version: marks },
        }).success,
      ).toBe(false);
    }
  });

  it("keeps marks attached to a visible base", () => {
    const plan = basePreregistration();
    // Decomposed accent, keycap sequence and a Devanagari vowel sign all
    // carry Mn/Me marks on a visible base and must still pass.
    for (const question of ["cafe\u0301 transfer?", "1\u20e3", "\u0915\u093f\u0902"]) {
      expect(
        researchPreregistration.safeParse({ ...plan, question }).success,
      ).toBe(true);
    }
  });
});
