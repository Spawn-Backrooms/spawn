import { describe, expect, it } from "vitest";
import { FIXTURE_SOURCE, paperQuoteObservation } from "../src/trading/contracts";
const quote = (overrides: Record<string, unknown> = {}) => ({
  quote_id: "quote-1", snapshot_id: "snap-1", source_id: FIXTURE_SOURCE,
  evidence_mode: "fixture" as const, side: "sell" as const,
  stock_raw_units: "1000000", gross_usdc_micros: "100000000",
  trading_fee_usdc_micros: "1000", execution_fee_usdc_micros: "500",
  observed_at_ms: 1700000000000, available_at_ms: 1700000001000, valid_until_ms: 1700000010000,
  amount_context: { decimals: 6, multiplier: { numerator: "1", denominator: "1" } },
  adverse_impact_bps: 10, round_trip_loss_bps: 20, ...overrides,
});

describe("a paper sell quote fees must stay below its gross", () => {
  it("keeps the producer-shaped sell quote", () => {
    expect(paperQuoteObservation.safeParse(quote()).success).toBe(true);
  });
  it("refuses a sell quote whose fees reach its gross", () => {
    expect(paperQuoteObservation.safeParse(quote({ trading_fee_usdc_micros: "99999500" })).success).toBe(false);
  });
  it("keeps a buy quote whose fees reach its gross", () => {
    expect(paperQuoteObservation.safeParse(quote({ side: "buy", trading_fee_usdc_micros: "99999500" })).success).toBe(true);
  });
});
