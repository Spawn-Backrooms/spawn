import { describe, expect, it } from "vitest";
import { stockMarketStateSchema } from "../src/stock-assets/contracts";

const ALL_NULL = {
  issuer_primary: null,
  secondary_venue: null,
  underlying_exchange: null,
};

describe("stockMarketStateSchema venue observation", () => {
  it("accepts a state with a single observed venue", () => {
    expect(
      stockMarketStateSchema.safeParse({
        ...ALL_NULL,
        secondary_venue: {
          observed_at_ms: 1_700_000_000_000,
          expires_at_ms: 1_700_000_060_000,
          evidence_ref: "ref-1",
          state: "open",
        },
      }).success,
    ).toBe(true);
  });

  it("accepts an explicit unavailable venue observation", () => {
    expect(
      stockMarketStateSchema.safeParse({
        ...ALL_NULL,
        issuer_primary: {
          observed_at_ms: 1_700_000_000_000,
          expires_at_ms: 1_700_000_060_000,
          evidence_ref: "ref-1",
          state: "unavailable",
        },
      }).success,
    ).toBe(true);
  });

  it("rejects a market state with no venue observation at all", () => {
    const parsed = stockMarketStateSchema.safeParse(ALL_NULL);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: "Market state requires at least one venue observation",
          }),
        ]),
      );
    }
  });
});
