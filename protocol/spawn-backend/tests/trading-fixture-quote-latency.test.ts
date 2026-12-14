import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  indexAllocationDefinition,
  paperReplayCommand,
} from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import { createPortfolio } from "../src/trading/paper";

describe("index fixture quote latency", () => {
  it("keeps the observed quote valid at its observation time", () => {
    // simulation_latency_ms may be up to 60_000, past the quote's
    // 10-second validity window.
    const definition = {
      ...indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT),
      simulation_latency_ms: 60_000,
    };
    const state = createPortfolio({
      strategy_id: "strategy_1",
      version: 1,
      definition_hash: hash(definition),
      definition,
    }).state;
    const input = indexFixtureInput(state, "buy");
    expect(input.quote_observations).toHaveLength(2);
    const observed = input.quote_observations[1]!;
    expect(observed.available_at_ms).toBe(
      input.decision_at_ms + 60_000,
    );
    expect(observed.valid_until_ms).toBeGreaterThanOrEqual(
      observed.available_at_ms,
    );
    // The generated command satisfies its own replay schema.
    expect(() => paperReplayCommand.parse(input)).not.toThrow();
  });
});
