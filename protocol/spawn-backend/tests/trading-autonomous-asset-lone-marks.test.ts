import { describe, expect, it } from "vitest";
import { autonomousAssetSchema } from "../src/trading/autonomous-contracts";

const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function makeAsset(overrides: Record<string, unknown> = {}) {
  return {
    asset_id: `solana:mainnet-beta:${MINT}`,
    chain: "solana:mainnet-beta" as const,
    mint: MINT,
    token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    decimals: 6,
    symbol: "USDC",
    name: "USD Coin",
    kind: "token" as const,
    issuer: null,
    ...overrides,
  };
}

describe("autonomous asset symbol/name of only lone combining marks", () => {
  it("rejects a symbol or name with no base character", () => {
    // U+0301 COMBINING ACUTE (Mn), U+20D0 COMBINING LEFT HARPOON (Me):
    // render as nothing on their own, yet pass min(1).
    for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0", " \u0301 "]) {
      expect(autonomousAssetSchema.safeParse(makeAsset({ symbol: blank })).success).toBe(false);
      expect(autonomousAssetSchema.safeParse(makeAsset({ name: blank })).success).toBe(false);
    }
  });

  it("still accepts marks on a base character", () => {
    expect(autonomousAssetSchema.safeParse(makeAsset({ symbol: "cafe\u0301" })).success).toBe(true);
    expect(autonomousAssetSchema.safeParse(makeAsset({ name: "1\u20e3 coin" })).success).toBe(true);
    // Devanagari vowel sign (Mc) on a base letter stays visible.
    expect(autonomousAssetSchema.safeParse(makeAsset({ name: "\u0915\u093f" })).success).toBe(true);
  });
});
