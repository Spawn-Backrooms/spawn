import { describe, expect, it } from "vitest";
import { matchBaseBullIndirectTrace } from "../src/external-work/bull-base-indirect-trace";

const sender = "0x" + "11".repeat(20);
const router = "0x" + "22".repeat(20);
const agreement = "0x" + "33".repeat(20);
const token = "0x" + "44".repeat(20);
const failedTarget = "0x" + "55".repeat(20);
const terminalTopic = "0x" + "aa".repeat(32);
const creditTopic = "0x" + "bb".repeat(32);
const transferTopic = "0x" + "cc".repeat(32);

function traceWithRevertReason(revertReason: string) {
  return {
    type: "CALL",
    from: sender,
    to: router,
    input: "0x12345678",
    value: "0x0",
    calls: [
      {
        type: "CALL",
        from: router,
        to: agreement,
        input: "0xabcdef01",
        value: "0x0",
        calls: [
          {
            type: "CALL",
            from: agreement,
            to: token,
            input: "0xa9059cbb",
            value: "0x0",
            logs: [{ address: token, topics: [transferTopic], data: "0x", position: 0 }],
          },
        ],
        logs: [{ address: agreement, topics: [terminalTopic], data: "0x", position: 0 }],
      },
      {
        type: "CALL",
        from: router,
        to: failedTarget,
        input: "0xdeadbeef",
        value: "0x0",
        error: "execution reverted",
        revertReason,
      },
    ],
  };
}

const expected = {
  transaction_hash: "0x" + "dd".repeat(32),
  block_hash: "0x" + "ee".repeat(32),
  outer_from: sender,
  outer_to: router,
  outer_input: "0x12345678",
  agreement,
  token,
  expected_input: "0xabcdef01",
  terminal_topic: terminalTopic,
  credit_topic: creditTopic,
  transfer_topic: transferTopic,
  logs: [
    { address: agreement, topics: [terminalTopic], data: "0x" },
    { address: token, topics: [transferTopic], data: "0x" },
  ],
};

describe("indirect trace provenance digest", () => {
  it("distinguishes traces that differ only in a frame revert reason", () => {
    const first = matchBaseBullIndirectTrace(traceWithRevertReason("first reason"), expected);
    const second = matchBaseBullIndirectTrace(traceWithRevertReason("second reason"), expected);
    const repeated = matchBaseBullIndirectTrace(traceWithRevertReason("first reason"), expected);

    expect(first.trace_digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(second.trace_digest).not.toBe(first.trace_digest);
    expect(repeated.trace_digest).toBe(first.trace_digest);
  });
});
