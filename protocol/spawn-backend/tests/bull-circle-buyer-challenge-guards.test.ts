import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DomainError, type SqlLike } from "../src/common";
import { BullFundedOrderStore } from "../src/external-work/bull-funded-order";
import { BullBaseBuyerWalletJournal } from "../src/external-work/bull-base-buyer-wallet";
import { CircleBuyerChallengeJournal } from "../src/external-work/bull-circle-buyer-challenge";

function makeJournal() {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec: <T = Record<string, unknown>>(q: string, ...params: unknown[]) =>
      db.prepare(q).all(...(params as any[])) as unknown as Iterable<T>,
  };
  const atomic = <T>(fn: () => T) => fn();
  const orders = new BullFundedOrderStore(sql, atomic);
  const buyer = new BullBaseBuyerWalletJournal(sql, atomic, orders);
  return new CircleBuyerChallengeJournal(sql, atomic, buyer, { resolve: () => null });
}

describe("CircleBuyerChallengeJournal boundary guards", () => {
  it("rejects invalid/non-bindable orderId and step across reserve, status, claimCreate, and recordProviderChallenge with DomainError instead of raw SQLite TypeError", () => {
    const journal = makeJournal();
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();

    for (const badOrder of [null, undefined, {}, [], revoked, "bad/id"]) {
      expect(() => journal.reserve("s", badOrder as any, "approve")).toThrow(DomainError);
      expect(() => journal.reserve("s", badOrder as any, "approve")).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
      expect(() => journal.status("s", badOrder as any, "approve")).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
      expect(() => journal.claimCreate("s", badOrder as any, "approve")).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
      expect(() =>
        journal.recordProviderChallenge(
          badOrder as any,
          "approve",
          "sha256:" + "0".repeat(64),
          "11111111-1111-1111-1111-111111111111",
          "22222222-2222-2222-2222-222222222222",
        ),
      ).toThrow("BULL_CIRCLE_ORIGINAL_CHALLENGE_REQUIRED");
    }

    for (const badStep of [null, undefined, {}, [], revoked, "other"]) {
      expect(() => journal.reserve("s", "order-1", badStep as any)).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
      expect(() => journal.status("s", "order-1", badStep as any)).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
      expect(() => journal.claimCreate("s", "order-1", badStep as any)).toThrow("BULL_ORIGINAL_WALLET_REQUEST_REQUIRED");
    }
  });

  it("accept rejects non-callable rpc upfront with BULL_CIRCLE_CHALLENGE_AUTHORITY_REQUIRED", async () => {
    const journal = makeJournal();
    for (const badRpc of [null, undefined, {}, "rpc"]) {
      await expect(journal.accept("s", "order-1", "approve", badRpc as any)).rejects.toThrow(
        "BULL_CIRCLE_CHALLENGE_AUTHORITY_REQUIRED",
      );
    }
  });
});
