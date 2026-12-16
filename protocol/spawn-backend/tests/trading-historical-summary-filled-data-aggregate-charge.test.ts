import { describe, expect, it } from "vitest";
import { historicalCellSummarySchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const row = (decision_at_ms: number, outcome: string, reason: string, actual_delay_ms: number | null = 500) => ({
  decision_at_ms, actual_delay_ms, outcome, reason, input_hash: HASH,
});
const charge = (kind: string, asset_id = "quote") => ({ kind, asset_id, amount_raw: "5" });
const summary = (timing: unknown[], aggregate: unknown[], overrides: Record<string, unknown> = {}) => ({
  id: HASH, partition: "final" as const, stress_id: "fee1-min-delay500" as const,
  arm: "sentiment-flow" as const, state: "partial" as const,
  reason: "HISTORICAL_INCOMPLETE_COMPARABILITY",
  attempts: timing.length, filled: 0,
  no_fills: timing.filter((r: any) => r.outcome === "no_fill").length,
  refused: timing.filter((r: any) => r.outcome === "refused").length, failed: 0,
  coverage_bps: 5000, initial_equity: ratio("1000"), net_equity: null,
  net_return: null, maximum_drawdown: null, turnover_value: ratio("0"),
  final_exposures: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  aggregate_charges: aggregate,
  mean_base_weight_bps: null, target_mismatch_bps: null, timing,
  attempts_hash: HASH, partition_input_hash: HASH, ...overrides,
});

describe("a historical cell summary with a filled timing row must carry a data aggregate charge", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], [charge("data")], { filled: 1, turnover_value: ratio("25") })).success).toBe(true);
  });
  it("refuses the summary without a data aggregate charge", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], [], { filled: 1, turnover_value: ratio("25") })).success).toBe(false);
  });
  it("keeps a filled cost-fact summary with a venue-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_COST_FACT_UNAVAILABLE")], [charge("venue")], { filled: 1, turnover_value: ratio("25"), coverage_bps: 0 })).success).toBe(true);
  });
  it("keeps a filled cost-unit summary with a venue-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_COST_UNIT_UNAVAILABLE")], [charge("venue")], { filled: 1, turnover_value: ratio("25"), coverage_bps: 0 })).success).toBe(true);
  });
  it("keeps a filled mark-unavailable summary with a venue-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_MARK_UNAVAILABLE")], [charge("venue")], { filled: 1, turnover_value: ratio("25"), coverage_bps: 0 })).success).toBe(true);
  });
  it("keeps an only-execution-refusal summary with no aggregate charges", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null), row(20000, "refused", "HISTORICAL_COST_UNIT_UNAVAILABLE")], [], { state: "incomparable" as const, coverage_bps: 0 })).success).toBe(true);
  });
  it("refuses a filled-and-refused summary with a venue-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_MARK_UNAVAILABLE"), row(20000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null)], [charge("venue")], { filled: 1, turnover_value: ratio("25") })).success).toBe(false);
  });
});
