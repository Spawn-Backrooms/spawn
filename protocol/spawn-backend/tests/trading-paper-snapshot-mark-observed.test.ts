import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  indexAllocationDefinition,
  paperSnapshot,
  type PaperAttempt,
} from "../src/trading/contracts";
import {
  INDEX_FIXTURE_INSTRUMENT,
  indexFixtureInput,
} from "../src/trading/fixtures";
import {
  createPortfolio,
  prepareDecision,
  settleDecision,
} from "../src/trading/paper";
import { openRiskDay } from "../src/trading/policy";

function fixture() {
  const definition = indexAllocationDefinition(INDEX_FIXTURE_INSTRUMENT);
  const portfolio = createPortfolio({
    strategy_id: "strategy_1",
    version: 1,
    definition_hash: hash(definition),
    definition,
  }).state;
  return { portfolio, input: indexFixtureInput(portfolio, "buy") };
}

describe("paperSnapshot mark observation time", () => {
  it("accepts a mark observed at or before the snapshot", () => {
    const { input } = fixture();
    expect(paperSnapshot.safeParse(input.snapshot).success).toBe(true);
    const earlier = structuredClone(input.snapshot);
    earlier.mark!.observed_at_ms = earlier.observed_at_ms - 1_000;
    expect(paperSnapshot.safeParse(earlier).success).toBe(true);
  });

  it("rejects a mark observed after the snapshot that carries it", () => {
    const { input } = fixture();
    const snapshot = structuredClone(input.snapshot);
    snapshot.mark!.observed_at_ms = snapshot.observed_at_ms + 1;
    snapshot.mark!.valid_until_ms = snapshot.observed_at_ms + 60_000;
    const parsed = paperSnapshot.safeParse(snapshot);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["mark", "observed_at_ms"],
            message:
              "mark observed_at_ms must not follow snapshot observed_at_ms",
          }),
        ]),
      );
    }
  });

  it("refuses the incoherent snapshot at prepareDecision but still settles a retained attempt", () => {
    const { portfolio, input } = fixture();
    input.snapshot.mark!.observed_at_ms = input.snapshot.observed_at_ms + 1;
    input.snapshot.mark!.valid_until_ms = input.snapshot.observed_at_ms + 60_000;
    input.decision_at_ms = input.snapshot.mark!.observed_at_ms;
    input.quote_observations = [];

    expect(() =>
      prepareDecision(portfolio, "attempt_new_future_mark", input),
    ).toThrow(/TRADING_COMMAND_INVALID/);

    const historicalAttempt: PaperAttempt = {
      attempt_id: "attempt_legacy_future_mark",
      mode: "paper",
      source: "fixture",
      strategy: structuredClone(portfolio.strategy),
      input,
      input_hash: hash(input),
      decision: {
        action: "refuse",
        reason: "MARK_UNAVAILABLE_OR_EXPIRED",
        stock_raw_units: "0",
        mark_notional_usdc_micros: "0",
        equity_usdc_micros: portfolio.cash_usdc_micros,
        weight_bps: 0,
      },
      accepted_quote: null,
      reservation: null,
      status: "pending",
      receipt_id: null,
    };
    openRiskDay(portfolio, input.decision_at_ms);
    const settled = settleDecision(portfolio, historicalAttempt);
    expect(settled.receipt.status).toBe("refused");
  });
});
