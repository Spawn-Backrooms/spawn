import { describe, expect, it } from "vitest";
import { stockCandidateSchema } from "../src/stock-assets/contracts";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    identity: {
      chain: "solana:mainnet-beta",
      mint: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      issuer_id: "issuer-1",
      instrument_id: "instrument-1",
    },
    symbol: "SPY",
    name: "SPDR S&P 500",
    admission: "disabled",
    reason: "CURRENT_EVIDENCE_REQUIRED",
    ...overrides,
  };
}

describe("stock candidate visible text", () => {
  it("refuses a symbol or name of only lone combining marks", () => {
    // U+0301 (Mn) and U+20D0 (Me) render as nothing without a base
    // character, so they identify no instrument.
    expect(stockCandidateSchema.safeParse(candidate({ symbol: "\u0301" })).success).toBe(false);
    expect(stockCandidateSchema.safeParse(candidate({ name: "\u20d0" })).success).toBe(false);
    expect(stockCandidateSchema.safeParse(candidate({ symbol: " \u0301\u20d0 " })).success).toBe(false);
  });

  it("still accepts marks attached to a base character", () => {
    expect(stockCandidateSchema.safeParse(candidate({ name: "Cafe\u0301" })).success).toBe(true);
    expect(stockCandidateSchema.safeParse(candidate({ symbol: "1\u20e3" })).success).toBe(true);
    expect(stockCandidateSchema.safeParse(candidate()).success).toBe(true);
  });
});
