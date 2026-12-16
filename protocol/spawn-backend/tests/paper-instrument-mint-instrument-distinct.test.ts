import { describe, expect, it } from "vitest";
import { paperInstrument } from "../src/trading/contracts";
const instrument = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const, mint: "mint-1",
  issuer_id: "issuer-1", instrument_id: "instrument-1", ...overrides,
});

describe("a paper instrument mint must differ from its instrument id", () => {
  it("keeps the producer-shaped instrument", () => {
    expect(paperInstrument.safeParse(instrument()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperInstrument.safeParse(instrument({ instrument_id: "mint-1\u200b" })).success).toBe(false);
  });
  it("keeps a padded mint beside a distinct instrument id", () => {
    expect(paperInstrument.safeParse(instrument({ mint: "mint-1\u200b" })).success).toBe(true);
  });
});
