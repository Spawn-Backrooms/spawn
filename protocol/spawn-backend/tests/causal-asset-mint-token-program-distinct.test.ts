import { describe, expect, it } from "vitest";
import { assetSchema } from "../src/trading/causal/domain";
const asset = (overrides: Record<string, unknown> = {}) => ({
  chain: "fixture-chain", mint: "mint-base", token_program: "fixture-program",
  decimals: 6, issuer: null, ...overrides,
});

describe("a causal asset mint must differ from its token program", () => {
  it("keeps the producer-shaped asset", () => {
    expect(assetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(assetSchema.safeParse(asset({ token_program: "mint-base" })).success).toBe(false);
  });
  it("keeps an asset with an issuer and a distinct token program", () => {
    expect(assetSchema.safeParse(asset({ issuer: { issuer_id: "issuer-1", instrument_id: "spyx" } })).success).toBe(true);
  });
});
