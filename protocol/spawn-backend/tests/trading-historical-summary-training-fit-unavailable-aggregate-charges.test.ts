import { describe, expect, it } from "vitest";
import { historicalCellSummarySchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const row = (decision_at_ms: number, outcome: string, reason: string) => ({
  decision_at_ms, actual_delay_ms: 500, outcome, reason, input_hash: HASH,
});
const charge = (kind: string) => ({ kind, asset_id: "quote", amount_raw: "5" });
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
const full = [charge("data"), charge("failed_attempt"), charge("model"), charge("operating")];

describe("a historical cell summary with a training-fit-unavailable timing row must carry its aggregate charges", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full, { arm: "training-average-exposure" as const })).success).toBe(true);
  });
  it("refuses the summary without a data aggregate charge", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full.filter(c => c.kind !== "data"), { arm: "training-average-exposure" as const })).success).toBe(false);
  });
  it("refuses the summary without a failed-attempt aggregate charge", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full.filter(c => c.kind !== "failed_attempt"), { arm: "training-average-exposure" as const })).success).toBe(false);
  });
  it("refuses the summary without a model aggregate charge", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full.filter(c => c.kind !== "model"), { arm: "training-average-exposure" as const })).success).toBe(false);
  });
  it("refuses the summary without a operating aggregate charge", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full.filter(c => c.kind !== "operating"), { arm: "training-average-exposure" as const })).success).toBe(false);
  });
  it("refuses a late training-fit-unavailable row with a data-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(30000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE")], [charge("data")], { arm: "training-average-exposure" as const })).success).toBe(false);
  });
  it("keeps a held-only summary with a data-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "held", "HISTORICAL_NEUTRAL_HOLD"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], [charge("data")])).success).toBe(true);
  });
  it("keeps a depth-or-minimum no-fill summary with a data-only aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], [charge("data")])).success).toBe(true);
  });
  it("refuses a training-fit-unavailable row on a non-training arm with the full aggregate", () => {
    expect(historicalCellSummarySchema.safeParse(summary([row(10000, "refused", "HISTORICAL_TRAINING_FIT_UNAVAILABLE"), row(20000, "held", "HISTORICAL_NEUTRAL_HOLD")], full)).success).toBe(false);
  });
});
