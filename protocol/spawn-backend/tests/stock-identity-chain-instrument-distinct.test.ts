import { describe, expect, it } from "vitest";
import { stockInstrumentIdentitySchema } from "../src/stock-assets/contracts";
const identity = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const,
  mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx", ...overrides,
});

describe("a stock instrument identity chain must differ from its instrument id", () => {
  it("keeps the producer-shaped identity", () => {
    expect(stockInstrumentIdentitySchema.safeParse(identity()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockInstrumentIdentitySchema.safeParse(identity({ instrument_id: "solana:mainnet-beta" })).success).toBe(false);
  });
  it("keeps a devnet identity with distinct fields", () => {
    expect(stockInstrumentIdentitySchema.safeParse(identity({ chain: "solana:devnet" })).success).toBe(true);
  });
});
