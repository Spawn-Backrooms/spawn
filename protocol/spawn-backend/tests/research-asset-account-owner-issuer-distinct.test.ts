import { describe, expect, it } from "vitest";
import { researchAssetSchema } from "../src/trading/trusted-research-contracts";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "stock-quote", chain: "fixture-chain", genesis: "fixture-genesis",
  mint: "fixture-quote-mint", account_owner: "fixture-token2022",
  token_program: "fixture-token2022", decimals: 6,
  classification: "stock_backed" as const, issuer_id: "fixture-issuer",
  instrument_id: "fixture-stock", terms_version: "fixture-terms-v1",
  ...overrides,
});

describe("a research asset account owner must differ from its issuer id", () => {
  it("keeps the producer-shaped stock-backed asset", () => {
    expect(researchAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAssetSchema.safeParse(asset({ account_owner: "fixture-issuer" })).success).toBe(false);
  });
  it("keeps an ordinary asset with no issuer identity", () => {
    expect(researchAssetSchema.safeParse(asset({ classification: "ordinary", issuer_id: null, instrument_id: null, terms_version: null })).success).toBe(true);
  });
  it("refuses the issuer named as the token program", () => {
    expect(researchAssetSchema.safeParse(
      asset({ token_program: "fixture-issuer" })).success).toBe(false);
  });
});
