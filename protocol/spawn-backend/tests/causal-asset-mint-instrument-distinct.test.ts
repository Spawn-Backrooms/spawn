import { describe, expect, it } from "vitest";
import { assetSchema } from "../src/trading/causal/domain";
const asset = (overrides: Record<string, unknown> = {}) => ({
  chain: "fixture-chain", mint: "mint-1", token_program: "fixture-program",
  decimals: 6, issuer: { issuer_id: "issuer_1", instrument_id: "instrument_1" },
  ...overrides,
});

describe("a causal asset mint must differ from its instrument id", () => {
  it("keeps the producer-shaped asset", () => {
    expect(assetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(assetSchema.safeParse(asset({ issuer: { issuer_id: "issuer_1", instrument_id: "instrument_1", instrument_id: "mint-1\\u200b" } })).success).toBe(false);
  });
  it("keeps an asset with no issuer", () => {
    expect(assetSchema.safeParse(asset({ issuer: null })).success).toBe(true);
  });
});
