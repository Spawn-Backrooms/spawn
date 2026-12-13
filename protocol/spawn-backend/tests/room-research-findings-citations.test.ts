import { describe, expect, it } from "vitest";
import { content } from "../../src/api/roomSchemas";

describe("roomSchemas research_findings citation_context_ids uniqueness", () => {
  it("accepts distinct citation_context_ids within a finding and shared citations across findings", () => {
    expect(
      content.safeParse({
        type: "research_findings",
        summary: "Summary",
        findings: [
          { claim: "Claim 1", citation_context_ids: ["ctx-1", "ctx-2"] },
          { claim: "Claim 2", citation_context_ids: ["ctx-1"] },
        ],
      }).success,
    ).toBe(true);
  });

  it("rejects duplicate citation_context_ids inside a single finding", () => {
    const parsed = content.safeParse({
      type: "research_findings",
      summary: "Summary",
      findings: [
        { claim: "Claim 1", citation_context_ids: ["ctx-1", "ctx-1"] },
      ],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["findings", 0, "citation_context_ids"],
            message: "Duplicate context_id in citation_context_ids",
          }),
        ]),
      );
    }
  });
});
