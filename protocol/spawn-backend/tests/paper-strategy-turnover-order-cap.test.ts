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

describe("a paper strategy daily turnover must cover its max order", () => {
  it("keeps the producer-shaped definition", () => {
    expect(paperStrategyDefinition.safeParse(definition()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperStrategyDefinition.safeParse(definition({ daily_turnover_bps: 2499 })).success).toBe(false);
  });
  it("keeps a daily turnover cap equal to the max order", () => {
    expect(paperStrategyDefinition.safeParse(definition({ daily_turnover_bps: 2500 })).success).toBe(true);
  });
});
