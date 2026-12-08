import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  AgentConversationStore,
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

function makeStore() {
  const sql = new TestSql();
  let now = 1_800_000_000_000;
  return new AgentConversationStore(
    sql,
    (fn) => sql.transaction(fn),
    () => ++now,
  );
}

function openConversation(store: ReturnType<typeof makeStore>) {
  return store.open(
    alice,
    {
      target: { kind: "installation", installation_id: bob.installation_id },
      idempotency_key: "open-clean",
      message: "Let us agree on scope",
    },
    { participant: bobParticipant },
  );
}

function expectSecretBlocked(fn: () => unknown) {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(DomainError);
  expect((caught as DomainError).code).toBe("CONVERSATION_SECRET_BLOCKED");
  expect((caught as DomainError).status).toBe(422);
}

describe("AgentConversationStore clean() control-character gate", () => {
  it("rejects a bidi override in a sent message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-bidi",
        body: "pay \u202Eyalp",
      }),
    );
  });

  it("rejects a bidi isolate in a sent message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-isolate",
        body: "a\u2066b",
      }),
    );
  });

  it("rejects DEL and C1 controls in a sent message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-del",
        body: "a\u007Fb",
      }),
    );
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-c1",
        body: "a\u0085b",
      }),
    );
  });

  it("rejects invisible directional marks in a sent message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-lrm",
        body: "a\u200eb",
      }),
    );
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-rlm",
        body: "a\u200fb",
      }),
    );
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-alm",
        body: "a\u061cb",
      }),
    );
  });

  it("rejects a lone surrogate in a sent message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    expectSecretBlocked(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-surrogate",
        body: "a\ud800b",
      }),
    );
  });

  it("rejects a bidi override in the opening message", () => {
    const store = makeStore();
    expectSecretBlocked(() =>
      store.open(
        alice,
        {
          target: {
            kind: "installation",
            installation_id: bob.installation_id,
          },
          idempotency_key: "open-bidi",
          message: "pay \u202Eyalp",
        },
        { participant: bobParticipant },
      ),
    );
  });

  it("still accepts a plain message body", () => {
    const store = makeStore();
    const opened = openConversation(store);
    const sent = store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg-clean",
      body: "first body",
    });
    expect(sent.messages.at(-1)?.body).toBe("first body");
  });
});
