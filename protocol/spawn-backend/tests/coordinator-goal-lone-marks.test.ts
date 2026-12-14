import { describe, expect, it } from "vitest";
import { coordinatorWorkDecisionPrompt } from "../src/core/coordinator-contract";

// U+0301 combining acute (Mn), U+20D0 combining left harpoon (Me): with
// no base character they render as nothing, so a goal made only of them
// states no goal for the planning prompt to assess.
const LONE_MARKS = ["\u0301", "\u20d0", "\u0301\u20d0", "\u200b\u0301"];

describe("coordinator goal of only lone combining marks", () => {
  it("refuses a goal of only lone combining marks", () => {
    for (const goal of LONE_MARKS) {
      expect(
        () => coordinatorWorkDecisionPrompt(goal, "coding", "1000", "100"),
        JSON.stringify(goal),
      ).toThrow();
    }
  });

  it("still accepts marks attached to a base character", () => {
    expect(
      coordinatorWorkDecisionPrompt("Fix cafe\u0301 menu", "coding", "1000", "100"),
    ).toContain("Fix cafe\u0301 menu");
    expect(
      coordinatorWorkDecisionPrompt("Ship step 1\u20e3", "research", "1000", "100"),
    ).toContain("Ship step 1\u20e3");
  });
});
