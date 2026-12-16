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
const ordinary = () => asset({ classification: "ordinary",
  issuer_id: null, instrument_id: null, terms_version: null });

describe("a research asset genesis must differ from its token program", () => {
  it("keeps the producer-shaped stock-backed asset", () => {
    expect(researchAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchAssetSchema.safeParse(asset({ genesis: "fixture-token2022" })).success).toBe(false);
  });
  it("keeps an asset on another chain and genesis", () => {
    expect(researchAssetSchema.safeParse(asset({ chain: "other-chain", genesis: "other-genesis" })).success).toBe(true);
  });
});
