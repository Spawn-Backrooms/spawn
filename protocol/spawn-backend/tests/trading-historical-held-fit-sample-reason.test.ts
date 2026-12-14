import { describe, expect, it } from "vitest";
import { historicalFitSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const sample = (overrides: Record<string, unknown> = {}) => ({
  at_ms: 1, attempt_hash: HASH, achieved_base_weight_bps: 1000,
  outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", ...overrides,
});
const fit = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-fit.v1" as const, registration_hash: HASH,
  rule: "training-post-attempt-mean-base-weight.v1" as const,
  status: "frozen" as const, reason: null, training_input_hash: HASH,
  canonical_cell_id: HASH,
  samples: [sample(), sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
  target_weight_bps: 1500,
  scope: "static-training-average-not-dynamic-matching" as const,
  fit_hash: HASH, ...overrides,
});

describe("historical held fit sample reason", () => {
  it("keeps a held fit sample with the neutral-hold reason", () => {
    expect(historicalFitSchema.safeParse(fit()).success).toBe(true);
  });
  it("refuses a held fit sample carrying a fill-refusal reason", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample({ reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" }),
        sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
    })).success).toBe(false);
  });
  it("keeps held fit samples with scoring and synthetic reasons", () => {
    expect(historicalFitSchema.safeParse(fit({
      status: "unavailable", reason: "HISTORICAL_TRAINING_EXPOSURE_UNAVAILABLE",
      target_weight_bps: null,
      samples: [sample({ reason: "HISTORICAL_MARK_UNAVAILABLE",
          achieved_base_weight_bps: null }),
        sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
    })).success).toBe(true);
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample({ reason: "SYNTHETIC_SERIES" }),
        sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
    })).success).toBe(true);
  });
});
