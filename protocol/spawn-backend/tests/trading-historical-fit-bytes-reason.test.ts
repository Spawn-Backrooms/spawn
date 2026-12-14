import { describe, expect, it } from "vitest";
import { historicalFitSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const sample = (at_ms: number, achieved: number | null,
  overrides: Record<string, unknown> = {}) => ({
  at_ms, attempt_hash: HASH, achieved_base_weight_bps: achieved,
  outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", ...overrides,
});
const fit = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-fit.v1" as const, registration_hash: HASH,
  rule: "training-post-attempt-mean-base-weight.v1" as const,
  status: "frozen" as const, reason: null, training_input_hash: HASH,
  canonical_cell_id: HASH,
  samples: [sample(1000, 1000), sample(2001, 2001)],
  target_weight_bps: 1500,
  scope: "static-training-average-not-dynamic-matching" as const,
  fit_hash: HASH, ...overrides,
});

describe("historical fit bytes-exhausted sample reason", () => {
  it("keeps the bytes-exhausted reason on a failed sample", () => {
    expect(historicalFitSchema.safeParse(fit({
      status: "unavailable",
      reason: "HISTORICAL_TRAINING_EXPOSURE_UNAVAILABLE",
      samples: [sample(1000, 1000),
        sample(2001, null, { outcome: "failed",
          reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED" })],
      target_weight_bps: null,
    })).success).toBe(true);
  });
  it("refuses the bytes-exhausted reason on a held sample", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample(1000, 1000, {
        reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED" }),
        sample(2001, 2001)],
    })).success).toBe(false);
  });
});
