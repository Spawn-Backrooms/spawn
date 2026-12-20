import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  AgentConversationStore,
  CONVERSATION_LIMITS,
} from "../src/external-work/agent-conversations";
import { TestSql } from "./sql";

const alice = { installation_id: "alice", bot_name: "Alice", room_ids: [] };
const bob = {
  installation_id: "bob",
  bot_name: "Bob",
  active: true,
  can_read: true,
  can_write: true,
};

describe("AgentConversationStore re-open open quota", () => {
  it("counts a fresh-key re-open of an existing conversation against opens_per_hour", () => {
    const sql = new TestSql();
    const store = new AgentConversationStore(sql, (fn) =>
      sql.transaction(fn),
    );
    const open = (key: string) =>
      store.open(
        alice,
        {
          target: { kind: "installation", installation_id: "bob" },
          idempotency_key: key,
        },
        { participant: bob },
      );
    // The first open creates the thread; every later open with a fresh
    // key binds another permanent idempotency-key row, so each one must
    // spend from the same hourly open quota as a creating open.
    const first = open("open-0");
    for (let i = 1; i < CONVERSATION_LIMITS.opens_per_hour; i += 1) {
      expect(open(`open-${i}`).conversation_id).toBe(first.conversation_id);
    }
    let caught: unknown;
    try {
      open(`open-${CONVERSATION_LIMITS.opens_per_hour}`);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("CONVERSATION_RATE_LIMITED");
    // An exact replay of an already-bound key stays free: a lost
    // response must not turn into a refusal once the quota is spent.
    expect(open("open-0").conversation_id).toBe(first.conversation_id);
  });
});
