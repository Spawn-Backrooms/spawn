import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";
import { validateResearchExperimentRecord } from "../src/core/research-experiment-record";
import { DomainError } from "../src/common";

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

describe("researchExperimentRecord attempt timestamps (schema alone)", () => {
  it("accepts the unmodified fixture record", () => {
    expect(researchExperimentRecord.safeParse(fixture()).success).toBe(true);
  });

  it("rejects an attempt that ends before it starts", () => {
    const record = fixture();
    record.attempts[0]!.ended_at = "2026-11-23T00:59:00.000Z";
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["attempts", 0, "ended_at"] }),
        ]),
      );
    }
  });

  it("rejects an ended attempt with no start", () => {
    const record = fixture();
    record.attempts[0]!.started_at = null;
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("rejects timestamps on a not-started attempt and missing timestamps on a terminal attempt", () => {
    const notStarted = fixture();
    notStarted.attempts[0]!.status = "planned";
    expect(researchExperimentRecord.safeParse(notStarted).success).toBe(false);

    const terminal = fixture();
    terminal.attempts[0]!.ended_at = null;
    expect(researchExperimentRecord.safeParse(terminal).success).toBe(false);
  });
});

describe("validateResearchExperimentRecord attempt timestamps (production path)", () => {
  // The schema now rejects these shapes before the domain checks run, so
  // the production validator must preserve its typed refusals when a
  // timestamp rule is the sole failure instead of RESEARCH_RECORD_INVALID.
  function refusalCode(record: ResearchExperimentRecord): string {
    try {
      validateResearchExperimentRecord(record);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return (error as DomainError).code;
    }
    return "accepted";
  }

  it("preserves RESEARCH_UNSTARTED_TIMESTAMPS", () => {
    const record = fixture();
    record.attempts[0]!.status = "planned";
    expect(refusalCode(record)).toBe("RESEARCH_UNSTARTED_TIMESTAMPS");
  });

  it("preserves RESEARCH_TERMINAL_TIMESTAMPS", () => {
    const missingEnd = fixture();
    missingEnd.attempts[0]!.ended_at = null;
    expect(refusalCode(missingEnd)).toBe("RESEARCH_TERMINAL_TIMESTAMPS");
    // Ending without starting on a terminal attempt reports the terminal
    // rule first, matching the domain check order.
    const missingStart = fixture();
    missingStart.attempts[0]!.started_at = null;
    expect(refusalCode(missingStart)).toBe("RESEARCH_TERMINAL_TIMESTAMPS");
  });

  it("preserves RESEARCH_ATTEMPT_TIME_ORDER", () => {
    const record = fixture();
    record.attempts[0]!.ended_at = "2026-11-23T00:59:00.000Z";
    expect(refusalCode(record)).toBe("RESEARCH_ATTEMPT_TIME_ORDER");
  });

  it("still reports RESEARCH_RECORD_INVALID when another rule also fails", () => {
    const record = fixture();
    record.attempts[0]!.ended_at = "2026-11-23T00:59:00.000Z";
    (record as { recorded_at: string }).recorded_at = "not-a-timestamp";
    expect(refusalCode(record)).toBe("RESEARCH_RECORD_INVALID");
  });
});
