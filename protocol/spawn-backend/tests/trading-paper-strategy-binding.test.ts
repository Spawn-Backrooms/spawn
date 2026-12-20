import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { indexAllocationDefinition } from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import { createPortfolio, prepareDecision } from "../src/trading/paper";
import { NVDAX_CANDIDATE } from "../src/stock-assets/xstocks";

describe("paper portfolio strategy binding", () => {
  it("refuses a portfolio whose instrument differs from its strategy definition", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const state = createPortfolio({
      strategy_id: "strategy_1",
      version: 1,
      definition_hash: hash(definition),
      definition,
    }).state;
    const input = indexFixtureInput(state, "buy");
    // Tamper only the portfolio instrument (and feed a matching snapshot):
    // the strategy definition still names the fixture instrument and its
    // definition_hash still covers that definition.
    state.instrument = structuredClone(NVDAX_CANDIDATE.identity);
    input.snapshot.instrument = structuredClone(NVDAX_CANDIDATE.identity);
    expect(() => prepareDecision(state, "attempt_foreign", input)).toThrow(
      "TRADING_STRATEGY_MISMATCH",
    );
  });

  it("refuses a strategy whose definition_hash does not cover its definition", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    expect(() =>
      createPortfolio({
        strategy_id: "strategy_1",
        version: 1,
        definition_hash: hash("another definition"),
        definition,
      }),
    ).toThrow("TRADING_STRATEGY_HASH_MISMATCH");
  });

  it("still prepares a decision for an untouched portfolio", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const state = createPortfolio({
      strategy_id: "strategy_1",
      version: 1,
      definition_hash: hash(definition),
      definition,
    }).state;
    const prepared = prepareDecision(
      state,
      "attempt_bound",
      indexFixtureInput(state, "buy"),
    );
    expect(prepared.attempt.decision.action).toBe("buy");
  });
});
