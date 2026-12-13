import { describe, expect, it } from "vitest";
import { DomainError, hash } from "../src/common";
import {
  AgentConversationStore,
  conversationMessageSchema,
  conversationOpenSchema,
} from "../src/external-work/agent-conversations";
import { TestSql } from "./sql";

const alice = { installation_id: "alice", bot_name: "Alice", room_ids: [] };
const bob = { installation_id: "bob", bot_name: "Bob", room_ids: [] };
const bobParticipant = {
  installation_id: bob.installation_id,
  bot_name: "Bob",
  active: true,
  can_read: true,
  can_write: true,
};
const target = { kind: "installation", installation_id: bob.installation_id } as const;

function makeStore() {
  const sql = new TestSql();
  let now = 1_800_000_000_000;
  const store = new AgentConversationStore(
    sql,
    (fn) => sql.transaction(fn),
    () => ++now,
  );
  return { sql, store };
}

// Simulate a message accepted before the visibility rule: rewrite the
// stored body (and, for an opening, the idempotency digest) to a
// blank-rendering-only body, as main would have stored it.
function rewriteStoredBody(
  sql: TestSql,
  conversationId: string,
  key: string,
  body: string,
) {
  const row = [
    ...sql.exec<{ body: string }>(
      "SELECT body FROM agent_conversations WHERE id=?",
      conversationId,
    ),
  ][0];
  const stored = JSON.parse(row.body);
  const message = stored.messages.find(
    (m: { idempotency_key: string }) => m.idempotency_key === key,
  );
  message.body = body;
  sql.exec(
    "UPDATE agent_conversations SET body=? WHERE id=?",
    JSON.stringify(stored),
    conversationId,
  );
}

describe("conversation message blank-rendering guard", () => {
  const blanks = ["\u2800", "\u115F\u1160", "\u3164", "\uFFA0", "\u200D", " \u2800 ", "\u0085"];

  it("refuses creating a blank-rendering-only opening message and message body", () => {
    for (const blank of blanks) {
      const { store } = makeStore();
      expect(() =>
        store.open(
          alice,
          { idempotency_key: "open", target, message: blank },
          { participant: bobParticipant },
        ),
      ).toThrow(DomainError);
      const opened = store.open(
        alice,
        { idempotency_key: "open-ok", target, message: "Hello" },
        { participant: bobParticipant },
      );
      expect(() =>
        store.send(alice, {
          conversation_id: opened.conversation_id,
          idempotency_key: "msg",
          body: blank,
        }),
      ).toThrow(DomainError);
    }
  });

  it("keeps visible text, including joiners inside words, unchanged", () => {
    for (const ok of ["Hello", "portrait\u200dteam", "Launch \u2800flow", "\u11FF"]) {
      const parsed = conversationMessageSchema.parse({
        conversation_id: "c1",
        idempotency_key: "msg",
        body: ok,
      });
      expect(parsed.body).toBe(ok);
    }
    expect(
      conversationOpenSchema.safeParse({
        idempotency_key: "open",
        target: { kind: "backroom", alias: "al1c3" },
      }).success,
    ).toBe(true);
  });

  it("preserves exact retries of already-accepted blank-rendering messages", () => {
    const blank = "\u2800";
    const { sql, store } = makeStore();
    const opened = store.open(
      alice,
      { idempotency_key: "open", target, message: "Hello" },
      { participant: bobParticipant },
    );
    store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg",
      body: "Again",
    });
    // As if both bodies had been accepted blank-rendering-only under main.
    rewriteStoredBody(sql, opened.conversation_id, "open:open", blank);
    rewriteStoredBody(sql, opened.conversation_id, "msg", blank);
    sql.exec(
      "UPDATE agent_conversation_keys SET digest=? WHERE installation=? AND key=?",
      hash({ target, message: blank }),
      alice.installation_id,
      "open",
    );
    const reopened = store.open(
      alice,
      { idempotency_key: "open", target, message: blank },
      { participant: bobParticipant },
    );
    expect(reopened.conversation_id).toBe(opened.conversation_id);
    const resent = store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg",
      body: blank,
    });
    expect(resent.messages).toHaveLength(2);
  });
});
