import { describe, expect, it } from "vitest";
import {
  indexAllocationDefinition, paperStrategyDefinition,
} from "../src/trading/contracts";
const instrument = {
  chain: "solana:mainnet-beta" as const, mint: "fixture-mint",
  issuer_id: "fixture-issuer", instrument_id: "spyx",
};
const definition = (overrides: Record<string, unknown> = {}) => ({
  ...indexAllocationDefinition(instrument), ...overrides,
});

describe("a paper strategy max order must not exceed its max position", () => {
  it("keeps the producer-shaped definition", () => {
    expect(paperStrategyDefinition.safeParse(definition()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperStrategyDefinition.safeParse(definition({ max_order_bps: 6001 })).success).toBe(false);
  });
  it("keeps a max order equal to the max position", () => {
    expect(paperStrategyDefinition.safeParse(definition({ max_order_bps: 6000, daily_turnover_bps: 6000 })).success).toBe(true);
  });
});
