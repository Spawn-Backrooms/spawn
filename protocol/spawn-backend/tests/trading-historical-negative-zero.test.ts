import { describe, expect, it } from "vitest";
import {
  historicalBalanceSchema,
  historicalRatioSchema,
} from "../src/trading/historical-evaluation-contracts";

describe("historical evaluation canonical zero guards", () => {
  it("accepts canonical zero and signed nonzero integers in historicalRatioSchema and historicalBalanceSchema", () => {
    for (const numerator of ["0", "1", "-1", "42", "-42"]) {
      expect(
        historicalRatioSchema.safeParse({ numerator, denominator: "1" })
          .success,
      ).toBe(true);
    }
    for (const raw of ["0", "1", "-1", "1000", "-1000"]) {
      expect(
        historicalBalanceSchema.safeParse({ asset_id: "usd", raw }).success,
      ).toBe(true);
    }
  });

  it("rejects non-canonical negative zero (-0) in historicalRatioSchema and historicalBalanceSchema", () => {
    expect(
      historicalRatioSchema.safeParse({ numerator: "-0", denominator: "1" })
        .success,
    ).toBe(false);
    expect(
      historicalBalanceSchema.safeParse({ asset_id: "usd", raw: "-0" }).success,
    ).toBe(false);
  });
});
