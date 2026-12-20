import { describe, expect, it } from "vitest";
import {
  indexAllocationDefinition,
  paperStrategyDefinition,
} from "../src/trading/contracts";

const definition = (max_calls: number) => {
  const base = indexAllocationDefinition({
    chain: "solana:mainnet-beta",
    mint: "mint-1",
    issuer_id: "issuer-1",
    instrument_id: "instrument-1",
  });
  return { ...base, data_budget: { ...base.data_budget, max_calls } };
};

describe("paper strategy data budget call bound", () => {
  it("accepts the default definition and a single-call budget", () => {
    expect(paperStrategyDefinition.safeParse(definition(1000)).success).toBe(true);
    expect(paperStrategyDefinition.safeParse(definition(1)).success).toBe(true);
  });

  it("refuses a zero-call budget, which can never admit a snapshot", () => {
    // dataAdmission counts 1 + retry_count calls per snapshot, so a
    // max_calls of 0 exhausts the budget on every read, retries or not.
    expect(definition(0).data_budget.max_retries).toBe(0);
    expect(paperStrategyDefinition.safeParse(definition(0)).success).toBe(false);
  });
});
