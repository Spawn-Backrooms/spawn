import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { indexAllocationDefinition } from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import { createPortfolio } from "../src/trading/paper";

describe("indexFixtureInput quote amount contexts", () => {
  it("gives each quote its own amount context", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const state = createPortfolio({
      strategy_id: "strategy_1",
      version: 1,
      definition_hash: hash(definition),
      definition,
    }).state;
    const input = indexFixtureInput(state, "buy");
    expect(input.quote_observations).toHaveLength(2);

    const [first, second] = input.quote_observations;
    first!.amount_context.decimals = 2;
    first!.amount_context.multiplier.numerator = "9";

    expect(second!.amount_context.decimals).toBe(8);
    expect(second!.amount_context.multiplier.numerator).toBe("1");
    expect(input.snapshot.mark!.amount_context.decimals).toBe(8);
  });
});
