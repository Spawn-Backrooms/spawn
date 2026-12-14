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

describe("historical filled fit sample reason", () => {
  it("keeps a filled fit sample with the hypothetical-fill reason", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample({ outcome: "filled",
          reason: "HISTORICAL_HYPOTHETICAL_FILL" }),
        sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
    })).success).toBe(true);
  });
  it("refuses a filled fit sample carrying a fill-refusal reason", () => {
    expect(historicalFitSchema.safeParse(fit({
      samples: [sample({ outcome: "filled",
          reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" }),
        sample({ at_ms: 2, achieved_base_weight_bps: 2001 })],
    })).success).toBe(false);
  });
});
