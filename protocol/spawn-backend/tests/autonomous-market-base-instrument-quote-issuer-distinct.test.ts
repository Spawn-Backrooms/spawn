import { describe, expect, it } from "vitest";
import { autonomousMarketSchema } from "../src/trading/autonomous-contracts";
import { hash } from "../src/common";
const program = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const asset = (mint: string, symbol: string, leg: string,
    overrides: Record<string, unknown> = {}) => ({
  asset_id: `solana:mainnet-beta:${mint}`,
  chain: "solana:mainnet-beta" as const, mint, token_program: program,
  decimals: 8, symbol, name: `${symbol} fixture`,
  kind: "stock_backed" as const,
  issuer: { issuer_id: `${leg}-issuer`, instrument_id: `${leg}-instrument` },
  ...overrides,
});
const base = asset("XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", "SPYx", "base");
const quote = asset("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", "NVDAx", "quote");
const market = (overrides: Record<string, unknown> = {}) => {
  const payload = {
    market_id: "market-1", venue: "fixture_route" as const,
    base_asset: base, quote_asset: quote, ...overrides,
  };
  return { ...payload, version_hash: hash(payload) };
};

describe("an autonomous market base instrument id must differ from its quote issuer id", () => {
  it("keeps the producer-shaped market", () => {
    expect(autonomousMarketSchema.safeParse(market()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousMarketSchema.safeParse(market({ base_asset: { ...base, issuer: { ...base.issuer, instrument_id: quote.issuer.issuer_id } } })).success).toBe(false);
  });
  it("keeps a token-leg market with null issuers", () => {
    expect(autonomousMarketSchema.safeParse(market({ base_asset: { ...base, kind: "token", issuer: null }, quote_asset: { ...quote, kind: "token", issuer: null } })).success).toBe(true);
  });
});
