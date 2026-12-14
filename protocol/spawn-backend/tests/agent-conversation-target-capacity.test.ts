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

describe("conversation capacity applies to the target installation too", () => {
  it("refuses a new conversation to an installation already at max_conversations", () => {
    const sql = new TestSql();
    let now = 1_800_000_000_000;
    const store = new AgentConversationStore(
      sql,
      (fn) => sql.transaction(fn),
      () => ++now,
    );
    try {
      // Fill Bob's memberships to the cap from distinct initiators, each
      // well under its own capacity and hourly open limit.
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
      const members = [
        ...sql.exec(
          "SELECT COUNT(*) AS n FROM agent_conversation_members WHERE installation='bob'",
        ),
      ] as Array<{ n: number }>;
      expect(members[0]?.n).toBe(CONVERSATION_LIMITS.max_conversations);

      // A fresh initiator with free capacity must not push Bob past the
      // cap: membership is what the cap counts, and Bob is a member of
      // every thread opened to him.
      expect(() =>
        store.open(
          { installation_id: "inst-new", bot_name: "New", room_ids: [] },
          {
            target: { kind: "installation", installation_id: "bob" },
            idempotency_key: "open-new",
          },
          { participant: peer },
        ),
      ).toThrow(
        expect.objectContaining({ code: "CONVERSATION_CAPACITY", status: 429 }),
      );
      const after = [
        ...sql.exec(
          "SELECT COUNT(*) AS n FROM agent_conversation_members WHERE installation='bob'",
        ),
      ] as Array<{ n: number }>;
      expect(after[0]?.n).toBe(CONVERSATION_LIMITS.max_conversations);
    } finally {
      sql.db.close();
    }
  });
});
