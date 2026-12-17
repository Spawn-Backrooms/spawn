import { describe, expect, it } from "vitest";
import { autonomousMarketSchema, marketVersion } from "../src/trading/autonomous-contracts";
import { hash } from "../src/common";
const baseAsset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "solana:mainnet-beta:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", chain: "solana:mainnet-beta" as const,
  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  decimals: 8, symbol: "SPYX", name: "Sample Stock",
  kind: "stock_backed" as const,
  issuer: { issuer_id: "issuer-1", instrument_id: "inst-1" },
  ...overrides,
});
const quoteAsset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "solana:mainnet-beta:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", chain: "solana:mainnet-beta" as const,
  mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  decimals: 6, symbol: "USDC", name: "USD Coin",
  kind: "token" as const, issuer: null,
  ...overrides,
});
const market = (overrides: Record<string, unknown> = {}) => ({
  market_id: "market-1", venue: "fixture_pump_curve" as const,
  base_asset: baseAsset(), quote_asset: quoteAsset(), ...overrides,
});
const withHash = (m: ReturnType<typeof market>) => ({ ...m, version_hash: hash(m) });

describe("an autonomous market id must differ from its quote instrument id", () => {
  it("keeps the producer-shaped autonomous market", () => {
    expect(autonomousMarketSchema.safeParse(marketVersion(market())).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousMarketSchema.safeParse(withHash(market({ quote_asset: quoteAsset({ kind: "stock_backed" as const, issuer: { issuer_id: "issuer-2", instrument_id: "market-1" } }) }))).success).toBe(false);
  });
  it("keeps an autonomous market on another venue with distinct identity ids", () => {
    expect(autonomousMarketSchema.safeParse(marketVersion(market({ venue: "fixture_pumpswap" as const }))).success).toBe(true);
  });
});
