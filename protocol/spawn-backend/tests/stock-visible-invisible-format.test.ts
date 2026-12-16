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

// TAG characters, interlinear annotation anchors and Egyptian format
// controls render as nothing when embedded in visible text, so a symbol
// or name carrying them displays differently from the stored bytes and
// two visually identical listings can carry different invisible payloads.
describe("stock visible text invisible format controls", () => {
  it("refuses invisible format controls embedded in a symbol or name", () => {
    for (const invisible of ["\u{E0041}", "\uFFF9", "\uFFFB", "\u{13430}"]) {
      expect(
        stockCandidateSchema.safeParse(candidate({ symbol: `AC${invisible}ME` }))
          .success,
      ).toBe(false);
      expect(
        stockCandidateSchema.safeParse(candidate({ name: `Acme${invisible} Corp` }))
          .success,
      ).toBe(false);
    }
  });

  it("keeps ordinary visible text and script shaping", () => {
    expect(stockCandidateSchema.safeParse(candidate()).success).toBe(true);
    expect(
      stockCandidateSchema.safeParse(candidate({ name: "Acme\u200cCorp" }))
        .success,
    ).toBe(true);
  });
});
