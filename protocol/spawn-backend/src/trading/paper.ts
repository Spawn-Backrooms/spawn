import { assert, hash } from "../common";
import {
  ACCOUNTING_VERSION,
  PAPER_VERSION,
  paperStrategyDefinition,
  paperReplayCommand,
  historicalPaperReplayCommand,
  paperQuoteObservation,
  paperCashFlowCommand,
  parsePaper,
  type PaperAttempt,
  type PaperCashFlowCommand,
  type PaperLedgerEvent,
  type PaperPortfolio,
  type PaperReceipt,
  type PaperReservation,
  type PaperQuoteObservation,
  type PaperReplayCommand,
  type PaperStrategy,
} from "./contracts";
import {
  add,
  admissionFailure,
  ceilRatio,
  dataAdmission,
  decide,
  floorRatio,
  held,
  markIsFresh,
  markedValue,
  openRiskDay,
  quoteCash,
  quoteFailure,
  rawForNotional,
  riskDay,
  MAX_STOCK_RAW_UNITS,
} from "./policy";
import {
  assertPaperStrategyBoundary, assertPaperPortfolioBoundary, assertPaperReplayBoundary,
  assertPaperAttemptBoundary, assertPaperAttemptId, assertPaperData,
  selectPaperAdmissionQuote, selectPaperFillObservation,
} from "./paper-input-boundary.mjs";

