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

describe("a research asset account owner must differ from its terms version", () => {
  it("keeps the producer-shaped research asset", () => {
    expect(researchAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAssetSchema.safeParse(asset({ terms_version: "fixture-token2022" })).success).toBe(false);
  });
  it("keeps a research asset with eight decimals and distinct identity ids", () => {
    expect(researchAssetSchema.safeParse(asset({ decimals: 8 })).success).toBe(true);
  });
});
