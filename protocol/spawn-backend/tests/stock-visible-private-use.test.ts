import { describe, expect, it } from "vitest";
import { stockCandidateSchema } from "../src/stock-assets/contracts";

const KEY = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const candidate = (overrides: Record<string, unknown> = {}) => ({
  identity: {
    chain: "solana:mainnet-beta",
    mint: KEY,
    issuer_id: "issuer-1",
    instrument_id: "instrument-1",
  },
  symbol: "ACME",
  name: "Acme Corp",
  admission: "disabled",
  reason: "CURRENT_EVIDENCE_REQUIRED",
  ...overrides,
});

// Private-use and noncharacter code points have no assigned glyph: a
// symbol or name made only of them renders as nothing, like the
// blank-rendering spellings already refused.
describe("stock visible text private-use/noncharacter", () => {
  it("refuses a symbol or name of only private-use/noncharacter code points", () => {
    for (const blank of ["\uE000", "\uF8FF", "\u{F0000}", "\uFDD0", "\uFFFE", "\u{1FFFE}", "\uE000\uFDD0"]) {
      expect(stockCandidateSchema.safeParse(candidate({ symbol: blank })).success).toBe(false);
      expect(stockCandidateSchema.safeParse(candidate({ name: blank })).success).toBe(false);
    }
  });

  it("keeps visible text carrying an embedded private-use character", () => {
    expect(
      stockCandidateSchema.safeParse(candidate({ name: "Acme\uE003Corp" })).success,
    ).toBe(true);
    expect(stockCandidateSchema.safeParse(candidate()).success).toBe(true);
  });
});
