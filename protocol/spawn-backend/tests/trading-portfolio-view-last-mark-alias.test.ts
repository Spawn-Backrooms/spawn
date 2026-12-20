import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { indexAllocationDefinition } from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import { createPortfolio } from "../src/trading/paper";
import { portfolioView } from "../src/trading/policy";

const OPEN = Date.parse("2026-10-30T13:30:00.000Z");

describe("portfolioView last mark", () => {
  it("hands out a copy the caller cannot use to reprice the state", () => {
    const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
    const state = createPortfolio({
      strategy_id: "strategy_1",
      version: 1,
      definition_hash: hash(definition),
      definition,
    }).state;
    state.last_mark = indexFixtureInput(state, "buy").snapshot.mark;

    const view = portfolioView(state, OPEN);
    expect(view.last_mark).toEqual(state.last_mark);
    view.last_mark!.price_usdc_micros_per_scaled_unit.numerator = "1";
    view.last_mark!.amount_context.decimals = 2;

    expect(
      state.last_mark!.price_usdc_micros_per_scaled_unit.numerator,
    ).toBe("500000000");
    expect(state.last_mark!.amount_context.decimals).toBe(8);
    expect(
      portfolioView(state, OPEN).last_mark!
        .price_usdc_micros_per_scaled_unit.numerator,
    ).toBe("500000000");
  });
});
