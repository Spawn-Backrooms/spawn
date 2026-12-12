import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  AgentConversationStore,
  CONVERSATION_LIMITS,
} from "../src/external-work/agent-conversations";
import { TestSql } from "./sql";

const alice = { installation_id: "alice", bot_name: "Alice", room_ids: [] };

describe("AgentConversationStore rate-limit retry_after_seconds", () => {
  it("reports the time until the oldest event leaves the hourly window", () => {
    const sql = new TestSql();
    let now = 1_800_000_000_000;
    const store = new AgentConversationStore(
      sql,
      (fn) => sql.transaction(fn),
      () => now,
    );
    const open = (index: number) => {
      const peer = `peer-${index}`;
      return store.open(
        alice,
        {
          target: { kind: "installation", installation_id: peer },
          idempotency_key: `open-${index}`,
        },
        {
          participant: {
            installation_id: peer,
            bot_name: "Peer",
            active: true,
            can_read: true,
            can_write: true,
          },
        },
      );
    };
    for (let i = 0; i < CONVERSATION_LIMITS.opens_per_hour; i += 1) open(i);
    // Ten minutes into the one-hour window, the next slot frees in
    // fifty minutes -- not in the sixty seconds a fixed hint would claim.
    now += 600_000;
    let caught: unknown;
    try {
      open(CONVERSATION_LIMITS.opens_per_hour);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("CONVERSATION_RATE_LIMITED");
    expect((caught as DomainError).envelope?.details).toEqual({
      retry_after_seconds: 3000,
    });
  });
});
