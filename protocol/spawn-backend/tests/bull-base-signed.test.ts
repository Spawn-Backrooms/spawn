import { Interface, Wallet } from "ethers";
import { describe, expect, it } from "vitest";
import {
  prepareBaseBullBuyerTransaction,
  verifyBaseBullBuyerSignature,
  verifyBaseBullFundingEnvelope,
  verifyBaseBullQuoteSteps,
  type BullSigningTerms,
} from "../src/external-work/bull-base-signed";
import { prepareBaseBullOrderQuote } from "../src/external-work/bull-base-order-quote";

const addr = (hex: string) => "0x" + hex.repeat(40);
const erc20 = new Interface(["function approve(address,uint256)"]);

const terms: BullSigningTerms = {
  chain: "base",
  contract: addr("1"),
  token: addr("2"),
  payer: "0x0000000000000000000000000000000000000003",
  payee: addr("4"),
  arbiter: addr("5"),
  amount_micro: "1000000",
  max_protocol_fee_wei: "1000000000000000",
  max_gas_cost_wei: "1000000000000000",
  expires_at_seconds: 1900000000,
  terms_hash: "0x" + "ab".repeat(32),
};

describe("bull-base-signed decode and quote guards", () => {
  it("maps malformed RLP envelopes to BULL_BASE_SIGNING_MISMATCH", () => {
    expect(() =>
      verifyBaseBullBuyerSignature(terms, "0x0200", "0x0200"),
    ).toThrow(
      expect.objectContaining({
        code: "BULL_BASE_SIGNING_MISMATCH",
        status: 409,
      }),
    );
    expect(() =>
      verifyBaseBullFundingEnvelope(terms, "0x02ff", addr("6"), 1800000000),
    ).toThrow(
      expect.objectContaining({
        code: "BULL_BASE_SIGNING_MISMATCH",
        status: 409,
      }),
    );
  });

  it("maps malformed ABI calldata in signed envelopes and quote steps to BULL_BASE_SIGNING_MISMATCH", async () => {
    const payer = new Wallet("0x" + "11".repeat(32));
    const payerTerms: BullSigningTerms = {
      ...terms,
      payer: payer.address.toLowerCase(),
    };
    const signedBadData = await payer.signTransaction({
      type: 2,
      chainId: 8453,
      nonce: 0,
      to: payerTerms.contract,
      value: 0n,
      data: "0xdeadbeef",
      gasLimit: 25000n,
      maxFeePerGas: 1000n,
      maxPriorityFeePerGas: 100n,
      accessList: [],
    });
    expect(() =>
      verifyBaseBullFundingEnvelope(
        payerTerms,
        signedBadData,
        addr("6"),
        1800000000,
      ),
    ).toThrow(
      expect.objectContaining({
        code: "BULL_BASE_SIGNING_MISMATCH",
        status: 409,
      }),
    );

    const approveData = erc20.encodeFunctionData("approve", [
      payerTerms.contract,
      payerTerms.amount_micro,
    ]);
    expect(() =>
      verifyBaseBullQuoteSteps(
        payerTerms,
        [
          {
            name: "approve",
            transaction: {
              chainId: 8453,
              from: payerTerms.payer,
              to: payerTerms.token,
              value: "0",
              data: approveData,
            },
          },
          {
            name: "createAgreement",
            transaction: {
              chainId: 8453,
              from: payerTerms.payer,
              to: payerTerms.contract,
              value: "0",
              data: "0xdeadbeef",
            },
          },
        ],
        addr("6"),
        1800000000,
      ),
    ).toThrow(
      expect.objectContaining({
        code: "BULL_BASE_SIGNING_MISMATCH",
        status: 409,
      }),
    );
  });

  it("maps invalid ECDSA fee-quote signatures to BULL_BASE_SIGNING_MISMATCH", () => {
    expect(() =>
      prepareBaseBullBuyerTransaction(
        terms,
        "fund",
        {
          nonce: 0,
          gas_limit: "50000",
          max_fee_per_gas_wei: "1000",
          max_priority_fee_per_gas_wei: "100",
        },
        {
          fee_wei: "100",
          expires_at_seconds: 1800000600,
          signature: "0x" + "00".repeat(65),
        },
        addr("6"),
        1800000000,
      ),
    ).toThrow(
      expect.objectContaining({
        code: "BULL_BASE_SIGNING_MISMATCH",
        status: 409,
      }),
    );
  });

  it("maps invalid bullOrderQuoteInput to 422 INVALID_EXTERNAL_REQUEST", () => {
    expect(() =>
      prepareBaseBullOrderQuote({} as never, {} as never),
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_EXTERNAL_REQUEST",
        status: 422,
      }),
    );
  });
});
