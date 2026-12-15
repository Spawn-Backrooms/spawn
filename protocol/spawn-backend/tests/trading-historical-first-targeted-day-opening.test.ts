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
const NO_OPENING = { day_opening_equity: null, day_opening_input_hash: null };

describe(" a targeted first historical attempt must carry its day opening", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", ...NO_OPENING })).success).toBe(false);
  });
  it("keeps and refuses the reduce record", () => {
    const reduce = { outcome: "no_fill" as const, action: "reduce" as const, target_weight_bps: 0, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL" };
    expect(historicalAttemptSchema.safeParse(attempt(reduce)).success).toBe(true);
    expect(historicalAttemptSchema.safeParse(attempt({ ...reduce, ...NO_OPENING })).success).toBe(false);
  });
});
