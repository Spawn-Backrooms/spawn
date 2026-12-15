import { describe, expect, it } from "vitest";
import { historicalAttemptSchema, historicalCellSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator = "1") => ({ numerator, denominator });
const attempt = (index: number, decision_at_ms: number, outcome: string, reason: string,
  actual_delay_ms: number | null, overrides: Record<string, unknown> = {}) => ({
  index, decision_id: HASH, decision_at_ms, feature_at_ms: decision_at_ms, donor_at_ms: null,
  fill_at_ms: null, score_at_ms: decision_at_ms + 2000, actual_delay_ms, risk_day: 0,
  day_opening_equity: ratio("1000"), day_opening_input_hash: HASH, outcome, reason,
  action: outcome === "held" ? "hold" : outcome === "no_fill" ? "target" : "refuse",
  target_weight_bps: outcome === "no_fill" ? 5000 : null, achieved_base_weight_bps: null,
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

describe("a historical cell with only execution-clock-or-unit-unavailable attempts must carry its initial balances", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSchema.safeParse(cell([attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null), attempt(1, 20000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null)], [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }])).success).toBe(true);
  });
  it("refuses three positive balances", () => {
    expect(historicalCellSchema.safeParse(cell([attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null), attempt(1, 20000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null, { balances: [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }] })], [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }])).success).toBe(false);
  });
  it("refuses both balances zero", () => {
    expect(historicalCellSchema.safeParse(cell([attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null), attempt(1, 20000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null, { balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }] })], [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }])).success).toBe(false);
  });
  it("keeps the swapped seeded pair", () => {
    expect(historicalCellSchema.safeParse(cell([attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", 500), attempt(1, 20000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", 500, { balances: [{ asset_id: "base", raw: "1000" }, { asset_id: "quote", raw: "0" }] })], [{ asset_id: "base", raw: "1000" }, { asset_id: "quote", raw: "0" }])).success).toBe(true);
  });
  it("keeps a mixed cell with a depth-or-minimum attempt", () => {
    expect(historicalCellSchema.safeParse(cell([attempt(0, 10000, "refused", "HISTORICAL_EXECUTION_CLOCK_OR_UNIT_UNAVAILABLE", null), attempt(1, 20000, "no_fill", "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", 500, { balances: [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }] })], [{ asset_id: "base", raw: "5" }, { asset_id: "native", raw: "5" }, { asset_id: "quote", raw: "1000" }])).success).toBe(true);
  });
});