export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
// Events and receipts attest definition_hash as strategy_hash, so it must
// actually cover the definition being traded on; a swapped definition in
// stored state must not keep trading under the original hash.
function assertStrategyHash(strategy: PaperStrategy): void {
  assert(
    hash(strategy.definition) === strategy.definition_hash,
    "TRADING_STRATEGY_HASH_MISMATCH",
    409,
  );
}
export function ledgerEvent(
  state: PaperPortfolio,
  kind: string,
  at: number,
  payload: unknown,
): PaperLedgerEvent {
  const base = {
    sequence: state.event_count + 1,
    event_id: `event_${state.event_count + 1}`,
    kind,
    at_ms: at,
    previous_hash: state.ledger_hash,
    payload,
  };
  const event = { ...base, event_hash: hash(base) };
  state.event_count = event.sequence;
  state.ledger_hash = event.event_hash;
  return event;
}
function assertStrategyBinding(
  strategy: PaperStrategy,
  instrument?: PaperPortfolio["instrument"],
): void {
  assert(
    instrument === undefined
      ? strategy.definition_hash === hash(strategy.definition)
      : hash(instrument) === hash(strategy.definition.instrument),
    "TRADING_STRATEGY_MISMATCH",
    409,
  );
}
export function createPortfolio(strategy: PaperStrategy): {
  state: PaperPortfolio;
  event: PaperLedgerEvent;
} {
  assertPaperStrategyBoundary(strategy);
  parsePaper(paperStrategyDefinition, strategy.definition);
  assertStrategyHash(strategy);
  assertStrategyBinding(strategy);
  const state: PaperPortfolio = {
    version: PAPER_VERSION,
    accounting_version: ACCOUNTING_VERSION,
    mode: "paper",
    revision: 1,
    instrument: copy(strategy.definition.instrument),
    strategy: copy(strategy),
    initial_equity_usdc_micros: "10000000000",
    cash_usdc_micros: "10000000000",
    stock_raw_units: "0",
    cost_basis_usdc_micros: "0",
    realized_pnl_usdc_micros: "0",
    trading_fees_usdc_micros: "0",
    execution_costs_usdc_micros: "0",
    restricted_rent_usdc_micros: "0",
    admitted_deposits_usdc_micros: "0",
    owner_withdrawals_usdc_micros: "0",
    last_mark: null,
    risk_days: {},
    reservations: {},
    loss_paused_at_ms: null,
    last_decision_at_ms: null,
    as_of_ms: 0,
    data_usage: { calls: 0, cost_usdc_micros: "0", last_read_at_ms: null },
    benchmark: {
      cash_usdc_micros: "10000000000",
      stock_raw_units: "0",
      initialized_at_ms: null,
      unavailable_reason: null,
    },
    event_count: 0,
    ledger_hash: hash({
      version: PAPER_VERSION,
      accounting_version: ACCOUNTING_VERSION,
    }),
  };
  return {
    state,
    event: ledgerEvent(state, "initialized", 0, {
      strategy,
      starting_simulated_usdc_micros: state.cash_usdc_micros,
    }),
  };
}
function reservationFor(
  attemptId: string,
  strategy: PaperStrategy,
  input: PaperReplayCommand,
  quote: PaperQuoteObservation,
): PaperReservation {
  const reserveCash =
    quote.side === "buy"
      ? (quoteCash(quote) * BigInt(10000 + strategy.definition.max_slippage_bps) + 9999n) / 10000n
      : 0n;
  return {
    attempt_id: attemptId,
    risk_day: riskDay(input.decision_at_ms),
    cash_usdc_micros: reserveCash.toString(),
    stock_raw_units: quote.side === "sell" ? quote.stock_raw_units : "0",
    turnover_usdc_micros: ceilRatio(markedValue(quote.stock_raw_units, input.snapshot.mark!)).toString(),
  };
}
export function prepareDecision(
  original: PaperPortfolio,
  attemptId: string,
  input: PaperReplayCommand,
) {
  assertPaperPortfolioBoundary(original);
  assertPaperAttemptId(attemptId);
  assertPaperReplayBoundary(input);
  parsePaper(paperStrategyDefinition, original.strategy.definition);
  assertStrategyHash(original.strategy);
  assertStrategyBinding(original.strategy, original.instrument);
  parsePaper(paperReplayCommand, input);
  assert(!Object.hasOwn(original.reservations, attemptId), "TRADING_ATTEMPT_ALREADY_RESERVED", 409);
  const state = copy(original),
    at = input.decision_at_ms;
  assert(
    input.expected_strategy_version === state.strategy.version,
    "TRADING_STRATEGY_STALE",
    409,
  );
  assert(at >= state.as_of_ms, "TRADING_REPLAY_TIME_REVERSED", 409);
  openRiskDay(state, at);
  const dataFailure = dataAdmission(state, input.snapshot, at);
  if (!dataFailure) {
    state.data_usage.calls += 1 + input.snapshot.retry_count;
    state.data_usage.cost_usdc_micros = add(
      state.data_usage.cost_usdc_micros,
      input.snapshot.data_cost_usdc_micros,
    );
    state.data_usage.last_read_at_ms = at;
    const snapshot = input.snapshot;
    if (
      hash(snapshot.instrument) === hash(state.instrument) &&
      snapshot.observed_at_ms <= at &&
      snapshot.issuer_status === "eligible" &&
      snapshot.issuer_evidence_expires_at_ms > at &&
      markIsFresh(snapshot.mark, at, state.strategy.definition)
    ) {
      state.last_mark = copy(snapshot.mark);
      // The benchmark is a simulated buy, so it starts only where a
      // decision could trade: the same verified regular-session gate
      // decide() applies. A halted or pre-open snapshot still refreshes
      // the mark above, but must not give the benchmark a fill the
      // strategy itself was refused.
      if (
        state.benchmark.initialized_at_ms === null &&
        state.benchmark.stock_raw_units === "0" &&
        state.benchmark.unavailable_reason === null &&
        snapshot.session.verified &&
        snapshot.session.status === "regular" &&
        snapshot.session.opens_at_ms <= at &&
        snapshot.session.closes_at_ms > at &&
        riskDay(snapshot.session.opens_at_ms) === riskDay(at)
      ) {
        const allocation = BigInt(state.benchmark.cash_usdc_micros) / 2n;
        const raw = rawForNotional(allocation, snapshot.mark);
        const cost = ceilRatio(markedValue(raw, snapshot.mark));
        if (
          BigInt(raw) === 0n ||
          (BigInt(raw) === MAX_STOCK_RAW_UNITS && cost < allocation)
        ) {
          // Withheld means uninitialized: committing the capped holding
          // and its cash cost first left a phantom benchmark position in
          // the state (stock at the u64 cap, cash already spent) behind
          // the unavailable reason, where later deposits and withdrawals
          // kept accounting against it.
          state.benchmark.unavailable_reason = "BENCHMARK_RAW_CAPACITY";
        } else {
          state.benchmark.stock_raw_units = raw;
          state.benchmark.cash_usdc_micros = add(
            state.benchmark.cash_usdc_micros,
            -cost,
          );
          state.benchmark.initialized_at_ms = at;
        }
      }
    }
  }
  let decision = dataFailure
    ? {
        action: "refuse" as const,
        reason: dataFailure,
        stock_raw_units: "0",
        mark_notional_usdc_micros: "0",
        equity_usdc_micros: null,
        weight_bps: null,
      }
    : decide(state, input);
  if (
    Object.keys(state.reservations).length &&
    (decision.action === "buy" || decision.action === "sell")
  ) {
    decision = {
      ...decision,
      action: "refuse",
      reason: "ORIGINAL_ORDER_PENDING",
    };
  }
  // Record the first pause of each risk day: keeping an earlier day's
  // timestamp would leave a fresh pause today unlatched once equity
  // recovered, because decide() only honours a same-day latch.
  if (
    decision.reason === "DAILY_LOSS_PAUSED" &&
    (state.loss_paused_at_ms === null ||
      riskDay(state.loss_paused_at_ms) !== riskDay(at))
  )
    state.loss_paused_at_ms = at;
  // Only a read at a scheduled time inside the session uses the decision slot. A refused read before
  // the open or between scheduled times must not delay the next scheduled decision.
  const session = input.snapshot.session,
    interval = state.strategy.definition.decision_interval_ms;
  if (
    decision.reason !== "DECISION_NOT_DUE" &&
    at >= session.opens_at_ms &&
    at < session.closes_at_ms &&
    (at - session.opens_at_ms) % interval === 0 &&
    (state.last_decision_at_ms === null ||
      at - state.last_decision_at_ms >=
        state.strategy.definition.decision_interval_ms)
  )
    state.last_decision_at_ms = at;
  const attempt: PaperAttempt = {
    attempt_id: attemptId,
    mode: "paper",
    source: "fixture",
    strategy: copy(state.strategy),
    input: copy(input),
    input_hash: hash(input),
    decision,
    accepted_quote: null,
    reservation: null,
    status: "pending",
    receipt_id: null,
  };
  if (decision.action === "buy" || decision.action === "sell") {
    const quote = selectPaperAdmissionQuote(input, decision, state.strategy.definition.quote_max_age_ms);
    const failure = quote && admissionFailure(state, input, decision, quote);
    if (quote && !failure) {
      attempt.accepted_quote = copy(quote);
      attempt.reservation = reservationFor(attemptId, state.strategy, input, quote);
      state.reservations[attemptId] = copy(attempt.reservation);
    } else {
      attempt.decision = {
        ...decision,
        action: "refuse",
        reason: failure ?? "SIZED_QUOTE_UNAVAILABLE",
      };
    }
  }
  state.as_of_ms = at;
  state.revision++;
  const event = ledgerEvent(state, "decision_prepared", at, {
    attempt_id: attemptId,
    strategy_id: attempt.strategy.strategy_id,
    strategy_hash: attempt.strategy.definition_hash,
    snapshot_id: input.snapshot.snapshot_id,
    input_hash: attempt.input_hash,
    decision: attempt.decision,
    accepted_quote: attempt.accepted_quote,
    reservation: attempt.reservation,
    data_usage: state.data_usage,
    risk_day: state.risk_days[riskDay(at)],
  });
  return { state, attempt, event };
}
export function settleDecision(
  original: PaperPortfolio,
  originalAttempt: PaperAttempt,
) {
  assertPaperPortfolioBoundary(original);
  assertPaperAttemptBoundary(originalAttempt);
  parsePaper(paperStrategyDefinition, original.strategy.definition);
  assertStrategyHash(original.strategy);
  parsePaper(paperStrategyDefinition, originalAttempt.strategy.definition);
  assertStrategyHash(originalAttempt.strategy);
  parsePaper(historicalPaperReplayCommand, originalAttempt.input);
  assert(originalAttempt.input.expected_strategy_version === originalAttempt.strategy.version,
    "TRADING_ATTEMPT_STRATEGY_MISMATCH", 409);
  // The portfolio must be the attempt's own: settling a hold/refused attempt
  // (no reservation to bind it) into another strategy's or instrument's
  // portfolio would advance that portfolio and attach the ledger event to
  // it. A same-strategy version update while pending stays allowed.
  assert(
    original.strategy.strategy_id === originalAttempt.strategy.strategy_id &&
      hash(original.instrument) ===
        hash(originalAttempt.strategy.definition.instrument),
    "TRADING_ATTEMPT_PORTFOLIO_MISMATCH",
    409,
  );
  assert(
    originalAttempt.status === "pending",
    "TRADING_ATTEMPT_ALREADY_TERMINAL",
    409,
  );
  assert(
    hash(originalAttempt.input) === originalAttempt.input_hash,
    "TRADING_ATTEMPT_CORRUPT",
    500,
  );
  const state = copy(original),
    attempt = copy(originalAttempt),
    { input, decision } = attempt;
  const s = attempt.strategy.definition;
  let status: PaperReceipt["status"] =
    decision.action === "hold" ? "held" : "refused";
  let reason = decision.reason,
    settledAt = input.decision_at_ms;
  let fill: PaperReceipt["fill_observation"] = null;
  if (attempt.accepted_quote && attempt.reservation) {
    parsePaper(paperQuoteObservation, attempt.accepted_quote);
    const originalQuote = selectPaperAdmissionQuote(input, decision, s.quote_max_age_ms);
    assert(originalQuote && input.snapshot.mark &&
      hash(originalQuote) === hash(attempt.accepted_quote),
      "TRADING_ACCEPTED_QUOTE_MISMATCH", 409);
    assert(hash(reservationFor(attempt.attempt_id, attempt.strategy, input, originalQuote)) === hash(attempt.reservation),
      "TRADING_RESERVATION_MISMATCH", 409);
    assert(
      hash(state.reservations[attempt.attempt_id]) ===
        hash(attempt.reservation),
      "TRADING_RESERVATION_MISMATCH",
      500,
    );
    const accepted = attempt.accepted_quote;
    // The first observation after latency is the only candidate. Never hunt later for a profitable price.
    const observation = selectPaperFillObservation(input, accepted, s.simulation_latency_ms);
    status = "no_fill";
    reason = "NO_OBSERVATION_AFTER_LATENCY";
    if (observation) {
      settledAt = observation.available_at_ms;
      reason =
        settledAt > accepted.valid_until_ms
          ? "ACCEPTED_QUOTE_EXPIRED"
          : (quoteFailure(
              { ...state, strategy: attempt.strategy },
              input,
              decision,
              observation,
              settledAt,
            ) ?? "");
      if (!reason) {
        const acceptedCash = quoteCash(accepted),
          observedCash = quoteCash(observation);
        if (
          (accepted.side === "buy" &&
            (observedCash * 10000n >
              acceptedCash * BigInt(10000 + s.max_slippage_bps) ||
              observedCash > BigInt(attempt.reservation.cash_usdc_micros))) ||
          (accepted.side === "sell" &&
            observedCash * 10000n <
              acceptedCash * BigInt(10000 - s.max_slippage_bps))
        )
          reason = "SLIPPAGE_LIMIT";
      }
      if (!reason) {
        fill = copy(observation);
        const raw = BigInt(fill.stock_raw_units),
          gross = BigInt(fill.gross_usdc_micros);
        const tradingFee = BigInt(fill.trading_fee_usdc_micros),
          executionFee = BigInt(fill.execution_fee_usdc_micros);
        const risk = openRiskDay(state, settledAt);
        if (fill.side === "buy") {
          // Mirror the sell side's inventory guard: admission reserved the
          // cash, but a corrupt or foreign pairing must not settle a buy
          // into negative cash.
          assert(
            quoteCash(fill) <= BigInt(state.cash_usdc_micros),
            "INSUFFICIENT_UNRESERVED_PAPER_CASH",
            409,
          );
          // Mirror the sell side's inventory guard: admission reserved the
          // cash, but a corrupt or foreign pairing must not settle a buy
          // into negative cash.
          assert(
            quoteCash(fill) <= BigInt(state.cash_usdc_micros),
            "INSUFFICIENT_UNRESERVED_PAPER_CASH",
            409,
          );
          state.cash_usdc_micros = add(
            state.cash_usdc_micros,
            -quoteCash(fill),
          );
          state.stock_raw_units = add(state.stock_raw_units, raw);
          state.cost_basis_usdc_micros = add(
            state.cost_basis_usdc_micros,
            gross + tradingFee,
          );
        } else {
          const owned = BigInt(state.stock_raw_units);
          assert(
            raw <= owned && owned > 0n,
            "TRADING_INVENTORY_UNAVAILABLE",
            409,
          );
          // Retain division remainder in the unsold inventory; selling the final unit releases all basis.
          const basis = (BigInt(state.cost_basis_usdc_micros) * raw) / owned;
          state.cash_usdc_micros = add(state.cash_usdc_micros, quoteCash(fill));
          state.stock_raw_units = add(state.stock_raw_units, -raw);
          state.cost_basis_usdc_micros = add(
            state.cost_basis_usdc_micros,
            -basis,
          );
          state.realized_pnl_usdc_micros = add(
            state.realized_pnl_usdc_micros,
            gross - tradingFee - basis,
          );
        }
        state.trading_fees_usdc_micros = add(
          state.trading_fees_usdc_micros,
          tradingFee,
        );
        state.execution_costs_usdc_micros = add(
          state.execution_costs_usdc_micros,
          executionFee,
        );
        risk.turnover_usdc_micros = add(
          risk.turnover_usdc_micros,
          ceilRatio(markedValue(fill.stock_raw_units, input.snapshot.mark!)),
        );
        // The shipped benchmark has explicit zero costs. Do not invent another size's execution costs.
        if (tradingFee + executionFee > 0n) {
          state.benchmark.initialized_at_ms = null;
          state.benchmark.unavailable_reason =
            "SIZE_SPECIFIC_BENCHMARK_COSTS_UNAVAILABLE";
        }
        status = "filled";
        reason = "SIMULATED_QUOTE_OBSERVATION";
      }
    }
    delete state.reservations[attempt.attempt_id];
  } else {
    assert(!Object.hasOwn(state.reservations, attempt.attempt_id), "TRADING_RESERVATION_MISMATCH", 409);
  }
  // prepareDecision converts a buy/sell without an admitted quote into a
  // refuse and only attaches a quote/reservation pair to a buy/sell, so a
  // pending attempt whose action, quote and reservation disagree was never
  // prepared. Settling it would mint a contradictory receipt (refused with
  // a buy decision, or a fill under a hold/refuse). The input boundary
  // already refuses an unpaired quote/reservation; assert the full pairing
  // here too so the settle invariant does not depend on that one check.
  assert(
    (attempt.accepted_quote !== null) ===
      (attempt.reservation !== null) &&
      (attempt.accepted_quote !== null) ===
        (attempt.decision.action === "buy" ||
          attempt.decision.action === "sell"),
    "TRADING_ATTEMPT_CORRUPT",
    500,
  );
  // prepareDecision opened the decision risk day on the state it returned,
  // and a fill opens the settlement day above, so a portfolio carrying
  // neither day was never paired with this attempt. Refuse the corrupt
  // pairing before advancing the state, instead of crashing while
  // building the receipt.
  const receiptRiskDay =
    state.risk_days?.[riskDay(settledAt)] ??
    state.risk_days?.[riskDay(input.decision_at_ms)];
  assert(receiptRiskDay, "TRADING_RISK_DAY_MISSING", 500);
  // Another later replay may have rolled the day while this original attempt was pending.
  state.as_of_ms = Math.max(state.as_of_ms, settledAt);
  state.revision++;
  const event = ledgerEvent(state, "decision_settled", settledAt, {
    attempt_id: attempt.attempt_id,
    status,
    reason,
    fill_observation: fill,
    cash_usdc_micros: state.cash_usdc_micros,
    stock_raw_units: state.stock_raw_units,
    cost_basis_usdc_micros: state.cost_basis_usdc_micros,
    realized_pnl_usdc_micros: state.realized_pnl_usdc_micros,
    execution_costs_usdc_micros: state.execution_costs_usdc_micros,
  });
  const receipt: PaperReceipt = {
    receipt_id:
      "paper_receipt_" + hash({ attempt: attempt.attempt_id }).slice(7, 39),
    attempt_id: attempt.attempt_id,
    mode: "paper",
    evidence_mode: "fixture",
    accounting_version: ACCOUNTING_VERSION,
    strategy_id: attempt.strategy.strategy_id,
    strategy_version: attempt.strategy.version,
    strategy_hash: attempt.strategy.definition_hash,
    snapshot_id: input.snapshot.snapshot_id,
    snapshot_hash: hash(input.snapshot),
    decision_at_ms: input.decision_at_ms,
    settled_at_ms: settledAt,
    status,
    reason,
    decision: copy(decision),
    accepted_quote: attempt.accepted_quote,
    fill_observation: fill,
    simulation_latency_ms: s.simulation_latency_ms,
    simulated: true,
    cash_usdc_micros: state.cash_usdc_micros,
    stock_raw_units: state.stock_raw_units,
    cost_basis_usdc_micros: state.cost_basis_usdc_micros,
    realized_pnl_usdc_micros: state.realized_pnl_usdc_micros,
    execution_costs_usdc_micros: state.execution_costs_usdc_micros,
    risk_day: copy(receiptRiskDay),
    ledger_hash: state.ledger_hash,
  };
  attempt.status = status;
  attempt.receipt_id = receipt.receipt_id;
  return { state, attempt, receipt, event };
}
export function cashFlow(
  original: PaperPortfolio,
  input: PaperCashFlowCommand,
) {
  assertPaperPortfolioBoundary(original);
  assertPaperData(input);
  parsePaper(paperStrategyDefinition, original.strategy.definition);
  assertStrategyHash(original.strategy);
  parsePaper(paperCashFlowCommand, input);
  const state = copy(original),
    amount = BigInt(input.amount_usdc_micros);
  assert(input.at_ms >= state.as_of_ms, "TRADING_REPLAY_TIME_REVERSED", 409);
  const day = openRiskDay(state, input.at_ms);
  if (["withdrawal", "execution_fee", "restrict_rent"].includes(input.kind)) {
    assert(
      amount <=
        BigInt(state.cash_usdc_micros) - held(state, "cash_usdc_micros"),
      "INSUFFICIENT_UNRESERVED_PAPER_CASH",
      409,
    );
    state.cash_usdc_micros = add(state.cash_usdc_micros, -amount);
  }
  if (input.kind === "deposit") {
    state.cash_usdc_micros = add(state.cash_usdc_micros, amount);
    state.admitted_deposits_usdc_micros = add(
      state.admitted_deposits_usdc_micros,
      amount,
    );
    day.deposits_usdc_micros = add(day.deposits_usdc_micros, amount);
    // The benchmark is a 50/50 buy-and-hold with the same admitted cash
    // flows: a deposit admitted after it started invests half at the last
    // mark, exactly as a deposit admitted before it started is half
    // invested at initialization. Leaving the whole deposit in benchmark
    // cash would make the comparison depend on deposit timing alone.
    const benchmark = state.benchmark;
    if (
      benchmark.initialized_at_ms !== null &&
      benchmark.unavailable_reason === null &&
      state.last_mark
    ) {
      const allocation = amount / 2n;
      const capacity =
        MAX_STOCK_RAW_UNITS - BigInt(benchmark.stock_raw_units);
      const raw = rawForNotional(allocation, state.last_mark, capacity);
      const value = ceilRatio(markedValue(raw, state.last_mark));
      if (
        BigInt(raw) === 0n ||
        (BigInt(raw) === capacity && value < allocation)
      ) {
        benchmark.initialized_at_ms = null;
        benchmark.unavailable_reason = "BENCHMARK_RAW_CAPACITY";
        benchmark.cash_usdc_micros = add(benchmark.cash_usdc_micros, amount);
      } else {
        benchmark.stock_raw_units = add(benchmark.stock_raw_units, raw);
        benchmark.cash_usdc_micros = add(
          benchmark.cash_usdc_micros,
          amount - value,
        );
      }
    } else {
      benchmark.cash_usdc_micros = add(benchmark.cash_usdc_micros, amount);
    }
  } else if (input.kind === "withdrawal") {
    state.owner_withdrawals_usdc_micros = add(
      state.owner_withdrawals_usdc_micros,
      amount,
    );
    day.withdrawals_usdc_micros = add(day.withdrawals_usdc_micros, amount);
    if (amount <= BigInt(state.benchmark.cash_usdc_micros))
      state.benchmark.cash_usdc_micros = add(
        state.benchmark.cash_usdc_micros,
        -amount,
      );
    else {
      state.benchmark.initialized_at_ms = null;
      state.benchmark.unavailable_reason =
        "BENCHMARK_WITHDRAWAL_QUOTE_UNAVAILABLE";
    }
  } else if (input.kind === "execution_fee") {
    state.execution_costs_usdc_micros = add(
      state.execution_costs_usdc_micros,
      amount,
    );
    state.benchmark.initialized_at_ms = null;
    state.benchmark.unavailable_reason =
      "SIZE_SPECIFIC_BENCHMARK_COSTS_UNAVAILABLE";
  } else if (input.kind === "restrict_rent") {
    state.restricted_rent_usdc_micros = add(
      state.restricted_rent_usdc_micros,
      amount,
    );
  } else {
    assert(
      amount <= BigInt(state.restricted_rent_usdc_micros),
      "TRADING_RENT_UNAVAILABLE",
      409,
    );
    state.restricted_rent_usdc_micros = add(
      state.restricted_rent_usdc_micros,
      -amount,
    );
    if (input.kind === "recover_rent")
      state.cash_usdc_micros = add(state.cash_usdc_micros, amount);
    else {
      state.execution_costs_usdc_micros = add(
        state.execution_costs_usdc_micros,
        amount,
      );
      // A lost deposit is an execution cost; the zero-cost benchmark cannot carry it.
      state.benchmark.initialized_at_ms = null;
      state.benchmark.unavailable_reason =
        "SIZE_SPECIFIC_BENCHMARK_COSTS_UNAVAILABLE";
    }
  }
  state.as_of_ms = input.at_ms;
  state.revision++;
  return {
    state,
    event: ledgerEvent(state, "simulated_cash_flow", input.at_ms, input),
  };
}
