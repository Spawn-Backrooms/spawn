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

describe("a historical cell summary with only failed or execution-refusal timing rows must carry its initial final exposures", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null), row(20000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [], { state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0 })).success).toBe(true);
  });
  it("refuses three positive final exposures", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null), row(20000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [], { ...{ state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0 }, final_exposures: [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }] })).success).toBe(false);
  });
  it("refuses both final exposures zero", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null), row(20000, "failed", "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED")], [], { ...{ state: "failed" as const, reason: "HISTORICAL_ATTEMPT_BYTES_EXHAUSTED", coverage_bps: 0 }, final_exposures: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }] })).success).toBe(false);
  });
  it("keeps a mixed summary with a neutral-hold row", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], [charge("data")], { final_exposures: [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }] })).success).toBe(true);
  });
});
