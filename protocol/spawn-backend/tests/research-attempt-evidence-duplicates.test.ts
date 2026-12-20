import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";
import { validateResearchExperimentRecord } from "../src/core/research-experiment-record";

function fixture(): ResearchExperimentRecord {
  return JSON.parse(readFileSync(
    new URL("./fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url), "utf8",
  ));
}

function refusal(record: unknown): string {
  try {
    validateResearchExperimentRecord(record);
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
}

// evidence_classes and measurements refuse a repeated entry, but an
// attempt could list the same evidence artifact (or the same native
// reference) twice and have one receipt counted as two.
describe("research attempt evidence duplicates", () => {
  it("accepts the fixture record as-is", () => {
    expect(researchExperimentRecord.safeParse(fixture()).success).toBe(true);
    expect(refusal(fixture())).toBe("accepted");
  });

  it("rejects the same evidence artifact listed twice", () => {
    const record = fixture();
    record.attempts[0]!.evidence.push(structuredClone(record.attempts[0]!.evidence[0]!));
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_EVIDENCE");
  });

  it("rejects the same native reference listed twice", () => {
    const record = fixture();
    const artifact = structuredClone(record.attempts[0]!.evidence[0]!);
    record.attempts[0]!.native_references = [
      { kind: "receipt", artifact },
      { kind: "receipt", artifact: structuredClone(artifact) },
    ];
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_NATIVE_REFERENCE");
  });

  it("still accepts distinct evidence and native kinds for one artifact", () => {
    const record = fixture();
    const artifact = structuredClone(record.attempts[0]!.evidence[0]!);
    record.attempts[0]!.native_references = [
      { kind: "receipt", artifact },
      { kind: "settlement", artifact: structuredClone(artifact) },
    ];
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(refusal(record)).toBe("accepted");
  });
});
