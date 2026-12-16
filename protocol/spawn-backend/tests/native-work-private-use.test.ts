import { describe, expect, it } from "vitest";
import { nativeWorkRequirementAnalysis } from "../src/core/native-work-requirement";

const base = {
  required_capabilities: ["research.cited_findings"],
  unmet_requirements: ["needs a cited source"],
  requires_additional_authority: false,
  rationale: "the room cannot browse the web",
};

// Private-use and noncharacter code points have no assigned glyph: a
// rationale or unmet requirement made only of them renders as nothing,
// like the blank-rendering spellings already refused.
describe("nativeWorkRequirementAnalysis private-use/noncharacter text", () => {
  it("refuses a rationale or unmet requirement of only such code points", () => {
    for (const blank of ["\uE000", "\uF8FF", "\u{F0000}", "\uFDD0", "\uFFFE", "\u{1FFFE}", "\uE000\uFDD0"]) {
      expect(
        nativeWorkRequirementAnalysis.safeParse({ ...base, rationale: blank }).success,
      ).toBe(false);
      expect(
        nativeWorkRequirementAnalysis.safeParse({
          ...base,
          unmet_requirements: [blank],
        }).success,
      ).toBe(false);
    }
  });

  it("keeps visible text carrying an embedded private-use character", () => {
    expect(
      nativeWorkRequirementAnalysis.safeParse({
        ...base,
        rationale: "the room\uE003 cannot browse",
      }).success,
    ).toBe(true);
    expect(nativeWorkRequirementAnalysis.safeParse(base).success).toBe(true);
  });
});
