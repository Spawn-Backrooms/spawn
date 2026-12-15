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
const endingFill = { filled: 3, no_fills: 0, timing: [
  { decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH },
  { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH },
  { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH },
  { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }] };

describe("a historical summary ending in a hold with full coverage must carry a positive final exposure", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 2, no_fills: 0, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }], coverage_bps: 10000 })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 2, no_fills: 0, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }], coverage_bps: 10000, final_exposures: zeroed })).success).toBe(false);
  });
  it("keeps an ending-in-hold summary below full coverage with zeroed exposures", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ filled: 2, no_fills: 0, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }], final_exposures: zeroed })).success).toBe(true);
  });
  it("keeps a full-coverage summary ending in a fill with zeroed exposures", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ ...endingFill, coverage_bps: 10000, final_exposures: zeroed })).success).toBe(true);
  });
  it("refuses partial and zero-equity full-coverage holds on main already", () => {
    expect(historicalCellSummarySchema.safeParse(summary({ state: "partial" as const, reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", net_equity: null, net_return: null, maximum_drawdown: null, coverage_bps: 10000, filled: 2, no_fills: 0, timing: [{ decision_at_ms: 1000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 2000, actual_delay_ms: 500, outcome: "filled" as const, reason: "HISTORICAL_HYPOTHETICAL_FILL", input_hash: HASH }, { decision_at_ms: 3000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }, { decision_at_ms: 4000, actual_delay_ms: 500, outcome: "held" as const, reason: "HISTORICAL_NEUTRAL_HOLD", input_hash: HASH }], final_exposures: zeroed })).success).toBe(false);
    expect(historicalCellSummarySchema.safeParse(summary({ coverage_bps: 10000, net_equity: ratio("0"), final_exposures: zeroed })).success).toBe(false);
  });
});
