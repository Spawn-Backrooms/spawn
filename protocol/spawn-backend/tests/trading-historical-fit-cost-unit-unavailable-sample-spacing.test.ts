import { describe, expect, it } from "vitest";
import { historicalFitSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const sample = (at_ms: number, achieved: number | null, outcome: string, reason: string) => ({
  at_ms, attempt_hash: HASH, achieved_base_weight_bps: achieved, outcome, reason,
});
const fit = (samples: unknown[], overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-fit.v1" as const, registration_hash: HASH,
  rule: "training-post-attempt-mean-base-weight.v1" as const,
  status: "frozen" as const, reason: null, training_input_hash: HASH,
  canonical_cell_id: HASH, samples, target_weight_bps: 1500,
  scope: "static-training-average-not-dynamic-matching" as const, fit_hash: HASH, ...overrides,
});

describe("a historical fit with a cost-unit-unavailable sample must space its samples past the label horizon", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE"), sample(20000, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE"), sample(11000, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(false);
  });
  it("keeps a held-only fit inside the label horizon", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "held", "HISTORICAL_NEUTRAL_HOLD"), sample(11000, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("keeps a depth-or-minimum no-fill fit inside the label horizon", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL"), sample(11000, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("keeps a single cost-unit-unavailable sample fit", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1500, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE")])).success).toBe(true);
  });
  it("pins the label-horizon boundary at 2000ms", () => {
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE"), sample(12000, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(false);
    expect(historicalFitSchema.safeParse(fit([sample(10000, 1000, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE"), sample(12001, 2000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
});
