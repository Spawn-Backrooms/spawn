import { describe, expect, it } from "vitest";
import { indexAllocationDefinition, paperStrategyDefinition } from "../src/trading/contracts";
const definition = (prompt: string | null) => ({
  ...indexAllocationDefinition({
    chain: "solana:mainnet-beta", mint: "mint-spyx", issuer_id: "issuer-1", instrument_id: "spyx",
  }),
  prompt,
});

describe("a paper strategy prompt must contain visible text", () => {
  it("keeps the producer-shaped definition", () => {
    expect(paperStrategyDefinition.safeParse(definition("Hold the index allocation through the session.")).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperStrategyDefinition.safeParse(definition("   ")).success).toBe(false);
  });
  it("keeps a strategy with no prompt", () => {
    expect(paperStrategyDefinition.safeParse(definition(null)).success).toBe(true);
  });
});
