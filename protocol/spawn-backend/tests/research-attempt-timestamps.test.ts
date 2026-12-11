import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";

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
