import { describe, expect, it } from "vitest";
import { researchFinalClaimSchema } from "../src/trading/trusted-research-contracts";
const HASH = "sha256:" + "a".repeat(64);
const claim = (overrides: Record<string, unknown> = {}) => ({
  job_id: "job-1", dataset_id: "dataset-1", dataset_hash: HASH,
  registration_hash: HASH, allocation_id: HASH, claimed_at_ms: 1000,
  ...overrides,
});

describe("a research final claim job id must differ from its dataset id", () => {
  it("keeps the producer-shaped final claim", () => {
    expect(researchFinalClaimSchema.safeParse(claim()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchFinalClaimSchema.safeParse(claim({ dataset_id: "job-1" })).success).toBe(false);
  });
  it("keeps a later final claim with distinct ids", () => {
    expect(researchFinalClaimSchema.safeParse(claim({ claimed_at_ms: 2000 })).success).toBe(true);
  });
});
