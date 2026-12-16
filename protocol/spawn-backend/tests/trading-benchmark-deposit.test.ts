import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  indexAllocationDefinition,
  type PaperPortfolio,
  type PaperQuoteObservation,
  type PaperReplayCommand,
} from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import {
  cashFlow,
  copy,
  createPortfolio,
  prepareDecision,
  settleDecision,
} from "../src/trading/paper";
import {
  ceilRatio,
  decide,
  markedValue,
  openRiskDay,
} from "../src/trading/policy";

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

function inputFor(state: PaperPortfolio): PaperReplayCommand {
  const input = indexFixtureInput(state, "buy");
  input.decision_at_ms = OPEN;
  input.snapshot.snapshot_id = "snapshot_" + OPEN;
  input.snapshot.observed_at_ms = OPEN;
  input.snapshot.issuer_evidence_expires_at_ms = OPEN + 60_000;
  input.snapshot.session.opens_at_ms = OPEN;
  input.snapshot.session.closes_at_ms = OPEN + 23_400_000;
  input.snapshot.mark!.observed_at_ms = OPEN;
  input.snapshot.mark!.valid_until_ms = OPEN + 60_000;
  const preview = copy(state);
  openRiskDay(preview, OPEN);
  const decision = decide(preview, input);
  const q: PaperQuoteObservation = {
    quote_id: "quote_" + OPEN,
    snapshot_id: input.snapshot.snapshot_id,
    source_id: "fixture:spyx-v1",
    evidence_mode: "fixture",
    side: "buy",
    stock_raw_units: decision.stock_raw_units,
    gross_usdc_micros: ceilRatio(
      markedValue(decision.stock_raw_units, input.snapshot.mark!),
    ).toString(),
    trading_fee_usdc_micros: "0",
    execution_fee_usdc_micros: "0",
    observed_at_ms: OPEN,
    available_at_ms: OPEN,
    valid_until_ms: OPEN + 10_000,
    amount_context: copy(input.snapshot.mark!.amount_context),
    adverse_impact_bps: 0,
    round_trip_loss_bps: 0,
  };
  input.quote_observations = [
    q,
    { ...q, quote_id: q.quote_id + "_after", observed_at_ms: OPEN + 500, available_at_ms: OPEN + 500 },
  ];
  return input;
}

describe("paper benchmark admitted deposits", () => {
  it("invests half of a deposit admitted after the benchmark started, at the last mark", () => {
    const state = initial();
    const prepared = prepareDecision(state, "attempt_benchmark_deposit", inputFor(state));
    const filled = settleDecision(prepared.state, prepared.attempt).state;
    // 50/50 at the fixture mark: half the starting cash is benchmark stock.
    expect(filled.benchmark.cash_usdc_micros).toBe("5000000000");
    expect(filled.benchmark.stock_raw_units).toBe("1000000000");

    const deposited = cashFlow(filled, {
      at_ms: OPEN + 1000,
      kind: "deposit",
      amount_usdc_micros: "2000000000",
    }).state;
    // Half the deposit joins the stock leg; the benchmark stays 50/50
    // instead of drifting to mostly cash on deposit timing alone.
    expect(deposited.benchmark.stock_raw_units).toBe("1200000000");
    expect(deposited.benchmark.cash_usdc_micros).toBe("6000000000");
    expect(deposited.benchmark.unavailable_reason).toBeNull();
  });
});
