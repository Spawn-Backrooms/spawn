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
  it("accepts the default definition and a loss cap at the position cap", () => {
    expect(paperStrategyDefinition.safeParse(definition()).success).toBe(true);
    const atCap = { ...definition(), daily_loss_bps: 6000 };
    expect(atCap.max_position_bps).toBe(6000);
    expect(paperStrategyDefinition.safeParse(atCap).success).toBe(true);
  });

  it("refuses a daily loss cap above the max position", () => {
    const over = { ...definition(), daily_loss_bps: 6001 };
    expect(paperStrategyDefinition.safeParse(over).success).toBe(false);
  });
});
