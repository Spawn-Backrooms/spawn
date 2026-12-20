import { describe, expect, it } from "vitest";
import {
  bullFundingInput,
  bullOrderQuoteInput,
} from "../src/external-work/bull-funded-order";

const HASH = `sha256:${"a".repeat(64)}`;
const WALLET = "0x" + "1".repeat(40);

function makeInput() {
  return {
    conversation_id: "conv_1",
    draft_id: "draft_1",
    transcript_hash: HASH,
    chain: "base" as const,
    payer: WALLET,
    payee: "0x" + "2".repeat(40),
    arbiter: "0x" + "3".repeat(40),
    expiry_hours: 24,
    allow_bull_quote: true as const,
    service_revision: HASH,
    expires_at_seconds: 2_100_000_000,
    max_protocol_fee_wei: "10000",
    max_gas_cost_wei: "20000",
  };
}

describe("bull funding gas bound", () => {
  it("refuses a zero gas-cost ceiling the escrow can never spend under", () => {
    expect(
      bullFundingInput.safeParse({ ...makeInput(), max_gas_cost_wei: "0" })
        .success,
    ).toBe(false);
    const { expires_at_seconds: _expires, ...quoteInput } = makeInput();
    expect(
      bullOrderQuoteInput.safeParse({
        ...quoteInput,
        max_gas_cost_wei: "0",
      }).success,
    ).toBe(false);
  });

  it("accepts a positive gas-cost ceiling and a zero protocol-fee ceiling", () => {
    expect(
      bullFundingInput.safeParse({
        ...makeInput(),
        max_gas_cost_wei: "1",
        max_protocol_fee_wei: "0",
      }).success,
    ).toBe(true);
  });
});
