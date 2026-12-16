import { describe, expect, it, vi } from "vitest";
import {
  verifyBaseBullFunding,
  type BullBaseRpc,
} from "../src/external-work/bull-base-funding";

const address = (byte: string) => "0x" + byte.repeat(20);
const digest = (byte: string) => "0x" + byte.repeat(32);
const word = (value: string | number) =>
  BigInt(value).toString(16).padStart(64, "0");
const encode = (...words: (string | number)[]) =>
  "0x" + words.map(word).join("");
const eventTopic =
  "0x2fb6abb752f03c515bec9dcf9ac7f931bb63cdf1d23d2b1db65811034e38c7d0";
const transferTopic =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const tx = digest("aa"),
  blockHash = digest("bb"),
  finalizedHash = digest("dd"),
  headHash = digest("cc");
const terms = {
  chain: "base",
  contract: "0x6d2497add067d06490b6d9ed2a1f80710b4ec404",
  token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  payer: address("11"),
  payee: address("22"),
  arbiter: address("33"),
  amount_micro: "4000001",
  terms_hash: digest("44"),
  expires_at_seconds: 4102444800,
} as const;

function fixture(head: { number: string; hash: string; timestamp: string }) {
  const log = { transactionHash: tx, blockHash, removed: false };
  const id = 6;
  const receipt = {
    transactionHash: tx,
    status: "0x1",
    blockHash,
    blockNumber: "0x10",
    transactionIndex: "0x0",
    from: terms.payer,
    to: terms.contract,
    logs: [
      {
        ...log,
        address: terms.token,
        topics: [transferTopic, encode(terms.payer), encode(terms.contract)],
        data: encode(terms.amount_micro),
      },
      {
        ...log,
        address: terms.contract,
        topics: [eventTopic, encode(id), encode(terms.payer), encode(terms.payee)],
        data: encode(
          terms.token,
          terms.amount_micro,
          terms.expires_at_seconds,
          terms.terms_hash,
        ),
      },
    ],
  };
  const canonical = {
    number: "0x10",
    hash: blockHash,
    timestamp: "0x1000",
    transactions: [tx],
  };
  const finalized = { number: "0x12", hash: finalizedHash, timestamp: "0x1002" };
  const agreement = encode(
    terms.payer,
    terms.payee,
    terms.token,
    terms.amount_micro,
    terms.expires_at_seconds,
    1,
    terms.terms_hash,
  );
  const conditions = encode(32, 1, 32, 1, terms.arbiter, 128, 0, 0);
  const attestation = encode(0);
  const rpc: BullBaseRpc = vi.fn(async (method, params) => {
    if (method === "eth_chainId") return "0x2105";
    if (method === "eth_getTransactionReceipt" && params[0] === tx)
      return receipt;
    if (method === "eth_getBlockByNumber" && params[1] === false) {
      if (params[0] === "latest") return head;
      if (params[0] === "finalized") return finalized;
      if (params[0] === "0x10") return canonical;
    }
    if (method === "eth_call") {
      const call = params[0] as { to: string; data: string };
      if (call.data === "0xd5a7420d" + word(id)) return agreement;
      if (call.data === "0x3c5da3e1" + word(id)) return conditions;
      if (call.data === "0x1845a4af" + word(id) + word(0)) return attestation;
    }
    throw new Error("unexpected RPC query");
  });
  return rpc;
}

describe("latest head / finalized height coherence", () => {
  it("refuses admission when the latest head at the finalized height names a different block", async () => {
    // Finalized is 0x12/dd, but "latest" at the same height is 0x12/cc: the
    // open-state read would be pinned to a block the node's own finalized
    // header proves is not canonical at that height.
    const rpc = fixture({ number: "0x12", hash: headHash, timestamp: "0x1002" });
    await expect(verifyBaseBullFunding(terms, tx, rpc)).rejects.toThrow(
      "BULL_BASE_FUNDING_EVIDENCE_MISMATCH",
    );
  });

  it("refuses admission when the latest head reuses the finalized hash with a different timestamp", async () => {
    const rpc = fixture({ number: "0x12", hash: finalizedHash, timestamp: "0x1003" });
    await expect(verifyBaseBullFunding(terms, tx, rpc)).rejects.toThrow(
      "BULL_BASE_FUNDING_EVIDENCE_MISMATCH",
    );
  });

  it("admits when the latest head is exactly the finalized block", async () => {
    const rpc = fixture({ number: "0x12", hash: finalizedHash, timestamp: "0x1002" });
    await expect(verifyBaseBullFunding(terms, tx, rpc)).resolves.toEqual({
      agreement_id: "6",
      transaction_hash: tx,
      block_hash: blockHash,
      block_number: 16,
    });
  });

  it("admits when the latest head is past the finalized height", async () => {
    const rpc = fixture({ number: "0x14", hash: headHash, timestamp: "0x1004" });
    await expect(verifyBaseBullFunding(terms, tx, rpc)).resolves.toEqual({
      agreement_id: "6",
      transaction_hash: tx,
      block_hash: blockHash,
      block_number: 16,
    });
  });
});
