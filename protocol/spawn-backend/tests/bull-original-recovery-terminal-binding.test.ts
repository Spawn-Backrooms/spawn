import { describe, expect, it } from "vitest";
import { BullOriginalRecoverySource } from "../src/external-work/bull-original-recovery";

const funding = "0x" + "a".repeat(64);
function order(terminal: Record<string, unknown>) {
  return {
    terms: {
      order_id: "order-1", chain: "base", amount_micro: "25000000",
      token: "0x" + "1".repeat(40), contract: "0x" + "2".repeat(40),
      payer: "0x" + "3".repeat(40), payee: "0x" + "4".repeat(40),
    },
    status: "released", settlement_check: "confirmed", funding_tx: funding,
    lock: { transaction_hash: funding, agreement_id: "21", block_hash: "0x" + "b".repeat(64), block_number: 20 },
    terminal: {
      kind: "release", transaction_hash: "0x" + "c".repeat(64),
      block_hash: "0x" + "d".repeat(64), block_number: 30, agreement_id: "21",
      recipient: "0x" + "4".repeat(40), amount_micro: "25000000",
      token: "0x" + "1".repeat(40), contract: "0x" + "2".repeat(40),
      ...terminal,
    },
    observed_settlement: null, deferred_credit: null,
  } as any;
}
function lookup(terminal: Record<string, unknown>) {
  const source = new BullOriginalRecoverySource(
    { exec: () => [] } as any,
    { read: () => order(terminal) } as any,
    () => "room-1",
  );
  return source.lookup("order-1");
}

describe("BullOriginalRecoverySource terminal binding", () => {
  it("stops polling only for a terminal receipt bound to the order terms", () => {
    expect(lookup({})).toEqual({ orderId: "order-1", disposition: "terminal" });
  });
  it.each([
    ["amount", { amount_micro: "1" }],
    ["token", { token: "0x" + "9".repeat(40) }],
    ["contract", { contract: "0x" + "9".repeat(40) }],
  ])("keeps a terminal marker with a foreign %s eligible for reconciliation", (_name, terminal) => {
    expect(lookup(terminal)).toEqual({ orderId: "order-1", roomId: "room-1", disposition: "eligible" });
  });
});
