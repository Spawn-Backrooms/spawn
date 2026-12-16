import { describe, expect, it } from "vitest";
import { matchBaseBullIndirectTrace } from "../src/external-work/bull-base-indirect-trace";

const addr = (byte: string) => "0x" + byte.repeat(20);
const topic = (byte: string) => "0x" + byte.repeat(32);

const expected = {
  transaction_hash: topic("22"),
  block_hash: topic("33"),
  outer_from: addr("aa"),
  outer_to: addr("bb"),
  outer_input: "0x12345678",
  agreement: addr("cc"),
  token: addr("dd"),
  expected_input: "0xabcdef01",
  terminal_topic: topic("11"),
  credit_topic: topic("44"),
  transfer_topic: topic("55"),
  logs: [{ address: addr("cc"), topics: [topic("11")], data: "0x" }],
};

const agreementCall = (from: string) => ({
  type: "CALL",
  from,
  to: addr("cc"),
  input: "0xabcdef01",
  value: "0x0",
  logs: [{ address: addr("cc"), topics: [topic("11")], data: "0x", position: 0 }],
});

function traceWithDelegate(delegateValue: string | undefined) {
  return {
    type: "CALL",
    from: addr("aa"),
    to: addr("bb"),
    input: "0x12345678",
    value: "0x0",
    calls: [
      {
        type: "DELEGATECALL",
        from: addr("bb"),
        to: addr("ee"),
        input: "0x",
        ...(delegateValue === undefined ? {} : { value: delegateValue }),
        calls: [agreementCall(addr("bb"))],
      },
    ],
  };
}

describe("indirect trace delegatecall value", () => {
  it("refuses a delegatecall value that differs from the preserved caller value", () => {
    // DELEGATECALL preserves msg.value: under a zero-value outer call the
    // delegate frame cannot carry 1 wei, so this trace cannot describe the
    // execution it claims to evidence.
    expect(() => matchBaseBullIndirectTrace(traceWithDelegate("0x1"), expected)).toThrow();
  });

  it("accepts a delegatecall carrying the preserved caller value, or no value", () => {
    expect(matchBaseBullIndirectTrace(traceWithDelegate("0x0"), expected).call_path).toEqual([0, 0]);
    expect(matchBaseBullIndirectTrace(traceWithDelegate(undefined), expected).call_path).toEqual([0, 0]);
  });

  it("accepts a delegatecall preserving a nonzero parent call value", () => {
    const trace = {
      type: "CALL",
      from: addr("aa"),
      to: addr("bb"),
      input: "0x12345678",
      value: "0x0",
      calls: [
        {
          type: "CALL",
          from: addr("bb"),
          to: addr("ee"),
          input: "0x",
          value: "0x5",
          calls: [
            {
              type: "DELEGATECALL",
              from: addr("ee"),
              to: addr("ff"),
              input: "0x",
              value: "0x5",
              calls: [agreementCall(addr("ee"))],
            },
          ],
        },
      ],
    };
    expect(matchBaseBullIndirectTrace(trace, expected).call_path).toEqual([0, 0, 0]);
    const mismatched = structuredClone(trace);
    mismatched.calls[0].calls[0].value = "0x6";
    expect(() => matchBaseBullIndirectTrace(mismatched, expected)).toThrow();
  });
});
