import { describe, expect, it } from "vitest";
import {
  indexAllocationDefinition,
  paperStrategyDefinition,
} from "../src/trading/contracts";

const definition = () =>
  indexAllocationDefinition({
    chain: "solana:mainnet-beta",
    mint: "mint-1",
    issuer_id: "issuer-1",
    instrument_id: "instrument-1",
  });

describe("paper strategy daily loss bound", () => {
  it("accepts the default definition", () => {
    expect(paperStrategyDefinition.safeParse(definition()).success).toBe(true);
  });

  it("accepts a daily loss cap above the max position", () => {
    // The pause is measured on equity versus opening equity, and the
    // rebalancer buys back toward target after drops, so cumulative
    // daily loss can exceed the single-position cap: successive 50%
    // drops with rebuys to a 5000 bps target pass 6000 bps of loss
    // within the turnover budget, and a 7000 bps cap legitimately
    // pauses on a further drop. It must parse.
    const over = { ...definition(), daily_loss_bps: 7000 };
    expect(over.max_position_bps).toBe(6000);
    expect(paperStrategyDefinition.safeParse(over).success).toBe(true);
  });
});
