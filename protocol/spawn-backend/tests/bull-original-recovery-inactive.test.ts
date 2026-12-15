import { describe, expect, it } from "vitest";
import { BullOriginalRecoverySource } from "../src/external-work/bull-original-recovery";
import type { BullOrder } from "../src/external-work/bull-funded-order";

function source(order: Partial<BullOrder> & { terms: BullOrder["terms"] }) {
  return new BullOriginalRecoverySource(
    { exec: () => [] },
    { read: () => order as BullOrder },
    () => "room-1",
  );
}

const terms = { order_id: "a", chain: "base" } as BullOrder["terms"];

describe("original recovery inactive disposition", () => {
  it("keeps a genuinely unsubmitted funding intent inactive", () => {
    const entry = source({
      terms,
      status: "funding_intent",
      funding_tx: null,
      lock: null,
      terminal: null,
      deferred_credit: null,
      settlement_intent: null,
      settlement_check: null,
    }).lookup("a");
    expect(entry.disposition).toBe("inactive");
  });

  it("does not call a funded order without its funding tx inactive", () => {
    // A writer never clears funding_tx after funding_intent, so a funded
    // order (or one carrying a lock/terminal marker) without it is an
    // inconsistent row. Calling it inactive would report it as merely
    // unsubmitted and keep it out of reconciliation forever, while its
    // capacity slot stays held.
    for (const order of [
      {
        terms,
        status: "funded",
        funding_tx: null,
        lock: { transaction_hash: "tx-a", agreement_id: "9" },
        terminal: null,
        deferred_credit: null,
        settlement_intent: null,
        settlement_check: null,
      },
      {
        terms,
        status: "released",
        funding_tx: null,
        lock: { transaction_hash: "tx-a", agreement_id: "9" },
        terminal: { kind: "release", agreement_id: "9", transaction_hash: "settled-a" },
        deferred_credit: null,
        settlement_intent: null,
        settlement_check: "confirmed",
      },
      {
        terms,
        status: "funding_intent",
        funding_tx: null,
        lock: { transaction_hash: "tx-a", agreement_id: "9" },
        terminal: null,
        deferred_credit: null,
        settlement_intent: null,
        settlement_check: null,
      },
    ] as Partial<BullOrder>[]) {
      const entry = source({ terms, ...order }).lookup("a");
      expect(entry.disposition).toBe("corrupt");
    }
  });
});
