import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const execution = (overrides: Record<string, unknown> = {}) => ({
  kind: "execution" as const, decision_at_ms: 1000, fill_at_ms: 3000,
  price_basis: "currency_per_scaled_unit" as const, currency: "fixture-usd",
  base_price: { numerator: "100", denominator: "1" },
  quote_price: { numerator: "100", denominator: "1" },
  maximum_base_raw: "100000000", trading_fee_bps: 30,
  native_fee_raw: "5000", native_asset_id: "fixture-native",
  native_decimals: 9, native_price_basis: "currency_per_raw_unit" as const,
  native_price: { numerator: "1", denominator: "10000000" },
  spread_bps: 10, impact_bps: 5, execution_available: true,
  costs: (["data", "model", "operating", "failed_attempt"] as const).map(kind => ({
    kind, asset_id: "stock-quote", amount_raw: "0",
    price_per_raw_unit: { numerator: "1", denominator: "10000" },
    currency: "fixture-usd",
  })), ...overrides,
});

describe("a research execution cost price must be positive", () => {
  it("keeps the producer-shaped execution payload", () => {
    expect(researchPayloadSchema.safeParse(execution()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(execution({ costs: [{ kind: "data", asset_id: "stock-quote", amount_raw: "5", price_per_raw_unit: { numerator: "-1", denominator: "10000" }, currency: "fixture-usd" }] })).success).toBe(false);
  });
  it("keeps a cost row priced at the producer fractional price", () => {
    expect(researchPayloadSchema.safeParse(execution({ costs: [{ kind: "data", asset_id: "stock-quote", amount_raw: "5", price_per_raw_unit: { numerator: "1", denominator: "10000" }, currency: "fixture-usd" }] })).success).toBe(true);
  });
});
