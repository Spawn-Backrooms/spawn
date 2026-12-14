import { describe, expect, it } from "vitest";
import { historicalFitSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const sample = (overrides: Record<string, unknown> = {}) => ({
  at_ms: 1000, attempt_hash: HASH, achieved_base_weight_bps: null,
  outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", ...overrides,
});
const failedSample = (overrides: Record<string, unknown> = {}) => sample({
  outcome: "failed", reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", ...overrides,
});
const fit = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-fit.v1" as const, registration_hash: HASH,
  rule: "training-post-attempt-mean-base-weight.v1" as const,
  status: "unavailable" as const,
  reason: "HISTORICAL_TRAINING_EXPOSURE_UNAVAILABLE",
  training_input_hash: HASH, canonical_cell_id: HASH,
  samples: [sample()], target_weight_bps: null,
  scope: "static-training-average-not-dynamic-matching" as const,
  fit_hash: HASH, ...overrides,
});

describe("historical failed fit sample position", () => {
  it("keeps a failed sample ending the samples", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample(), failedSample({ at_ms: 2000 })],
    })).success).toBe(true);
  });
  it("refuses a failed sample before later samples", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [failedSample(), sample({ at_ms: 2000 })],
    })).success).toBe(false);
  });
});
