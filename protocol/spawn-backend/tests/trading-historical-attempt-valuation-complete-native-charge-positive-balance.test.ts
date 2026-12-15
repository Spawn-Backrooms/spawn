import { describe, expect, it } from "vitest";
import { historicalAttemptSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const DAY = 86400000;
const attempt = (overrides: Record<string, unknown> = {}) => ({
  index: 0, decision_id: HASH, decision_at_ms: DAY,
  feature_at_ms: DAY, donor_at_ms: null, fill_at_ms: null,
  score_at_ms: DAY + 2000, actual_delay_ms: 500, risk_day: 1,
  day_opening_equity: { numerator: "1000", denominator: "1" },
  day_opening_input_hash: HASH, outcome: "held" as const,
  reason: "HISTORICAL_NEUTRAL_HOLD", action: "hold" as const,
  target_weight_bps: null, achieved_base_weight_bps: 0, cluster_ids: [] as string[],
  feature_hash: HASH, decision_input_hash: HASH, causal_input_hash: HASH,
  fill_input_hash: null, score_input_hash: HASH, cost_input_hash: HASH,
  input_hash: HASH, comparable: true, costs_complete: true,
  valuation_complete: true, net_equity: { numerator: "1000", denominator: "1" },
  period_return: { numerator: "0", denominator: "1" },
  turnover_value: { numerator: "0", denominator: "1" },
  balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  charges: [] as { kind: string; asset_id: string; amount_raw: string }[],
  attempt_hash: HASH, ...overrides,
});
const zeroed = [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }];

describe("a valuation-complete native-charge historical attempt must carry a positive balance", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "filled" as const, action: "target" as const, target_weight_bps: 5000, fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, charges: [{ kind: "native" as const, asset_id: "native", amount_raw: "5" }] })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "filled" as const, action: "target" as const, target_weight_bps: 5000, fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, charges: [{ kind: "native" as const, asset_id: "native", amount_raw: "5" }], balances: zeroed })).success).toBe(false);
  });
  it("keeps a native-charge attempt with incomplete valuation and zeroed balances", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "filled" as const, action: "target" as const, target_weight_bps: 5000, fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, charges: [{ kind: "native" as const, asset_id: "native", amount_raw: "5" }], comparable: false, period_return: null, achieved_base_weight_bps: null, valuation_complete: false, net_equity: null, balances: zeroed })).success).toBe(true);
  });
  it("keeps a valuation-complete attempt without the native-charge evidence and zeroed balances", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "filled" as const, action: "target" as const, target_weight_bps: 5000, fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, balances: zeroed })).success).toBe(true);
  });
  it("refuses a zero-equity valuation-complete record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "filled" as const, action: "target" as const, target_weight_bps: 5000, fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, charges: [{ kind: "native" as const, asset_id: "native", amount_raw: "5" }], balances: zeroed, net_equity: { numerator: "0", denominator: "1" } })).success).toBe(false);
  });
});
