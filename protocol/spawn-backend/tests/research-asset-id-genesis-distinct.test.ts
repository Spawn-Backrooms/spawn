import { describe, expect, it } from "vitest";
import { researchAssetSchema } from "../src/trading/trusted-research-contracts";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "ordinary-base", chain: "fixture-chain",
  genesis: "fixture-genesis", mint: "fixture-base-mint",
  account_owner: "fixture-spl", token_program: "fixture-spl",
  decimals: 6, classification: "ordinary" as const, issuer_id: null,
  instrument_id: null, terms_version: null, ...overrides,
});

describe("a research asset id must differ from its genesis", () => {
  it("keeps the producer-shaped research asset", () => {
    expect(researchAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAssetSchema.safeParse(asset({ asset_id: "fixture-genesis" })).success).toBe(false);
  });
  it("keeps a stock-backed asset with a distinct asset id", () => {
    expect(researchAssetSchema.safeParse(asset({ asset_id: "stock-quote", classification: "stock_backed", issuer_id: "fixture-issuer", instrument_id: "fixture-stock", terms_version: "fixture-terms-v1" })).success).toBe(true);
  });
});
