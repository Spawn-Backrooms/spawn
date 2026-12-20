import { describe, expect, it } from "vitest";
import { paperQuoteObservation } from "../src/trading/contracts";
const quote = (overrides: Record<string, unknown> = {}) => ({
  quote_id: "quote-1", snapshot_id: "snapshot-1",
  source_id: "fixture:spyx-v1" as const, evidence_mode: "fixture" as const,
  side: "buy" as const, stock_raw_units: "1000",
  gross_usdc_micros: "250000000", trading_fee_usdc_micros: "0",
  execution_fee_usdc_micros: "500",
  observed_at_ms: 1000, available_at_ms: 2000, valid_until_ms: 12000,
  amount_context: {
    decimals: 6, multiplier: { numerator: "1", denominator: "1" },
  },
  adverse_impact_bps: 0, round_trip_loss_bps: 0,
  ...overrides,
});

describe("a paper quote must stay valid past its availability", () => {
  it("keeps the producer-shaped quote", () => {
    expect(paperQuoteObservation.safeParse(quote()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperQuoteObservation.safeParse(quote({ valid_until_ms: 2000 })).success).toBe(false);
  });
  it("keeps a quote valid one millisecond past availability", () => {
    expect(paperQuoteObservation.safeParse(quote({ valid_until_ms: 2001 })).success).toBe(true);
  });
});
