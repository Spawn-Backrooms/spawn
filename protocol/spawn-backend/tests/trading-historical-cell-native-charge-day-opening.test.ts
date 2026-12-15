import { describe, expect, it } from "vitest";
import { historicalCellSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const DAY = 86400000;
const balances = [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }];
const attempt = (index: number, overrides: Record<string, unknown> = {}) => ({
  index, decision_id: HASH, decision_at_ms: DAY + index * 10000,
  feature_at_ms: DAY + index * 10000, donor_at_ms: null, fill_at_ms: null,
  score_at_ms: DAY + index * 10000 + 2000, actual_delay_ms: 500, risk_day: 1,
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
  balances, charges: [] as { kind: string; asset_id: string; amount_raw: string }[],
  attempt_hash: HASH, ...overrides,
});
const cell = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-cell.v1" as const, id: HASH,
  registration_hash: HASH, dataset_hash: HASH, partition: "train" as const,
  stress_id: "fee1-min-delay500" as const, arm: "sentiment-flow" as const,
  partition_input_hash: HASH, cursor: 2, state: "complete" as const,
  reason: null, initial_equity: { numerator: "1000", denominator: "1" },
  balances, attempts: [attempt(0), attempt(1)], ...overrides,
});
const zeroed = [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "0" }];

describe("a historical cell attempt with a native charge and no day opening must not be first that day", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalCellSchema.safeParse(cell()).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalCellSchema.safeParse(cell({ cursor: 1, state: "incomparable", reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", initial_equity: null, attempts: [attempt(0, { day_opening_equity: null, day_opening_input_hash: null,
        comparable: false, period_return: null, achieved_base_weight_bps: null, feature_hash: null, charges: [{ kind: "native" as const, asset_id: "native-a", amount_raw: "5" }], outcome: "filled", action: "target", target_weight_bps: 5000,
        fill_at_ms: DAY + 500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL",
        comparable: false, period_return: null, valuation_complete: false, net_equity: null,
        achieved_base_weight_bps: null, turnover_value: { numerator: "25", denominator: "1" } })] })).success).toBe(false);
  });
  it("refuses a later same-day attempt carrying a native charge with a null opening", () => {
    const refused = { day_opening_equity: null, day_opening_input_hash: null, comparable: false, period_return: null, achieved_base_weight_bps: null, feature_hash: null, valuation_complete: false, net_equity: null };
    expect(historicalCellSchema.safeParse(cell({ cursor: 2, state: "incomparable", reason: "HISTORICAL_INCOMPLETE_COMPARABILITY", initial_equity: null, attempts: [
      attempt(0, { ...refused, outcome: "refused", action: "refuse", reason: "HISTORICAL_FEATURE_UNAVAILABLE" }),
      attempt(1, { ...refused, outcome: "filled", action: "target", target_weight_bps: 5000, fill_at_ms: DAY + 10500, fill_input_hash: HASH, reason: "HISTORICAL_HYPOTHETICAL_FILL", turnover_value: { numerator: "25", denominator: "1" }, charges: [{ kind: "native" as const, asset_id: "native-a", amount_raw: "5" }] }),
    ] })).success).toBe(false);
  });
});
