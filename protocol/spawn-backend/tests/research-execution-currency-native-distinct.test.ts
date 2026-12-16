import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const ratio = { numerator: "100", denominator: "1" };
const controls = (overrides: Record<string, unknown> = {}) => ({
  kind: "controls" as const, asset_id: "stock-quote",
  profile: "fixture-reviewed-profile", mint_authority: null,
  freeze_authority: null, transfer_paused: false,
  extensions: ["scaled-ui-amount"], supported: true, ...overrides,
});
const issuer = (overrides: Record<string, unknown> = {}) => ({
  kind: "issuer" as const, asset_id: "stock-quote",
  applicability: "applicable" as const, issuer_id: "fixture-issuer",
  instrument_id: "fixture-stock", terms_version: "fixture-terms-v1",
  active: true, backing_transfers_to_pair: false as const, ...overrides,
});
const eligibility = (overrides: Record<string, unknown> = {}) => ({
  kind: "eligibility" as const, asset_id: "stock-quote",
  principal_id: "principal-1", action: "secondary_trading" as const,
  decision: "allowed" as const, ...overrides,
});
const semantic = (overrides: Record<string, unknown> = {}) => ({
  kind: "semantic" as const, asset_id: "ordinary-base", direction: 1 as const,
  cluster_id: "train-cluster-0", origin_id: "train-origin-0",
  independence_group: "train-independent-0",
  text: "Authored mechanics fixture; no economic evidence.", ...overrides,
});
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

describe("a research execution currency must differ from its native asset id", () => {
  it("keeps the producer-shaped payload", () => {
    expect(researchPayloadSchema.safeParse(execution()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(execution({ native_asset_id: "fixture-usd" })).success).toBe(false);
  });
  it("keeps an unavailable execution with distinct currency and native asset", () => {
    expect(researchPayloadSchema.safeParse(execution({ execution_available: false })).success).toBe(true);
  });
  it("refuses a cost denominated in the native asset", () => {
    expect(researchPayloadSchema.safeParse(execution({
      costs: [{ kind: "data", asset_id: "stock-quote", amount_raw: "0",
        price_per_raw_unit: { numerator: "1", denominator: "10000" },
        currency: "fixture-native" }],
    })).success).toBe(false);
  });
});
