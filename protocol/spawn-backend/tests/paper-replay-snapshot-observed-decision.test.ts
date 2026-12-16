import { describe, expect, it } from "vitest";
import { FIXTURE_SOURCE, paperReplayCommand } from "../src/trading/contracts";
const context = { decimals: 8, multiplier: { numerator: "1", denominator: "1" } };
const replay = () => ({
  expected_strategy_version: 1, decision_at_ms: 1700000005000,
  snapshot: {
    snapshot_id: "snap-1", evidence_mode: "fixture" as const, source_id: FIXTURE_SOURCE,
    endpoint: "local/replay" as const,
    instrument: { chain: "solana:mainnet-beta" as const, mint: "mint-spyx", issuer_id: "issuer-1", instrument_id: "spyx" },
    observed_at_ms: 1700000000000, data_cost_usdc_micros: "0", retry_count: 0,
    issuer_status: "eligible" as const, issuer_evidence_expires_at_ms: 1700003600000,
    session: { status: "regular" as const, calendar: "America/New_York" as const, verified: true,
      opens_at_ms: 1699990000000, closes_at_ms: 1700023400000 },
    mark: {
      source_id: FIXTURE_SOURCE, observed_at_ms: 1700000000000, valid_until_ms: 1700000060000,
      price_usdc_micros_per_scaled_unit: { numerator: "500000000", denominator: "1" },
      amount_context: context,
    },
    unavailable_reason: null,
  },
  quote_observations: [{
    quote_id: "quote-1", snapshot_id: "snap-1", source_id: FIXTURE_SOURCE,
    evidence_mode: "fixture" as const, side: "buy" as const,
    stock_raw_units: "1000000", gross_usdc_micros: "100000000",
    trading_fee_usdc_micros: "1000", execution_fee_usdc_micros: "500",
    observed_at_ms: 1700000000000, available_at_ms: 1700000001000, valid_until_ms: 1700000010000,
    amount_context: context, adverse_impact_bps: 10, round_trip_loss_bps: 20,
  }],
});

describe("a paper replay snapshot must be observed by decision time", () => {
  it("keeps the producer-shaped replay", () => {
    expect(paperReplayCommand.safeParse(replay()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperReplayCommand.safeParse({ ...replay(), snapshot: { ...replay().snapshot, observed_at_ms: 1700000005001 } }).success).toBe(false);
  });
  it("keeps a replay snapshot observed exactly at decision time", () => {
    expect(paperReplayCommand.safeParse({ ...replay(), snapshot: { ...replay().snapshot, observed_at_ms: 1700000005000 } }).success).toBe(true);
  });
  it("refuses a replay mark observed after decision time", () => {
    const value = replay();
    value.snapshot.mark.observed_at_ms = 1700000005001;
    value.snapshot.mark.valid_until_ms = 1700000065001;
    expect(paperReplayCommand.safeParse(value).success).toBe(false);
  });
  it("keeps a replay mark observed exactly at decision time", () => {
    const value = replay();
    value.snapshot.mark.observed_at_ms = 1700000005000;
    expect(paperReplayCommand.safeParse(value).success).toBe(true);
  });
});
