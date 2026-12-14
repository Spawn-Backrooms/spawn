import { describe, expect, it } from "vitest";
import { nativeWorkRequirementAnalysis } from "../src/core/native-work-requirement";

const base = {
  required_capabilities: ["research.cited_findings"],
  unmet_requirements: ["needs a cited source"],
  requires_additional_authority: false,
  rationale: "the room cannot browse the web",
};
// Lone combining marks (Mn U+0301, Me U+20D0) with no base render as
// nothing of their own, like the blank-rendering fillers already refused.
const LONE = ["\u0301", "\u20d0", "\u0301\u20d0", " \u0301 "];

describe("nativeWorkRequirementAnalysis lone combining marks", () => {
  it("refuses a rationale or unmet requirement of only lone marks", () => {
    for (const lone of LONE) {
      expect(nativeWorkRequirementAnalysis.safeParse({ ...base, rationale: lone }).success).toBe(false);
      expect(nativeWorkRequirementAnalysis.safeParse({ ...base, unmet_requirements: [lone] }).success).toBe(false);
    }
  });
  it("keeps marks on a visible base and spacing marks", () => {
    expect(nativeWorkRequirementAnalysis.safeParse({ ...base, rationale: "cafe\u0301 access" }).success).toBe(true);
    expect(nativeWorkRequirementAnalysis.safeParse({ ...base, rationale: "\u0915\u093e" }).success).toBe(true);
    expect(nativeWorkRequirementAnalysis.parse(base)).toEqual(base);
  });
});
