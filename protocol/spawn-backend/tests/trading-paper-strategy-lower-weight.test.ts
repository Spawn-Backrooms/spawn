import { describe, expect, it } from "vitest";
import {
  indexAllocationDefinition,
  paperStrategyDefinition,
} from "../src/trading/contracts";

const definition = (lower_weight_bps: number) => ({
  ...indexAllocationDefinition({
    chain: "solana:mainnet-beta",
    mint: "mint-1",
    issuer_id: "issuer-1",
    instrument_id: "instrument-1",
  }),
  lower_weight_bps,
});

describe("paper strategy lower weight bound", () => {
  it("accepts the default definition and a one-bps lower band", () => {
    expect(paperStrategyDefinition.safeParse(definition(4500)).success).toBe(true);
    expect(paperStrategyDefinition.safeParse(definition(1)).success).toBe(true);
  });

  it("refuses a zero lower band, which can never trigger a buy", () => {
    // decide() buys only when weight < lower_weight_bps; a weight is
    // never negative, so a zero lower band leaves a cash-only
    // portfolio holding forever below its target.
    expect(paperStrategyDefinition.safeParse(definition(0)).success).toBe(false);
  });
});
