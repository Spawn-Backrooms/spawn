import { describe, expect, it } from "vitest";
import { historicalCellSummarySchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const summary = (overrides: Record<string, unknown> = {}) => ({
  id: HASH, partition: "final" as const, stress_id: "fee1-min-delay500" as const,
  arm: "sentiment-flow" as const, state: "complete" as const, reason: null,
  attempts: 4, filled: 2, no_fills: 1, refused: 0, failed: 0,
  coverage_bps: 7500, initial_equity: ratio("1000"), net_equity: ratio("1100"),
  net_return: ratio("1", "10"), maximum_drawdown: ratio("1", "20"),
  turnover_value: ratio("25"),
  final_exposures: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1100" }],
  aggregate_charges: [{ kind: "data" as const, asset_id: "quote", amount_raw: "5" }],
  mean_base_weight_bps: 4500, target_mismatch_bps: -500,
  timing: [
    { decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH },
    { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH },
    { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "no_fill" as const, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", input_hash: HASH },
    { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH },
  ],
  attempts_hash: HASH, partition_input_hash: HASH, ...overrides,
});
const zeroed = [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }];

describe("a historical summary opening with a refused attempt must carry initial equity", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 1, refused: 1, mean_base_weight_bps: null, target_mismatch_bps: null, coverage_bps: 5000, state: "partial" as const, reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", net_equity: null, net_return: null, maximum_drawdown: null, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "refused" as const, reason: "HISTORICAL_TRAINING_FIT_UNAVAILABLE", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "no_fill" as const, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }] })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 1, refused: 1, mean_base_weight_bps: null, target_mismatch_bps: null, coverage_bps: 5000, initial_equity: null, state: "partial" as const, reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", net_equity: null, net_return: null, maximum_drawdown: null, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "refused" as const, reason: "HISTORICAL_TRAINING_FIT_UNAVAILABLE", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "no_fill" as const, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }] })).success).toBe(false);
  });
  it("keeps an opening mark-unavailable refusal with no initial equity", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 1, refused: 1, mean_base_weight_bps: null, target_mismatch_bps: null, coverage_bps: 0, initial_equity: null, state: "incomparable" as const, reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", net_equity: null, net_return: null, maximum_drawdown: null, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "refused" as const, reason: "HISTORICAL_MARK_UNAVAILABLE", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "no_fill" as const, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }] })).success).toBe(true);
  });
});
