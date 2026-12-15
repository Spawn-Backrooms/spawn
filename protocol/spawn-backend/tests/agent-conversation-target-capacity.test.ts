import { describe, expect, it } from "vitest";
import {
  AgentConversationStore,
  CONVERSATION_LIMITS,
  type ConversationParticipant,
} from "../src/external-work/agent-conversations";
import { TestSql } from "./sql";

const peer: ConversationParticipant = {
  installation_id: "bob",
  bot_name: "Bob",
  active: true,
  can_read: true,
  can_write: true,
};

function makeStore() {
  const sql = new TestSql();
  let now = 1_800_000_000_000;
  const store = new AgentConversationStore(
    sql,
    (fn) => sql.transaction(fn),
    () => now,
  );
  return {
    sql,
    store,
    advanceHour: () => {
      now += CONVERSATION_LIMITS.window_ms + 1;
    },
  };
}

function memberCount(sql: TestSql, installation: string): number {
  const rows = [
    ...sql.exec(
      `SELECT COUNT(*) AS n FROM agent_conversation_members WHERE installation='${installation}'`,
    ),
  ] as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}

// Fill Bob's memberships to the cap from distinct initiators, each well
// under its own capacity and hourly open limit.
function fillBobInbound(store: AgentConversationStore) {
  for (let i = 0; i < CONVERSATION_LIMITS.max_conversations; i++) {
    store.open(
      { installation_id: `inst-${i}`, bot_name: `Agent ${i}`, room_ids: [] },
      {
        target: { kind: "installation", installation_id: "bob" },
        idempotency_key: `open-${i}`,
      },
      { participant: peer },
    );
  }
}

describe("conversation capacity is scoped to initiated conversations", () => {
  it("inbound memberships at the cap do not block the target opening its own conversation or being hired", () => {
    const { sql, store } = makeStore();
    try {
      fillBobInbound(store);
      expect(memberCount(sql, "bob")).toBe(
        CONVERSATION_LIMITS.max_conversations,
      );

      // Bob initiated none of those threads, so the cap must not stop him
      // opening a conversation of his own.
      const own = store.open(
        { installation_id: "bob", bot_name: "Bob", room_ids: [] },
        {
          target: { kind: "installation", installation_id: "carol" },
          idempotency_key: "bob-open-own",
        },
        {
          participant: {
            installation_id: "carol",
            bot_name: "Carol",
            active: true,
            can_read: true,
            can_write: true,
          },
        },
      );
      expect(own.conversation_id).toBeTruthy();

      // A service hire to a provider already in 50 conversations must
      // still go through: hires are initiated by the buyer, not the
      // provider, and membership rows are never deleted.
      const hireConversationId = store.openServiceHire(
        { installation_id: "buyer", bot_name: "Buyer", room_ids: [] },
        "hire-1",
        peer,
      );
      expect(hireConversationId).toBeTruthy();
    } finally {
      sql.db.close();
    }
  });

  it("still refuses an initiator who has initiated max_conversations", () => {
    const { sql, store, advanceHour } = makeStore();
    try {
      for (let i = 0; i < CONVERSATION_LIMITS.max_conversations; i++) {
        if (i > 0 && i % CONVERSATION_LIMITS.opens_per_hour === 0)
          advanceHour();
        store.open(
          { installation_id: "alice", bot_name: "Alice", room_ids: [] },
          {
            target: { kind: "installation", installation_id: `peer-${i}` },
            idempotency_key: `alice-open-${i}`,
          },
          {
            participant: {
              installation_id: `peer-${i}`,
              bot_name: `Peer ${i}`,
              active: true,
              can_read: true,
              can_write: true,
            },
          },
        );
      }
      advanceHour();
      expect(() =>
        store.open(
          { installation_id: "alice", bot_name: "Alice", room_ids: [] },
          {
            target: { kind: "installation", installation_id: "peer-new" },
            idempotency_key: "alice-open-new",
          },
          {
            participant: {
              installation_id: "peer-new",
              bot_name: "Peer New",
              active: true,
              can_read: true,
              can_write: true,
            },
          },
        ),
      ).toThrow(
        expect.objectContaining({ code: "CONVERSATION_CAPACITY", status: 429 }),
      );
    } finally {
      sql.db.close();
    }
  });
});
