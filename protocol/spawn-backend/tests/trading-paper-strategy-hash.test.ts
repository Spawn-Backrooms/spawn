import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { indexAllocationDefinition } from "../src/trading/contracts";
import { INDEX_FIXTURE_INSTRUMENT } from "../src/trading/fixtures";
import { cashFlow, createPortfolio } from "../src/trading/paper";

function strategy(definitionHash: string) {
  const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
  return {
    strategy_id: "strategy_1",
    version: 1,
    definition_hash: definitionHash,
    definition,
  };
}

describe("paper strategy definition_hash binding", () => {
  it("refuses a definition_hash that covers a different definition", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const other = { ...definition, target_weight_bps: 5100, upper_weight_bps: 5600 };
    expect(() => createPortfolio(strategy(hash(other)))).toThrow(
      "TRADING_STRATEGY_HASH_MISMATCH",
    );
  });

  it("refuses a non-hash definition_hash", () => {
    expect(() => createPortfolio(strategy("not-a-hash"))).toThrow(
      "TRADING_STRATEGY_HASH_MISMATCH",
    );
  });

  it("refuses a stored portfolio whose definition was swapped under its hash", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const { state } = createPortfolio(strategy(hash(definition)));
    state.strategy.definition = {
      ...definition,
      target_weight_bps: 5100,
      upper_weight_bps: 5600,
    };
    expect(() =>
      cashFlow(state, {
        at_ms: 1,
        kind: "deposit",
        amount_usdc_micros: "1000000",
      }),
    ).toThrow("TRADING_STRATEGY_HASH_MISMATCH");
  });

  it("accepts a strategy whose definition_hash covers its definition", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const { state, event } = createPortfolio(strategy(hash(definition)));
    expect(state.strategy.definition_hash).toBe(hash(definition));
    expect(event.kind).toBe("initialized");
  });
});
