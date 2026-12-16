import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const ratio = { numerator: "100", denominator: "1" };
const execution = (overrides: Record<string, unknown> = {}) => ({
  kind: "execution" as const, decision_at_ms: 1000, fill_at_ms: 3000,
  price_basis: "currency_per_scaled_unit" as const, currency: "fixture-usd",
  base_price: ratio, quote_price: ratio, maximum_base_raw: "100000000",
  trading_fee_bps: 30, native_fee_raw: "5000", native_asset_id: "fixture-native",
  native_decimals: 9, native_price_basis: "currency_per_raw_unit" as const,
  native_price: { numerator: "1", denominator: "10000000" },
  spread_bps: 10, impact_bps: 5, execution_available: true,
  costs: [{ kind: "data" as const, asset_id: "stock-quote", amount_raw: "0",
    price_per_raw_unit: { numerator: "1", denominator: "10000" },
    currency: "fixture-usd" }],
  ...overrides,
});
const venue = (overrides: Record<string, unknown> = {}) => ({
  kind: "venue" as const, asset_id: "stock-quote",
  venue_id: "fixture-venue", ...overrides,
});
const mark = (overrides: Record<string, unknown> = {}) => ({
  kind: "mark" as const, asset_id: "stock-quote", price: ratio,
  currency: "fixture-usd",
  price_basis: "currency_per_scaled_unit" as const, ...overrides,
});

describe("a research venue payload asset id must differ from its venue id", () => {
  it("keeps the producer-shaped payload", () => {
    expect(researchPayloadSchema.safeParse(venue()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(venue({ venue_id: "stock-quote" })).success).toBe(false);
  });
  it("keeps a venue payload for the ordinary asset", () => {
    expect(researchPayloadSchema.safeParse(venue({ asset_id: "ordinary-base" })).success).toBe(true);
  });
});
