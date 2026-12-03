import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  discoverBaseBullSettlement,
  type BullBaseRpc,
} from "../src/external-work/bull-base-funding";
import {
  BullFundedOrderStore,
  type BullFundedTerms,
} from "../src/external-work/bull-funded-order";
import { TestSql } from "./sql";

interface Sample {
  terms: BullFundedTerms;
  kind: "release" | "refund";
  deferred: boolean;
  checkpoint: { block_number: number; block_hash: string };
  funding_tx: string;
  terminal_tx: string;
  claim_tx?: string;
  destination: string;
  calls: [string, unknown[], unknown][];
}

const samples: Sample[] = JSON.parse(
  readFileSync(
    new URL("./fixtures/bull-permissionless-anvil.json", import.meta.url),
    "utf8",
  ),
);

const staleTx = "0x" + "f".repeat(64);

function replay(s: Sample): BullBaseRpc {
  return async (m, p) => {
    const params =
      m === "eth_getBlockByNumber" && p[0] === "latest"
        ? ["0x" + s.checkpoint.block_number.toString(16), false]
        : p;
    const found = s.calls.find(
      ([method, args]) =>
        method === m && JSON.stringify(args) === JSON.stringify(params),
    );
    if (!found)
      throw Error("Unrecorded RPC " + m + " " + JSON.stringify(params));
    return structuredClone(found[2]);
  };
}

function role(
  terms: BullFundedTerms,
  r: "buyer" | "seller",
  suffix = "",
) {
  return {
    role: r,
    owner_id: r + "-owner" + suffix,
    installation_id: r + suffix,
    wallet: r === "buyer" ? terms.payer : terms.payee,
    order_digest: hash(terms),
    receipt_id: r + "-approval" + suffix,
  };
}

describe("BullFundedOrderStore terminal_tx persistence and uniqueness", () => {
  it.each(samples)(
    "persists reconciled terminal_tx for $kind (deferred=$deferred) and enforces UNIQUE(chain, terminal_tx)",
    async (s) => {
      const other = samples.find((x) => x.terms.order_id !== s.terms.order_id)!;
      const sql = new TestSql();
      const store = new BullFundedOrderStore(
        sql,
        (fn) => sql.transaction(fn),
        () =>
          (Math.min(
            s.terms.expires_at_seconds,
            other.terms.expires_at_seconds,
          ) -
            201) *
          1000,
      );
      const { terms, funding_tx, terminal_tx } = s;
      const id = terms.order_id;
      const rpc = replay(s);

      store.reserve(terms, {
        buyer: role(terms, "buyer"),
        seller: role(terms, "seller"),
      });
      store.bindFundingTransaction(id, funding_tx);

      const found = await discoverBaseBullSettlement(
        terms,
        funding_tx,
        rpc,
        s.checkpoint,
      );

      if (s.kind === "release" && !s.deferred) {
        await store.confirmFunding(id, async () => found!.lock);
        await store.admitWork(
          id,
          async () => found!.lock,
          () => id,
        );
        const delivery = {
          revision: 1,
          artifact_hash: hash("exact delivered bytes"),
          receipt_id: "delivery-1",
        };
        store.recordDelivery(id, delivery);
        store.recordReview(id, {
          delivery,
          order_digest: hash(terms),
          arbiter: terms.arbiter,
          owner_id: "independent",
          decision: "accept",
          receipt_id: "review-1",
        });
        await store.checkpointBaseReview(id, "review-1", rpc);
        store.planSettlement(id, "release", staleTx);
      }

      await store.reconcileBaseSettlement(id, rpc);

      const row = Array.from(
        sql.exec("SELECT terminal_tx FROM bull_funded_orders WHERE order_id=?", id),
      )[0] as { terminal_tx: string | null };
      expect(row.terminal_tx).toBe(terminal_tx);

      const otherTerms = other.terms;
      store.reserve(otherTerms, {
        buyer: role(otherTerms, "buyer"),
        seller: role(otherTerms, "seller"),
      });
      const secondFundingTx = "0x" + "a".repeat(64);
      store.bindFundingTransaction(otherTerms.order_id, secondFundingTx);
      const otherFound = await discoverBaseBullSettlement(
        otherTerms,
        other.funding_tx,
        replay(other),
        other.checkpoint,
      );
      await store.confirmFunding(otherTerms.order_id, async () => ({
        ...otherFound!.lock,
        agreement_id: "999999",
        transaction_hash: secondFundingTx,
      }));

      expect(() =>
        store.planSettlement(otherTerms.order_id, "refund", terminal_tx),
      ).toThrow();
    },
  );
});
