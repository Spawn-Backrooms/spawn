import { describe, expect, it } from "vitest";
import { creatorPlanCommand } from "../../src/api/creatorPipelineSchemas";

describe("creatorPlanCommand prompt visibility", () => {
  it("accepts a prompt with visible text, including joiners inside words", () => {
    expect(
      creatorPlanCommand.safeParse({
        expected_revision: 1,
        prompt: "  Make a teaser clip  ",
      }).success,
    ).toBe(true);
    // ZWNJ inside visible Persian text must keep working.
    expect(
      creatorPlanCommand.safeParse({
        expected_revision: 1,
        prompt: "می‌خواهم یک کلیپ بسازم",
      }).success,
    ).toBe(true);
  });

  it("rejects a prompt made only of blank-rendering characters", () => {
    // U+2800 BRAILLE PATTERN BLANK and U+200B ZERO WIDTH SPACE survive
    // trim(), so a trim-only min(1) check accepts a prompt that displays
    // as nothing and gives the planner no instruction.
    for (const prompt of ["\u2800", "\u200b\u2060", "\u2800\u0085", "\u115f"]) {
      const result = creatorPlanCommand.safeParse({
        expected_revision: 1,
        prompt,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(["prompt"]);
      }
    }
  });
});
