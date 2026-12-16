import { describe, expect, it } from "vitest";
import { indexAllocationDefinition, paperStrategyDefinition } from "../src/trading/contracts";
const definition = (budget: Record<string, unknown>) => {
  const base = indexAllocationDefinition({
    chain: "solana:mainnet-beta", mint: "mint-spyx", issuer_id: "issuer-1", instrument_id: "spyx",
  });
  return { ...base, data_budget: { ...base.data_budget, ...budget } };
};

describe("a paper strategy data budget allowing retries must allow calls", () => {
  it("keeps the producer-shaped definition", () => {
    expect(paperStrategyDefinition.safeParse(definition({ max_calls: 1000, max_retries: 1 })).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperStrategyDefinition.safeParse(definition({ max_calls: 0, max_retries: 1 })).success).toBe(false);
  });
  it("keeps a data budget allowing neither calls nor retries", () => {
    expect(paperStrategyDefinition.safeParse(definition({ max_calls: 0, max_retries: 0 })).success).toBe(true);
  });
});
