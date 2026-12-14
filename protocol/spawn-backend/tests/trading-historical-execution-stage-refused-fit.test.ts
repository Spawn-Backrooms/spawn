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
const unavailableFit = (first: Record<string, unknown>) => fit({
  status: "unavailable",
  reason: "HISTORICAL_TRAINING_EXPOSURE_UNAVAILABLE",
  samples: [first, sample(2001, 2001)], target_weight_bps: null,
});

describe("historical execution-stage refused fit sample", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalFitSchema.safeParse(unavailableFit(sample(1000, null, { outcome: "refused", reason: "HISTORICAL_NATIVE_ASSET_AMBIGUOUS" }))).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalFitSchema.safeParse(unavailableFit(sample(1000, null, { outcome: "no_fill", reason: "HISTORICAL_NATIVE_ASSET_AMBIGUOUS" }))).success).toBe(false);
  });
});
