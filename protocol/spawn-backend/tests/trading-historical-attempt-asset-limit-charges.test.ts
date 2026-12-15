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

describe("a historical attempt with an asset-limit reason must carry its charges", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_ASSET_LIMIT", 500, { fill_input_hash: HASH, costs_complete: true, valuation_complete: true, net_equity: ratio("1000"), charges: full })).success).toBe(true);
  });
  it("refuses the attempt without a data charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_ASSET_LIMIT", 500, { fill_input_hash: HASH, costs_complete: true, valuation_complete: true, net_equity: ratio("1000"), charges: full.filter(c => c.kind !== "data") })).success).toBe(false);
  });
  it("refuses the attempt without a failed-attempt charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_ASSET_LIMIT", 500, { fill_input_hash: HASH, costs_complete: true, valuation_complete: true, net_equity: ratio("1000"), charges: full.filter(c => c.kind !== "failed_attempt") })).success).toBe(false);
  });
  it("refuses the attempt without a model charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_ASSET_LIMIT", 500, { fill_input_hash: HASH, costs_complete: true, valuation_complete: true, net_equity: ratio("1000"), charges: full.filter(c => c.kind !== "model") })).success).toBe(false);
  });
  it("refuses the attempt without a operating charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_ASSET_LIMIT", 500, { fill_input_hash: HASH, costs_complete: true, valuation_complete: true, net_equity: ratio("1000"), charges: full.filter(c => c.kind !== "operating") })).success).toBe(false);
  });
  it("keeps a depth-or-minimum attempt with a data-only charge set", () => {
    expect(historicalAttemptSchema.safeParse(attempt(0, 10000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", 500, { fill_input_hash: HASH, charges: [charge("data")] })).success).toBe(true);
  });
});
