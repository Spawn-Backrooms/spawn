import { describe, expect, it } from "vitest";
import { historicalCellSummarySchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const row = (decision_at_ms: number, outcome: string, reason: string) => ({
  decision_at_ms, actual_delay_ms: 500, outcome, reason, input_hash: HASH,
});
const summary = (timing: unknown[], overrides: Record<string, unknown> = {}) => ({
  id: HASH, partition: "final" as const, stress_id: "fee1-min-delay500" as const,
  arm: "sentiment-flow" as const, state: "partial" as const,
  reason: "HISTORICAL_INCOMPLETE_COMPARABILITY",
  attempts: timing.length, filled: 0,
  no_fills: timing.filter((r: any) => r.outcome === "no_fill").length,
  refused: timing.filter((r: any) => r.outcome === "refused").length, failed: 0,
  coverage_bps: 5000, initial_equity: ratio("1000"), net_equity: null,
  net_return: null, maximum_drawdown: null, turnover_value: ratio("0"),
  final_exposures: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  aggregate_charges: [{ kind: "data" as const, asset_id: "quote", amount_raw: "5" }],
  mean_base_weight_bps: null, target_mismatch_bps: null, timing,
  attempts_hash: HASH, partition_input_hash: HASH, ...overrides,
});

describe("a historical cell summary with an execution-clock-or-unit-unavailable timing row must space its decisions past the label horizon", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE"), row(11000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(false);
  });
  it("keeps a held-only summary inside the label horizon", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(11000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("keeps a depth-or-minimum no-fill summary inside the label horizon", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL"), row(11000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
  it("keeps a single execution-clock-or-unit-unavailable timing row summary", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE")], { coverage_bps: 0 })).success).toBe(true);
  });
  it("refuses a tight held pair before the execution-clock-or-unit-unavailable row", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(11000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(30000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE")])).success).toBe(false);
  });
  it("pins the label-horizon boundary at 2000ms", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE"), row(12000, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(false);
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE"), row(12001, "held", "HISTORICAL_NEUTRAL_HOLD")])).success).toBe(true);
  });
});
