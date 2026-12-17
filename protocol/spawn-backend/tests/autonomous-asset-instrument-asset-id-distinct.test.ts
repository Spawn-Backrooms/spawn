import { describe, expect, it } from "vitest";
import { autonomousAssetSchema } from "../src/trading/autonomous-contracts";
const asset = (overrides: Record<string, unknown> = {}) => ({
  asset_id: "solana:mainnet-beta:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", chain: "solana:mainnet-beta" as const,
  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  decimals: 8, symbol: "SPYX", name: "Sample Stock",
  kind: "stock_backed" as const,
  issuer: { issuer_id: "issuer-1", instrument_id: "inst-1" },
  ...overrides,
});

describe("an autonomous asset instrument id must differ from its asset id", () => {
  it("keeps the producer-shaped autonomous asset", () => {
    expect(autonomousAssetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousAssetSchema.safeParse(asset({ issuer: { issuer_id: "issuer-1", instrument_id: "solana:mainnet-beta:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" } })).success).toBe(false);
  });
  it("keeps an autonomous asset with six decimals and distinct identity ids", () => {
    expect(autonomousAssetSchema.safeParse(asset({ decimals: 6 })).success).toBe(true);
  });
});
