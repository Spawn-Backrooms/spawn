import { describe, expect, it } from "vitest";
import { researchIngestionPayloadSchema, researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const controls = (overrides: Record<string, unknown> = {}) => ({
  kind: "controls" as const, asset_id: "ordinary-base",
  profile: "fixture-reviewed-profile", mint_authority: null,
  freeze_authority: null, transfer_paused: false,
  extensions: ["scaled-ui-amount"], supported: true, ...overrides,
});
const mark = (overrides: Record<string, unknown> = {}) => ({
  kind: "mark" as const, asset_id: "ordinary-base",
  price: { numerator: "100", denominator: "1" },
  currency: "fixture-usd",
  price_basis: "currency_per_scaled_unit" as const, ...overrides,
});
const multiplier = (overrides: Record<string, unknown> = {}) => ({
  kind: "multiplier" as const, asset_id: "stock-quote",
  ratio: { numerator: "1", denominator: "1" }, ...overrides,
});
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

describe("a research execution payload must list each cost kind once", () => {
  it("keeps the producer-shaped execution payload", () => {
    expect(researchPayloadSchema.safeParse(execution()).success).toBe(true);
  });
  it("refuses a repeated cost kind when the payload comes in", () => {
    expect(researchIngestionPayloadSchema.safeParse(execution({ costs: [{ kind: "data", asset_id: "stock-quote", amount_raw: "0", price_per_raw_unit: { numerator: "1", denominator: "10000" }, currency: "fixture-usd" }, { kind: "data", asset_id: "stock-quote", amount_raw: "5", price_per_raw_unit: { numerator: "1", denominator: "10000" }, currency: "fixture-usd" }] })).success).toBe(false);
  });
  it("still reads a stored execution payload with no cost rows", () => {
    expect(researchPayloadSchema.safeParse(execution({ costs: [] })).success).toBe(true);
  });
});
