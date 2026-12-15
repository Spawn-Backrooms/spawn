import { describe, expect, it } from "vitest";
import { DomainError, hash } from "../src/common";
import { indexAllocationDefinition } from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import {
  createPortfolio,
  prepareDecision,
  settleDecision,
} from "../src/trading/paper";

function preparedBuy() {
  const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
  const state = createPortfolio({
    strategy_id: "strategy_1",
    version: 1,
    definition_hash: hash(definition),
    definition,
  }).state;
  const prepared = prepareDecision(
    state,
    "attempt_pairing",
    indexFixtureInput(state, "buy"),
  );
  expect(prepared.attempt.decision.action).toBe("buy");
  expect(prepared.attempt.accepted_quote).not.toBeNull();
  expect(prepared.attempt.reservation).not.toBeNull();
  return prepared;
}

function expectCorrupt(fn: () => unknown) {
  let thrown: unknown;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(DomainError);
  expect((thrown as DomainError).code).toBe("TRADING_ATTEMPT_CORRUPT");
  expect((thrown as DomainError).status).toBe(500);
}

describe("settleDecision quote/reservation pairing", () => {
  it("refuses a buy attempt stripped of its quote and reservation", () => {
    const prepared = preparedBuy();
    const attempt = JSON.parse(JSON.stringify(prepared.attempt));
    attempt.accepted_quote = null;
    attempt.reservation = null;
    const state = JSON.parse(JSON.stringify(prepared.state));
    state.reservations = {};
    // prepareDecision converts a buy/sell without an admitted quote into a
    // refuse, so this pending attempt is unreachable: settling it would
    // mint a receipt that says refused/REBALANCE_TO_TARGET for a buy.
    expectCorrupt(() => settleDecision(state, attempt));
  });

  it("refuses a buy attempt stripped of only its reservation", () => {
    const prepared = preparedBuy();
    const attempt = JSON.parse(JSON.stringify(prepared.attempt));
    attempt.reservation = null;
    const state = JSON.parse(JSON.stringify(prepared.state));
    state.reservations = {};
    // The quote alone does not make the pair: without its reservation the
    // attempt would fall into the refuse branch and mint the same
    // refused/REBALANCE_TO_TARGET receipt for a buy decision. The input
    // boundary refuses the unpaired attempt before settle logic runs.
    expect(() => settleDecision(state, attempt)).toThrowError(
      "PAPER_OFFLINE_RESERVATION_PAIR",
    );
  });

  it("still settles the untouched buy attempt", () => {
    const prepared = preparedBuy();
    const settled = settleDecision(prepared.state, prepared.attempt);
    expect(settled.receipt.decision.action).toBe("buy");
    expect(["filled", "no_fill"]).toContain(settled.receipt.status);
  });
});
