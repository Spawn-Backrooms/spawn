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
  refused: timing.filter((r: any) => r.outcome === "refused").length,
  failed: timing.filter((r: any) => r.outcome === "failed").length,
  coverage_bps: 5000, initial_equity: ratio("1000"), net_equity: null,
  net_return: null, maximum_drawdown: null, turnover_value: ratio("0"),
  final_exposures: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  aggregate_charges: aggregate,
  mean_base_weight_bps: null, target_mismatch_bps: null, timing,
  attempts_hash: HASH, partition_input_hash: HASH, ...overrides,
});

describe("a failed historical summary with a non-cost-failure filled timing row must carry an operating aggregate charge", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL"), row(30000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [charge("data"), charge("model"), charge("native", "native"), charge("operating"), charge("venue")], { ...{ state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0, mean_base_weight_bps: null, target_mismatch_bps: null, turnover_value: ratio("25") }, filled: 1 })).success).toBe(true);
  });
  it("refuses the summary without the pinned shape", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL"), row(30000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [charge("data"), charge("model"), charge("native", "native"), charge("operating"), charge("venue")].filter(c => c.kind !== "operating"), { ...{ state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0, mean_base_weight_bps: null, target_mismatch_bps: null, turnover_value: ratio("25") }, filled: 1 })).success).toBe(false);
  });
  it("refuses a failed summary whose filled row recorded only the venue charge before a cost-fact refusal", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_COST_FACT_UNAVAILABLE"), row(30000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [charge("venue")], { ...{ state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0, mean_base_weight_bps: null, target_mismatch_bps: null, turnover_value: ratio("25") }, filled: 1 })).success).toBe(false);
  });
  it("refuses a failed summary whose filled row recorded only the venue charge before a cost refusal overwritten by a valuation code", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_MARK_UNAVAILABLE"), row(30000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [charge("venue")], { state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0, filled: 1, turnover_value: ratio("25") })).success).toBe(false);
  });
  it("keeps the retained filled/depth/held summary shape with a data-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL"), row(20000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL"), row(30000, "held", "HISTORICAL_NEUTRAL_HOLD")], [charge("data")], { filled: 1, turnover_value: ratio("25") })).success).toBe(true);
  });
});
