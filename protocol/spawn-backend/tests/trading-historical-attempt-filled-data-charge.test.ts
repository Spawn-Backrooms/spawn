import { describe, expect, it } from "vitest";
import { historicalAttemptSchema, historicalCellSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const charge = (kind: string) => ({ kind, asset_id: "quote", amount_raw: "5" });
const full = [charge("data"), charge("failed_attempt"), charge("model"), charge("operating")];
const attempt = (index: number, decision_at_ms: number, outcome: string, reason: string,
  actual_delay_ms: number | null, overrides: Record<string, unknown> = {}) => ({
  index, decision_id: HASH, decision_at_ms, feature_at_ms: decision_at_ms, donor_at_ms: null,
  fill_at_ms: null, score_at_ms: decision_at_ms + 2000, actual_delay_ms, risk_day: 0,
  day_opening_equity: ratio("1000"), day_opening_input_hash: HASH, outcome, reason,
  action: outcome === "held" ? "hold" : outcome === "no_fill" || outcome === "filled" ? "target" : "refuse",
  target_weight_bps: outcome === "no_fill" || outcome === "filled" ? 5000 : null, achieved_base_weight_bps: null,
  cluster_ids: [], feature_hash: null, decision_input_hash: HASH, causal_input_hash: HASH,
  fill_input_hash: null, score_input_hash: HASH,
  cost_input_hash: actual_delay_ms === null ? null : HASH, input_hash: HASH,
  comparable: false, costs_complete: false, valuation_complete: false,
  net_equity: null, period_return: null, turnover_value: ratio("0"),
  balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  charges: [], attempt_hash: HASH, ...overrides,
});
const cell = (attempts: unknown[], balances: unknown[]) => ({
  version: "spawn.historical-cell.v1" as const, id: HASH, registration_hash: HASH,
  dataset_hash: HASH, partition: "final" as const, stress_id: "fee1-min-delay500" as const,
  arm: "sentiment-flow" as const, partition_input_hash: HASH, cursor: attempts.length,
  state: "incomparable" as const, reason: "HISTORICAL_INCOMPLETE_COMPARABILITY",
  initial_equity: ratio("1000"), balances, attempts,
});

describe("a filled historical attempt must carry a data charge", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL", 500, { fill_at_ms: 10500, fill_input_hash: HASH, costs_complete: true, valuation_complete: true, comparable: true, achieved_base_weight_bps: 0, net_equity: ratio("1000"), period_return: ratio("0"), turnover_value: ratio("25"), charges: [charge("data")] })).success).toBe(true);
  });
  it("refuses the attempt without a data charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "filled", "HISTORICAL_HYPOTHETICAL_FILL", 500, { fill_at_ms: 10500, fill_input_hash: HASH, costs_complete: true, valuation_complete: true, comparable: true, achieved_base_weight_bps: 0, net_equity: ratio("1000"), period_return: ratio("0"), turnover_value: ratio("25") })).success).toBe(false);
  });
  it("keeps a filled cost-fact attempt with a venue-only charge set", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "filled", "HISTORICAL_COST_FACT_UNAVAILABLE", 500, { fill_at_ms: 10500, fill_input_hash: HASH, turnover_value: ratio("25"), charges: [charge("venue")] })).success).toBe(true);
  });
  it("keeps a filled cost-unit attempt with a venue-only charge set", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "filled", "HISTORICAL_COST_UNIT_UNAVAILABLE", 500, { fill_at_ms: 10500, fill_input_hash: HASH, turnover_value: ratio("25"), charges: [charge("venue")] })).success).toBe(true);
  });
  it("keeps a filled mark-unavailable attempt whose costs never completed", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "filled", "HISTORICAL_MARK_UNAVAILABLE", 500, { fill_at_ms: 10500, fill_input_hash: HASH, turnover_value: ratio("25"), charges: [charge("venue")] })).success).toBe(true);
  });
  it("keeps a refused execution-fact attempt with no charges", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_FACT_UNAVAILABLE", null)).success).toBe(true);
  });
});
