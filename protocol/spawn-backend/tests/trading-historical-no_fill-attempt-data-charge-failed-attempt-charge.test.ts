import { describe, expect, it } from "vitest";
import { historicalAttemptSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const DAY = 86400000;
const attempt = (overrides: Record<string, unknown> = {}) => ({
  index: 0, decision_id: HASH, decision_at_ms: DAY, feature_at_ms: DAY,
  donor_at_ms: null, fill_at_ms: null, score_at_ms: DAY + 2000,
  actual_delay_ms: 500, risk_day: 1,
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
  balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }, { asset_id: "native", raw: "100" }],
  charges: [] as { kind: string; asset_id: string; amount_raw: string }[],
  attempt_hash: HASH, ...overrides,
});
const charge = (kind: string) => ({ kind, asset_id: kind === "native" ? "native" : "quote", amount_raw: "5" });
const charges = (...kinds: string[]) => kinds.map(charge);

describe("a costs-complete no_fill historical attempt with a data charge must carry a failed-attempt charge", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill" as const, action: "target" as const, target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", charges: charges("data", "model", "operating", "failed_attempt") })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill" as const, action: "target" as const, target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", charges: charges("data", "model", "operating") })).success).toBe(false);
  });
  it("keeps a costs-incomplete no_fill attempt with only the data charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill" as const, action: "target" as const, target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", charges: charges("data"), costs_complete: false, comparable: false, period_return: null })).success).toBe(true);
  });
  it("keeps a costs-complete no_fill attempt without the data charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill" as const, action: "target" as const, target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", charges: charges("model", "operating") })).success).toBe(true);
  });
  it("also refuses a costs-complete refused attempt without a failed-attempt charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "refused" as const, action: "refuse" as const, reason: "HISTORICAL_FEATURE_UNAVAILABLE", charges: charges("data", "model", "operating") })).success).toBe(false);
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "refused" as const, action: "refuse" as const, reason: "HISTORICAL_FEATURE_UNAVAILABLE", charges: charges("data", "model", "operating", "failed_attempt") })).success).toBe(true);
  });
});
