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
const firstSample = (overrides: Record<string, unknown>) => fit({
  samples: [sample(1000, 1000, overrides), sample(2001, 2001)],
});

describe("historical fit execution-refusal sample reason", () => {
  it("keeps an execution-refusal reason on a refused sample", () => {
    expect(historicalFitSchema.safeParse(firstSample({
      outcome: "refused", reason: "HISTORICAL_COST_FACT_UNAVAILABLE",
    })).success).toBe(true);
  });
  it("refuses an execution-refusal reason on a held sample", () => {
    expect(historicalFitSchema.safeParse(firstSample({
      reason: "HISTORICAL_COST_FACT_UNAVAILABLE",
    })).success).toBe(false);
  });
});
