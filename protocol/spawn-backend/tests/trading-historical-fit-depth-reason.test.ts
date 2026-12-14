import { describe, expect, it } from "vitest";
import { historicalFitSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const sample = (achieved: number | null, atMs = 1) => ({
  at_ms: atMs, attempt_hash: HASH, achieved_base_weight_bps: achieved,
  outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD",
});
const fit = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-fit.v1" as const, registration_hash: HASH,
  rule: "training-post-attempt-mean-base-weight.v1" as const,
  status: "frozen" as const, reason: null, training_input_hash: HASH,
  canonical_cell_id: HASH, samples: [sample(1000), sample(2001, 2)],
  target_weight_bps: 1500,
  scope: "static-training-average-not-dynamic-matching" as const,
  fit_hash: HASH, ...overrides,
});

describe("historical fit depth reason", () => {
  it("keeps the depth reason on a no_fill sample", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample(1000), { ...sample(2001, 2),
        outcome: "no_fill",
        reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" }],
    })).success).toBe(true);
  });
  it("refuses the depth reason on a filled sample", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample(1000), { ...sample(2001, 2),
        outcome: "filled",
        reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" }],
    })).success).toBe(false);
  });
});
