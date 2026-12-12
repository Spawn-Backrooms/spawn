import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";
import { validateResearchExperimentRecord } from "../src/core/research-experiment-record";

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

describe("researchExperimentRecord analysis uncertainty interval (schema alone)", () => {
  it("accepts the unmodified fixture record", () => {
    expect(researchExperimentRecord.safeParse(fixture()).success).toBe(true);
  });

  it("rejects an estimate outside its uncertainty interval", () => {
    const record = fixture();
    record.analyses[0]!.estimate = 5;
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["analyses", 0, "estimate"],
          params: { researchCode: "RESEARCH_UNCERTAINTY_INTERVAL" },
        }),
      );
    }
    // The domain validator keeps its specific refusal, not the generic one.
    expect(() => validateResearchExperimentRecord(record)).toThrow(
      "RESEARCH_UNCERTAINTY_INTERVAL",
    );
  });

  it("rejects an uncertainty interval with no estimate", () => {
    const record = fixture();
    record.analyses[0]!.estimate = null;
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });
});
