import { describe, expect, it } from "vitest";
import { researchArtifactReference } from "../../src/api/researchExperimentSchemas";

const base = { ref: "artifact-1", sha256: `sha256:${"a".repeat(64)}`, version: "v1" };
// Lone combining marks (Mn U+0301, Me U+20D0) with no base render as
// nothing of their own; visibleText guards every preregistration text
// field (question, rationale, metric, provider, version, ...).
const LONE = ["\u0301", "\u20d0", "\u0301\u20d0", " \u0301 "];

describe("research experiment visible text lone combining marks", () => {
  it("refuses a version of only lone marks", () => {
    for (const lone of LONE)
      expect(researchArtifactReference.safeParse({ ...base, version: lone }).success).toBe(false);
  });
  it("keeps marks on a visible base and spacing marks", () => {
    expect(researchArtifactReference.safeParse({ ...base, version: "cafe\u0301-1" }).success).toBe(true);
    expect(researchArtifactReference.safeParse({ ...base, version: "\u0915\u093e" }).success).toBe(true);
    expect(researchArtifactReference.parse(base)).toEqual(base);
  });
});
