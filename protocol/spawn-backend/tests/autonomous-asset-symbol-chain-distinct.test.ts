import { describe, expect, it } from "vitest";
import { autonomousAssetSchema } from "../src/trading/autonomous-contracts";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "solana:mainnet-beta:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  chain: "solana:mainnet-beta" as const,
  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  decimals: 8, symbol: "SPYX", name: "Sample Stock",
  kind: "stock_backed" as const,
  issuer: { issuer_id: "issuer-1", instrument_id: "inst-1" },
  ...overrides,
});

describe("an autonomous asset symbol must differ from its chain", () => {
  it("keeps the producer-shaped autonomous asset", () => {
    expect(autonomousAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousAssetSchema.safeParse(asset({ asset_id: "solana:devnet:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", chain: "solana:devnet", symbol: "solana:devnet" })).success).toBe(false);
  });
  it("keeps an autonomous asset with six decimals and distinct symbol and chain", () => {
    expect(autonomousAssetSchema.safeParse(asset({ decimals: 6 })).success).toBe(true);
  });
});
