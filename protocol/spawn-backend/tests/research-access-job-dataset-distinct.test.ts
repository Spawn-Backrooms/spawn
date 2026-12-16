import { describe, expect, it } from "vitest";
import { researchAccessSchema } from "../src/trading/trusted-research-contracts";
const HASH = "sha256:" + "a".repeat(64);
const access = (overrides: Record<string, unknown> = {}) => ({
  job_id: "job-1", dataset_id: "dataset-1", dataset_hash: HASH,
  registration_hash: HASH, allocation_id: HASH,
  phase: "registered" as const, fit_hash: null, final_claim_hash: null,
  ...overrides,
});

describe("a research access job id must differ from its dataset id", () => {
  it("keeps the producer-shaped access row", () => {
    expect(researchAccessSchema.safeParse(access()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAccessSchema.safeParse(access({ dataset_id: "job-1" })).success).toBe(false);
  });
  it("keeps a training access row with distinct ids", () => {
    expect(researchAccessSchema.safeParse(access({ phase: "training" })).success).toBe(true);
  });
});
