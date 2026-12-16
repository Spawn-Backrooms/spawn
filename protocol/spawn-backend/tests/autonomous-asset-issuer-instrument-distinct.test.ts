import { describe, expect, it } from "vitest";
import { autonomousAssetSchema } from "../src/trading/autonomous-contracts";
const mint = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: `solana:mainnet-beta:${mint}`,
  chain: "solana:mainnet-beta" as const, mint,
  token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  decimals: 8, symbol: "SPYx", name: "SPY xStock",
  kind: "stock_backed" as const,
  issuer: { issuer_id: "issuer-1", instrument_id: "spyx" },
  ...overrides,
});

describe("an autonomous asset issuer id must differ from its instrument id", () => {
  it("keeps the producer-shaped stock-backed asset", () => {
    expect(autonomousAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousAssetSchema.safeParse(asset({ issuer: { issuer_id: "issuer-1", instrument_id: "issuer-1" } })).success).toBe(false);
  });
  it("keeps a plain token asset with no issuer", () => {
    expect(autonomousAssetSchema.safeParse(asset({ kind: "token", issuer: null })).success).toBe(true);
  });
});
