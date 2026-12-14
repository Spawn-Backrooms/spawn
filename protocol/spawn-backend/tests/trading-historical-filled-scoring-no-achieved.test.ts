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
const noFill = (reason: string, overrides: Record<string, unknown> = {}) => attempt({
  outcome: "no_fill", action: "target", target_weight_bps: 5000,
  fill_input_hash: HASH, reason, ...overrides,
});
const refused = (reason: string, overrides: Record<string, unknown> = {}) => attempt({
  outcome: "refused", action: "refuse", reason, ...overrides,
});
const filled = (overrides: Record<string, unknown> = {}) => attempt({
  outcome: "filled", action: "target", target_weight_bps: 5000,
  fill_at_ms: DAY + 500, fill_input_hash: HASH,
  reason: "HISTORICAL_HYPOTHETICAL_FILL",
  turnover_value: { numerator: "250", denominator: "1" }, ...overrides,
});
const incompleteCosts = { comparable: false, costs_complete: false, period_return: null };
const incompleteValuation = { comparable: false, valuation_complete: false,
  net_equity: null, period_return: null, achieved_base_weight_bps: null };
const noDayOpening = { day_opening_equity: null, day_opening_input_hash: null };

describe("historical filled scoring-reason achieved weight", () => {
  const scoringReasons = [
    "HISTORICAL_LEG_UNAVAILABLE", "HISTORICAL_MARK_UNAVAILABLE",
    "HISTORICAL_MARK_STALE_OR_SKEWED", "HISTORICAL_MARK_CURRENCY_UNAVAILABLE",
    "HISTORICAL_MULTIPLIER_UNAVAILABLE", "HISTORICAL_LIABILITY_MARK_UNAVAILABLE",
    "HISTORICAL_LIABILITY_MARK_AMBIGUOUS", "HISTORICAL_NONPOSITIVE_EQUITY",
    "RESEARCH_FIRST_AVAILABILITY_UNKNOWN", "RESEARCH_EVIDENCE_EXPIRED",
    "RESEARCH_REQUIRED_GAP", "RESEARCH_ASSET_EVIDENCE_UNAVAILABLE",
    "RESEARCH_ASSET_SESSION_UNAVAILABLE", "RESEARCH_ASSET_IDENTITY_MISMATCH",
    "RESEARCH_ASSET_CONTROLS_UNAVAILABLE", "RESEARCH_ASSET_INELIGIBLE",
    "RESEARCH_MULTIPLIER_UNAVAILABLE", "RESEARCH_ISSUER_UNAVAILABLE",
    "HISTORICAL_RATIONAL_LIMIT",
  ];
  it("keeps the producer-shaped record", () => {
    for (const reason of scoringReasons)
      expect(historicalAttemptSchema.safeParse(filled({
        reason, ...incompleteValuation,
      })).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    for (const reason of scoringReasons)
      expect(historicalAttemptSchema.safeParse(filled({
        reason, ...incompleteValuation,
        achieved_base_weight_bps: 0,
      })).success).toBe(false);
  });
});
