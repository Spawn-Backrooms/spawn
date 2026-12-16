import { describe, expect, it } from "vitest";
import { autonomousAssetSchema } from "../src/trading/autonomous-contracts";
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: `solana:mainnet-beta:${MINT}`,
  chain: "solana:mainnet-beta" as const, mint: MINT,
  token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  decimals: 6, symbol: "USDC", name: "USD Coin",
  kind: "token" as const, issuer: null, ...overrides,
});

describe("an autonomous asset mint must differ from its token program", () => {
  it("keeps the producer-shaped asset", () => {
    expect(autonomousAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousAssetSchema.safeParse(asset({ token_program: MINT })).success).toBe(false);
  });
  it("keeps a stock-backed asset with a distinct token program", () => {
    expect(autonomousAssetSchema.safeParse(asset({ kind: "stock_backed", issuer: { issuer_id: "issuer-1", instrument_id: "usdc" } })).success).toBe(true);
  });
});
