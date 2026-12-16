import { describe, expect, it } from "vitest";
import { researchFinalClaimSchema } from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const other = "sha256:" + "c".repeat(64);
const claim = (overrides: Record<string, unknown> = {}) => ({
  job_id: "job-1", dataset_id: "dataset-1", dataset_hash: other,
  registration_hash: other, allocation_id: other, claimed_at_ms: 1000,
  ...overrides,
});

describe("a research final claim dataset id must differ from its registration hash", () => {
  it("keeps the producer-shaped final claim", () => {
    expect(researchFinalClaimSchema.safeParse(claim()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchFinalClaimSchema.safeParse(claim({ dataset_id: hash, registration_hash: hash })).success).toBe(false);
  });
  it("keeps a later final claim with distinct ids and hash labels", () => {
    expect(researchFinalClaimSchema.safeParse(claim({ claimed_at_ms: 2000 })).success).toBe(true);
  });
});

describe("a research final claim dataset id must differ from its registration hash (case/label variants)", () => {
  it("refuses the uppercase and bare-digest forms", () => {
    expect(researchFinalClaimSchema.safeParse(claim({ dataset_id: "SHA256:" + "A".repeat(64), registration_hash: hash })).success).toBe(false);
    expect(researchFinalClaimSchema.safeParse(claim({ dataset_id: "A".repeat(64), registration_hash: hash })).success).toBe(false);
  });
});
