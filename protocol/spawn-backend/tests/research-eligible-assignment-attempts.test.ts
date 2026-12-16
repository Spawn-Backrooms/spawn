import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";
import { validateResearchExperimentRecord } from "../src/core/research-experiment-record";
import { DomainError } from "../src/common";

function fixture(name: string): ResearchExperimentRecord {
  return JSON.parse(
    readFileSync(
      new URL(
        `./fixtures/research-experiment.${name}.synthetic.v1.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
}

function refusalCode(record: ResearchExperimentRecord): string {
  try {
    validateResearchExperimentRecord(record);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return (error as DomainError).code;
  }
  return "accepted";
}

// An eligible assignment unit is counted in the eligible cohort, so
// the frozen roster must schedule it at least one attempt. A unit
// with no attempts is the zero-cohort representation for units
// screened out as ineligible (or still unclassified); an eligible
// unit whose attempt went unused retains that attempt as
// not_started. The assignment manifest freezes attempt_ids, so an
// eligible unit listing none could never enter the ledger it is
// counted in.
describe("researchExperimentRecord eligible assignment attempts", () => {
  it("accepts eligible assignments that schedule attempts", () => {
    const record = fixture("negative");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(refusalCode(record)).toBe("accepted");
  });

  it("accepts ineligible assignments with no attempts (zero cohorts)", () => {
    const record = fixture("zero-cohorts");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(refusalCode(record)).toBe("accepted");
  });

  it("accepts an unclassified assignment with no attempts", () => {
    const record = fixture("zero-cohorts");
    record.assignments[0]!.eligibility = "unknown";
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(refusalCode(record)).toBe("accepted");
  });

  it("rejects an eligible assignment with no attempts", () => {
    const record = fixture("zero-cohorts");
    record.assignments[0]!.eligibility = "eligible";
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((issue) => issue.path)).toContainEqual([
        "assignments",
        0,
        "attempt_ids",
      ]);
    }
    expect(refusalCode(record)).toBe(
      "RESEARCH_ELIGIBLE_ASSIGNMENT_WITHOUT_ATTEMPTS",
    );
  });

  it("keeps base precedence: a stale manifest wins over the eligibility refusal", () => {
    const record = fixture("zero-cohorts");
    record.assignments[0]!.eligibility = "eligible";
    record.assignments[0]!.unit_id = "unit-elsewhere";
    expect(refusalCode(record)).toBe("RESEARCH_ASSIGNMENT_MANIFEST_CHANGED");
  });
});
