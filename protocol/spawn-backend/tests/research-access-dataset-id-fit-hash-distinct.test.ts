import { describe, expect, it } from "vitest";
import { researchAccessSchema } from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const other = "sha256:" + "c".repeat(64);
const access = (overrides: Record<string, unknown> = {}) => ({
  job_id: "job-1", dataset_id: "dataset-1", dataset_hash: other,
  registration_hash: other, allocation_id: other,
  phase: "registered" as const, fit_hash: null, final_claim_hash: null,
  ...overrides,
});

describe("a research access dataset id must differ from its fit hash", () => {
  it("keeps the producer-shaped access row", () => {
    expect(researchAccessSchema.safeParse(access()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAccessSchema.safeParse(access({ dataset_id: hash, fit_hash: hash, phase: "fit_frozen" })).success).toBe(false);
  });
  it("keeps a calibration access row with distinct ids and hash labels", () => {
    expect(researchAccessSchema.safeParse(access({ phase: "calibration", fit_hash: other })).success).toBe(true);
  });
});

describe("a research access dataset id must differ from its fit hash (case/label variants)", () => {
  it("refuses the uppercase and bare-digest forms", () => {
    expect(researchAccessSchema.safeParse(access({ dataset_id: "SHA256:" + "A".repeat(64), fit_hash: hash, phase: "fit_frozen" })).success).toBe(false);
    expect(researchAccessSchema.safeParse(access({ dataset_id: "A".repeat(64), fit_hash: hash, phase: "fit_frozen" })).success).toBe(false);
  });
});
