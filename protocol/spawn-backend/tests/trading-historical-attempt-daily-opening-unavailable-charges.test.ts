import { describe, expect, it } from "vitest";
import { historicalAttemptSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const DAY = 86400000;
const charge = (kind: string) => ({ kind, asset_id: "quote", amount_raw: "5" });
const full = [charge("data"), charge("failed_attempt"), charge("model"), charge("operating")];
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
  balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
  charges: [] as { kind: string; asset_id: string; amount_raw: string }[],
  attempt_hash: HASH, ...overrides,
});

describe("a historical attempt with a daily-opening-unavailable reason must carry its charges", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: full })).success).toBe(true);
  });
  it("refuses the attempt without a data charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: full.filter(c => c.kind !== "data") })).success).toBe(false);
  });
  it("refuses the attempt without a failed-attempt charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: full.filter(c => c.kind !== "failed_attempt") })).success).toBe(false);
  });
  it("refuses the attempt without a model charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: full.filter(c => c.kind !== "model") })).success).toBe(false);
  });
  it("refuses the attempt without a operating charge", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: full.filter(c => c.kind !== "operating") })).success).toBe(false);
  });
  it("refuses the attempt with no charges at all", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: [] })).success).toBe(false);
  });
  it("refuses the attempt with no charges and incomplete costs claimed", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DAILY_OPENING_UNAVAILABLE", fill_input_hash: HASH, charges: [] , costs_complete: false, comparable: false, period_return: null })).success).toBe(false);
  });
  it("keeps a neutral-hold attempt with a data-only charge set", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ charges: [charge("data")] })).success).toBe(true);
  });
  it("keeps a depth-or-minimum no-fill attempt with a data-only charge set", () => {
    expect(historicalAttemptSchema.safeParse(attempt({ outcome: "no_fill", action: "target", target_weight_bps: 5000, reason: "HISTORICAL_DEPTH_OR_MINIMUM_NO_FILL", fill_input_hash: HASH, charges: [charge("data")] })).success).toBe(true);
  });
});
