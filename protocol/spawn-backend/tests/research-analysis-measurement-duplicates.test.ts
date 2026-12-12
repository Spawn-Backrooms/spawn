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

describe("researchExperimentRecord measurement/analysis duplicates (schema alone)", () => {
  it("accepts the unmodified fixture record", () => {
    expect(researchExperimentRecord.safeParse(fixture()).success).toBe(true);
  });

  it("rejects two measurements for one endpoint in an attempt", () => {
    const record = fixture();
    record.attempts[0]!.measurements.push(
      structuredClone(record.attempts[0]!.measurements[0]!),
    );
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["attempts", 0, "measurements", 1, "endpoint_id"],
          params: { researchDuplicateCode: "RESEARCH_MEASUREMENT_COVERAGE" },
        }),
      );
    }
    // The domain validator keeps its specific refusal, not the generic one.
    expect(() => validateResearchExperimentRecord(record)).toThrow(
      "RESEARCH_MEASUREMENT_COVERAGE",
    );
  });

  it("rejects an attempt listed twice as included in an analysis", () => {
    const record = fixture();
    record.analyses[0]!.included_attempt_ids.push(
      record.analyses[0]!.included_attempt_ids[0]!,
    );
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["analyses", 0, "included_attempt_ids", 4],
          params: {
            researchDuplicateCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
          },
        }),
      );
    }
    expect(() => validateResearchExperimentRecord(record)).toThrow(
      "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
    );
  });

  it("rejects an attempt both included and excluded in an analysis", () => {
    const record = fixture();
    record.analyses[0]!.excluded_attempts.push({
      attempt_id: record.analyses[0]!.included_attempt_ids[0]!,
      reason: "duplicate representation",
    });
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["analyses", 0, "excluded_attempts", 0, "attempt_id"],
          params: {
            researchDuplicateCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
          },
        }),
      );
    }
    expect(() => validateResearchExperimentRecord(record)).toThrow(
      "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
    );
  });

  it("rejects an attempt excluded twice in an analysis", () => {
    const record = fixture();
    const excludedId = record.analyses[0]!.included_attempt_ids.pop()!;
    record.analyses[0]!.excluded_attempts.push(
      { attempt_id: excludedId, reason: "first exclusion" },
      { attempt_id: excludedId, reason: "second exclusion" },
    );
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["analyses", 0, "excluded_attempts", 1, "attempt_id"],
          params: {
            researchDuplicateCode: "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
          },
        }),
      );
    }
    expect(() => validateResearchExperimentRecord(record)).toThrow(
      "RESEARCH_ANALYSIS_DROPPED_ATTEMPT",
    );
  });
});
