import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import {
  readBullSolanaHistoricalPair,
  type BullSolanaArchiveRpc,
} from "../src/external-work/bull-solana-archive";
import { bullHireChains } from "../src/external-work/bull-hire";

const key = (n: number) => bs58.encode(new Uint8Array(32).fill(n));
const sig = (n: number) => bs58.encode(new Uint8Array(64).fill(n));
const program = bullHireChains.solana.agreement;
const account = key(3);
const table = key(7);
const original = sig(1), candidate = sig(2);
const pins = { agreement_account: account, original_signature: original, candidate_signature: candidate };

type Lookup = { accountKey: string; writableIndexes: number[]; readonlyIndexes: number[] };

function rpcFor(lookups: Lookup[], loaded: { writable: string[]; readonly: string[] }): BullSolanaArchiveRpc {
  const originalTx = {
    slot: 100, version: "legacy",
    transaction: {
      signatures: [original],
      message: {
        accountKeys: [key(1), account, program],
        recentBlockhash: key(10),
        header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 1 },
        instructions: [{ programIdIndex: 2, accounts: [0, 1], data: "3" }],
      },
    },
    meta: { err: null, loadedAddresses: { writable: [], readonly: [] } },
  };
  const candidateTx = {
    slot: 110, version: 0,
    transaction: {
      signatures: [candidate],
      message: {
        accountKeys: [key(1), program],
        recentBlockhash: key(10),
        header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 1 },
        instructions: [{ programIdIndex: 1, accounts: [0, 2], data: "3" }],
        addressTableLookups: lookups,
      },
    },
    meta: { err: null, loadedAddresses: loaded },
  };
  const blocks: Record<number, { blockhash: string; signatures: string[] }> = {
    100: { blockhash: key(11), signatures: [original] },
    110: { blockhash: key(12), signatures: [candidate] },
  };
  return async (method, params) => {
    if (method === "getGenesisHash") return "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
    if (method === "getSlot") return 120;
    if (method === "getTransaction")
      return structuredClone(params[0] === original ? originalTx : candidateTx);
    if (method === "getBlock") return structuredClone(blocks[Number(params[0])] ?? null);
    throw Error("Unexpected method " + method);
  };
}

describe("Bull Solana archive lookup-index coherence (synthetic RPC)", () => {
  it("admits distinct writable and readonly indexes of one table", async () => {
    const seen = await readBullSolanaHistoricalPair(pins, rpcFor(
      [{ accountKey: table, writableIndexes: [1], readonlyIndexes: [2] }],
      { writable: [account], readonly: [key(8)] },
    ));
    expect(seen).toMatchObject({
      kind: "historical_program_invocation_candidate",
      candidate: { accounts: [key(1), account] },
      funding_verified: false, settlement_verified: false, authorized_to_spend: false,
    });
  });

  it.each([
    ["a repeated writable index resolving to two addresses",
      [{ accountKey: table, writableIndexes: [1, 1], readonlyIndexes: [] }],
      { writable: [account, key(8)], readonly: [] }],
    ["one index loaded both writable and readonly as different addresses",
      [{ accountKey: table, writableIndexes: [1], readonlyIndexes: [1] }],
      { writable: [account], readonly: [key(8)] }],
    ["the same table split across entries reusing one index",
      [
        { accountKey: table, writableIndexes: [1], readonlyIndexes: [] },
        { accountKey: table, writableIndexes: [1], readonlyIndexes: [] },
      ],
      { writable: [account, key(8)], readonly: [] }],
  ] as const)("refuses %s", async (_name, lookups, loaded) => {
    await expect(readBullSolanaHistoricalPair(pins, rpcFor(
      lookups.map((entry) => ({ ...entry, writableIndexes: [...entry.writableIndexes], readonlyIndexes: [...entry.readonlyIndexes] })),
      { writable: [...loaded.writable], readonly: [...loaded.readonly] },
    ))).rejects.toMatchObject({ code: "BULL_SOLANA_ARCHIVE_EVIDENCE_MISMATCH" });
  });
});
