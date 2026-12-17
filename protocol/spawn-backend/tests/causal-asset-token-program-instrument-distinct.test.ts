import { describe, expect, it } from "vitest";
import { assetSchema } from "../src/trading/causal/domain";
const asset = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", decimals: 8,
  issuer: { issuer_id: "issuer-1", instrument_id: "spyx" },
  ...overrides,
});

describe("a causal asset token program must differ from its instrument id", () => {
  it("keeps the producer-shaped causal asset", () => {
    expect(assetSchema.safeParse(asset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(assetSchema.safeParse(asset({ issuer: { issuer_id: "issuer-1", instrument_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" } })).success).toBe(false);
  });
  it("keeps a causal asset with six decimals and distinct identity ids", () => {
    expect(assetSchema.safeParse(asset({ decimals: 6 })).success).toBe(true);
  });
});
