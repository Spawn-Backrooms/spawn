import { describe, expect, it } from "vitest";
import {
  ConversationNegotiation,
  principalKey,
  type NegotiationAccess,
  type NegotiationAction,
  type Principal,
  type ConversationCapability,
} from "../src/core/conversation-negotiation.mjs";
import { SqliteWorkbenchStore } from "../src/core/offline-workbench.mjs";

// Same harness as conversation-negotiation.test.ts: synthetic two-project
// host, subjects are opaque objects resolved to principals by the host.
type Subject = Readonly<{ handle: string }>;
const HOST = { project_ref: "conversation-host", room_ref: "host" };
const A: Principal = { project_ref: "project-a", installation_ref: "inst-a" };
const B: Principal = { project_ref: "project-b", installation_ref: "inst-b" };
const subjects = new Map<Subject, Principal>();
const as = (p: Principal): Subject => {
  const s = Object.freeze({ handle: principalKey(p) });
  subjects.set(s, p);
  return s;
};
const sa = as(A), sb = as(B);

type Denial = (cap: ConversationCapability, action: NegotiationAction, p: Principal, id: string | null) => boolean;
function host(deny: Denial = () => false): NegotiationAccess<Subject> & { deny: Denial } {
  const access = {
    deny,
    identify: (s: Subject) => subjects.get(s) ?? null,
    authorize: (cap: ConversationCapability, action: NegotiationAction, p: Principal, id: string | null) => !access.deny(cap, action, p, id),
  };
  return access;
}

let clock = 1_800_000_000_000;
function openHost(path = ":memory:", access = host()) {
  const store = new SqliteWorkbenchStore(path, HOST, () => clock);
  return { store, conv: new ConversationNegotiation<Subject>(store, access), access };
}
function errorOf(fn: () => unknown): string {
  try { fn(); } catch (e) { expect(e).toBeInstanceOf(Error); expect(e).not.toBeInstanceOf(TypeError); return (e as Error).message; }
  throw Error("expected a refusal");
}
const terms = { purpose: "Plan one synthetic research note together" };
const scope = { title: "Synthetic note", deliverable: "One paragraph", acceptance_criteria: ["Cites the shared transcript"] };

/** A and B registered publicly, B invited and joined, one message agreed. */
function agreedPair(conv: ConversationNegotiation<Subject>) {
  conv.registerTarget({ target_ref: "room-a", visibility: "public", label: "Room A" }, sa);
  conv.registerTarget({ target_ref: "room-b", visibility: "public", label: "Room B" }, sb);
  const opened = conv.open({ idempotency_key: "open-1", target_ref: "room-b", terms }, sa);
  conv.join(opened.conversation_id, opened.terms_sha256, sb);
  const m = conv.send({ conversation_id: opened.conversation_id, idempotency_key: "m1", body: "hello" }, sa);
  conv.agree(opened.conversation_id, m.transcript_hash, sa);
  conv.agree(opened.conversation_id, m.transcript_hash, sb);
  return { id: opened.conversation_id, transcript_hash: m.transcript_hash };
}

describe("conversation negotiation text() control-character gate", () => {
  it("rejects a bidi override in a sent message body", () => {
    const { store, conv } = openHost();
    try {
      const { id } = agreedPair(conv);
      expect(errorOf(() => conv.send({ conversation_id: id, idempotency_key: "m-bidi", body: "pay \u202Eyalp" }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects invisible directional marks, DEL and C1 in a sent message body", () => {
    const { store, conv } = openHost();
    try {
      const { id } = agreedPair(conv);
      for (const [key, body] of [
        ["m-lrm", "a\u200eb"],
        ["m-rlm", "a\u200fb"],
        ["m-alm", "a\u061cb"],
        ["m-del", "a\u007fb"],
        ["m-c1", "a\u0085b"],
        ["m-isolate", "a\u2066b"],
      ] as const) {
        expect(errorOf(() => conv.send({ conversation_id: id, idempotency_key: key, body }, sa))).toBe("CONVERSATION_INVALID");
      }
    } finally { store.close(); }
  });

  it("rejects a lone surrogate in a sent message body", () => {
    const { store, conv } = openHost();
    try {
      const { id } = agreedPair(conv);
      expect(errorOf(() => conv.send({ conversation_id: id, idempotency_key: "m-surrogate", body: "a\ud800b" }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects a bidi override in the invitation purpose", () => {
    const { store, conv } = openHost();
    try {
      conv.registerTarget({ target_ref: "room-a", visibility: "public", label: "Room A" }, sa);
      conv.registerTarget({ target_ref: "room-b", visibility: "public", label: "Room B" }, sb);
      expect(errorOf(() => conv.open({ idempotency_key: "open-bidi", target_ref: "room-b", terms: { purpose: "pay \u202Eyalp" } }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects a bidi override in a target label", () => {
    const { store, conv } = openHost();
    try {
      expect(errorOf(() => conv.registerTarget({ target_ref: "room-a", visibility: "public", label: "Room \u202EA" }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects a bidi override in a scoped-request title", () => {
    const { store, conv } = openHost();
    try {
      const { id, transcript_hash } = agreedPair(conv);
      expect(errorOf(() => conv.request({ conversation_id: id, idempotency_key: "r-bidi", transcript_hash, scope: { ...scope, title: "pay \u202Eyalp" } }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects a bidi override in a draft proposal title", () => {
    const { store, conv } = openHost();
    try {
      const { id, transcript_hash } = agreedPair(conv);
      expect(errorOf(() => conv.draftProposal({ conversation_id: id, idempotency_key: "d-bidi", transcript_hash, proposal: { title: "pay \u202Eyalp", summary: "s", deliverable: "d", acceptance_criteria: ["c"] } }, sa))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("rejects a bidi override in a submitted result", () => {
    const { store, conv } = openHost();
    try {
      const { id, transcript_hash } = agreedPair(conv);
      const req = conv.request({ conversation_id: id, idempotency_key: "r1", transcript_hash, scope }, sa);
      expect(errorOf(() => conv.submitResult(req.request_id, "pay \u202Eyalp", sb))).toBe("CONVERSATION_INVALID");
    } finally { store.close(); }
  });

  it("still accepts plain text through the whole flow", () => {
    const { store, conv } = openHost();
    try {
      const { id, transcript_hash } = agreedPair(conv);
      const m = conv.send({ conversation_id: id, idempotency_key: "m-clean", body: "second body" }, sa);
      expect(m.seq).toBe(2);
      conv.agree(id, m.transcript_hash, sa);
      conv.agree(id, m.transcript_hash, sb);
      const req = conv.request({ conversation_id: id, idempotency_key: "r-clean", transcript_hash: m.transcript_hash, scope }, sa);
      expect(conv.requestStatus(req.request_id, sb)).toMatchObject({ state: "requested" });
    } finally { store.close(); }
  });
});
