import { describe, expect, it } from "vitest";
import { matchBaseBullIndirectTrace } from "../src/external-work/bull-base-indirect-trace";

const OUTER_FROM = "0x" + "11".repeat(20);
const OUTER_TO = "0x" + "22".repeat(20);
const AGREEMENT = "0x" + "33".repeat(20);
const TOKEN = "0x" + "44".repeat(20);
const HASH = "0x" + "a".repeat(64);
const TOPIC = "0x" + "b".repeat(64);

const expected = {
  transaction_hash: HASH,
  block_hash: HASH,
  outer_from: OUTER_FROM,
  outer_to: OUTER_TO,
  outer_input: "0x1234",
  agreement: AGREEMENT,
  token: TOKEN,
  expected_input: "0x5678",
  terminal_topic: TOPIC,
  credit_topic: "0x" + "c".repeat(64),
  transfer_topic: "0x" + "d".repeat(64),
  logs: [{ address: AGREEMENT, topics: [TOPIC], data: "0x" }],
};

function trace(error: string, revertReason?: string) {
  return {
    type: "CALL", from: OUTER_FROM, to: OUTER_TO, input: "0x1234", value: "0x0",
    calls: [
      { type: "CALL", from: OUTER_TO, to: AGREEMENT, input: "0x5678", value: "0x0",
        logs: [{ address: AGREEMENT, topics: [TOPIC], data: "0x", position: 0 }] },
      { type: "CALL", from: OUTER_TO, to: TOKEN, input: "0x00", value: "0x0",
        error, ...(revertReason === undefined ? {} : { revertReason }) },
    ],
  };
}

describe("bull indirect trace lone combining marks", () => {
  it("refuses an error or revertReason of only lone combining marks", () => {
    // U+0301 (Mn) and U+20D0 (Me) render as nothing without a base character,
    // so they name no failure while still marking the frame reverted.
    expect(() => matchBaseBullIndirectTrace(trace("\u0301"), expected)).toThrow();
    expect(() => matchBaseBullIndirectTrace(trace("execution reverted", "\u20d0"), expected)).toThrow();
    expect(() => matchBaseBullIndirectTrace(trace("\u0301\u20d0", "\u0301"), expected)).toThrow();
  });

  it("keeps marks attached to a base character", () => {
    expect(matchBaseBullIndirectTrace(trace("Cafe\u0301 reverted", "1\u20e3"), expected))
      .toMatchObject({ schema: "spawn.bull-base-indirect-trace.v1", call_path: [0] });
  });
});
