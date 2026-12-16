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

describe("a research asset id must differ from its mint", () => {
  it("keeps the producer-shaped stock-backed asset", () => {
    expect(researchAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAssetSchema.safeParse(asset({ asset_id: "fixture-quote-mint" })).success).toBe(false);
  });
  it("keeps an asset under another dataset-local id", () => {
    expect(researchAssetSchema.safeParse(asset({ asset_id: "ordinary-base" })).success).toBe(true);
  });
  it("reports the id/mint collision with its own message", () => {
    const result = researchAssetSchema.safeParse(
      asset({ asset_id: "fixture-quote-mint" }));
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((i) => i.message))
        .toContain("Asset id must differ from mint");
  });
});
