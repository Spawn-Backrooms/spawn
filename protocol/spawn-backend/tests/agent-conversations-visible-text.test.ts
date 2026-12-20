import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import { AgentConversationStore } from "../src/external-work/agent-conversations";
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
  return new AgentConversationStore(sql, (fn) => sql.transaction(fn), () => ++now);
}

function expectRefusal(fn: () => unknown, code = "INVALID_EXTERNAL_REQUEST") {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(DomainError);
  expect((caught as DomainError).code).toBe(code);
  expect((caught as DomainError).status).toBe(422);
}

describe("agent conversation message visible text", () => {
  it("refuses a control or annotation-only opening and follow-up message", () => {
    const store = makeStore();
    for (const [index, body] of ["\u0007", "\uFFF9", "\u{13430}", "\uE000", "\uFDD0", "\u{1FFFE}"].entries()) {
      // A C0 control is refused earlier by clean() as a blocked secret;
      // the annotation/format-only bodies reach the visible-text rule.
      expectRefusal(
        () =>
        store.open(
          alice,
          {
            target: { kind: "installation", installation_id: bob.installation_id },
            idempotency_key: `open-blank-${index}`,
            message: body,
          },
          { participant: bobParticipant },
        ),
        body === "\u0007"
          ? "CONVERSATION_SECRET_BLOCKED"
          : "INVALID_EXTERNAL_REQUEST",
      );
    }
    const opened = store.open(
      alice,
      {
        target: { kind: "installation", installation_id: bob.installation_id },
        idempotency_key: "open-visible",
        message: "Let us agree on scope",
      },
      { participant: bobParticipant },
    );
    expectRefusal(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-blank",
        body: "\uFFF9",
      }),
    );
    const sent = store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg-visible",
      body: "A visible follow-up",
    });
    expect(sent.messages.at(-1)?.body).toBe("A visible follow-up");
  });

  it("refuses a message of only lone combining marks", () => {
    const store = makeStore();
    // Mn/Me marks with no base character render as nothing, like the
    // blank-rendering classes above; the sibling guards in
    // encrypted-journal and work-preference already strip them.
    expectRefusal(() =>
      store.open(
        alice,
        {
          target: { kind: "installation", installation_id: bob.installation_id },
          idempotency_key: "open-marks-only",
          message: "\u0301\u0301",
        },
        { participant: bobParticipant },
      ),
    );
    const opened = store.open(
      alice,
      {
        target: { kind: "installation", installation_id: bob.installation_id },
        idempotency_key: "open-visible-marks",
        message: "Let us agree on scope",
      },
      { participant: bobParticipant },
    );
    expectRefusal(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-marks-only",
        body: "\u20D0",
      }),
    );
    // Marks attached to a visible base stay accepted, stored intact.
    const sent = store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg-decomposed",
      body: "cafe\u0301 scope",
    });
    expect(sent.messages.at(-1)?.body).toBe("cafe\u0301 scope");
  });

  it("refuses a blank-rendering proposal draft", () => {
    const store = makeStore();
    const opened = store.open(
      alice,
      {
        target: { kind: "installation", installation_id: bob.installation_id },
        idempotency_key: "open-draft-blank",
        message: "Let us agree on scope",
      },
      { participant: bobParticipant },
    );
    store.agree(alice, {
      conversation_id: opened.conversation_id,
      transcript_hash: opened.transcript_hash,
    });
    store.agree(bob, {
      conversation_id: opened.conversation_id,
      transcript_hash: opened.transcript_hash,
    });
    const proposal = {
      title: "Audit",
      summary: "Deliver audit",
      deliverable: "Report",
      acceptance_criteria: ["Verified"],
    };
    for (const [index, blank] of [
      { title: "\u2800" },
      { summary: "\uFFF9" },
      { deliverable: "\u{13430}" },
      { acceptance_criteria: ["\u200B"] },
    ].entries()) {
      expectRefusal(() =>
        store.draft(alice, {
          conversation_id: opened.conversation_id,
          idempotency_key: `draft-blank-${index}`,
          transcript_hash: opened.transcript_hash,
          proposal: { ...proposal, ...blank },
        }),
      );
    }
  });

  it("refuses embedded format and control characters in new conversation text", () => {
    const store = makeStore();
    // The transcript hash binds the exact bytes both sides agree to, so a
    // bidi override that renders the agreed text as different words, or a
    // C1/DEL control, must not enter a new message or draft. The offline
    // conversation and negotiation stores already refuse these in prose.
    for (const [index, body] of [
      "pay alice\u202eevil\u202c now",
      "hello\u2066world\u2069",
      "hello\u0085world",
      "hello\u007fworld",
      // The rest of the format/control set the offline stores refuse:
      // bidi marks, deprecated bidi format controls, embedded BOM,
      // invisible tag characters, soft hyphen, and remaining C0
      // controls (ESC terminal sequences, VT, FF).
      "pay \u061calice now",
      "pay \u200ealice now",
      "pay alice\u200f now",
      "pay \u206aalice now",
      "pay alice\u206f now",
      "hello\ufeffworld",
      "pay alice\u{e0068}\u{e0069} now",
      "pay ali\u00adce now",
    ].entries()) {
      expectRefusal(() =>
        store.open(
          alice,
          {
            target: { kind: "installation", installation_id: bob.installation_id },
            idempotency_key: `open-spoof-${index}`,
            message: body,
          },
          { participant: bobParticipant },
        ),
      );
    }
    // Remaining C0 controls (ESC terminal sequences, VT, FF) are refused
    // earlier by clean() as a blocked secret, like the BEL case above.
    for (const [index, body] of [
      "pay \u001b[31malice now",
      "hello\u000bworld",
      "hello\u000cworld",
    ].entries()) {
      expectRefusal(
        () =>
          store.open(
            alice,
            {
              target: { kind: "installation", installation_id: bob.installation_id },
              idempotency_key: `open-c0-${index}`,
              message: body,
            },
            { participant: bobParticipant },
          ),
        "CONVERSATION_SECRET_BLOCKED",
      );
    }
    const opened = store.open(
      alice,
      {
        target: { kind: "installation", installation_id: bob.installation_id },
        idempotency_key: "open-plain",
        message: "Let us agree on scope",
      },
      { participant: bobParticipant },
    );
    expectRefusal(() =>
      store.send(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "msg-spoof",
        body: "pay alice\u202eevil\u202c now",
      }),
    );
    store.agree(alice, {
      conversation_id: opened.conversation_id,
      transcript_hash: opened.transcript_hash,
    });
    store.agree(bob, {
      conversation_id: opened.conversation_id,
      transcript_hash: opened.transcript_hash,
    });
    expectRefusal(() =>
      store.draft(alice, {
        conversation_id: opened.conversation_id,
        idempotency_key: "draft-spoof",
        transcript_hash: opened.transcript_hash,
        proposal: {
          title: "Audit\u202eevil",
          summary: "Deliver audit",
          deliverable: "Report",
          acceptance_criteria: ["Verified"],
        },
      }),
    );
    // Ordinary RTL prose, joiners and multiline text still send.
    const sent = store.send(alice, {
      conversation_id: opened.conversation_id,
      idempotency_key: "msg-rtl",
      body: "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645\nsecond line\tA\u200cB\u200dC\u200bD",
    });
    expect(sent.messages.at(-1)?.body).toContain("second line");
  });
});
