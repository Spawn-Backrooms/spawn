import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  indexAllocationDefinition,
  type PaperPortfolio,
  type PaperReplayCommand,
} from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import { createPortfolio, prepareDecision } from "../src/trading/paper";

const OPEN = Date.parse("2026-10-30T13:30:00.000Z");
function initial(): PaperPortfolio {
  const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
  return createPortfolio({
    strategy_id: "strategy_1",
    version: 1,
    definition_hash: hash(definition),
    definition,
  }).state;
}
function inputFor(
  state: PaperPortfolio,
  at = OPEN,
): PaperReplayCommand {
  const input = indexFixtureInput(state, "buy");
  input.decision_at_ms = at;
  input.snapshot.snapshot_id = "snapshot_" + at;
  input.snapshot.observed_at_ms = at;
  input.snapshot.issuer_evidence_expires_at_ms = at + 60_000;
  input.snapshot.session.opens_at_ms = OPEN;
  input.snapshot.session.closes_at_ms = OPEN + 23_400_000;
  input.snapshot.mark!.observed_at_ms = at;
  input.snapshot.mark!.valid_until_ms = at + 60_000;
  input.quote_observations = [];
  return input;
}

describe("paper benchmark session gate", () => {
  it("does not initialize the benchmark from a halted-session snapshot, then initializes in the regular session", () => {
    const state = initial();
    const halted = inputFor(state);
    halted.snapshot.session.status = "halted";
    const refused = prepareDecision(state, "attempt_halted", halted);
    expect(refused.attempt.decision.reason).toBe("REGULAR_SESSION_REQUIRED");
    expect(refused.state.benchmark.initialized_at_ms).toBeNull();
    expect(refused.state.benchmark.stock_raw_units).toBe("0");
    expect(refused.state.benchmark.cash_usdc_micros).toBe("10000000000");

    const regular = prepareDecision(
      refused.state,
      "attempt_regular",
      inputFor(refused.state, OPEN + 1_800_000),
    );
    expect(regular.state.benchmark.initialized_at_ms).toBe(OPEN + 1_800_000);
    expect(regular.state.benchmark.stock_raw_units).not.toBe("0");
  });

  it("does not initialize the benchmark before the session opens", () => {
    const state = initial();
    const early = inputFor(state, OPEN - 60_000);
    const prepared = prepareDecision(state, "attempt_early", early);
    expect(prepared.attempt.decision.reason).toBe("REGULAR_SESSION_REQUIRED");
    expect(prepared.state.benchmark.initialized_at_ms).toBeNull();
    expect(prepared.state.benchmark.stock_raw_units).toBe("0");
  });
});
