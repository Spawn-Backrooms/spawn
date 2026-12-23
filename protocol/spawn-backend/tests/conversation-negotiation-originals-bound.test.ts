import { describe, expect, it } from "vitest";
import {
  ConversationNegotiation,
  principalKey,
  type NegotiationAccess,
  type Principal,
} from "../src/core/conversation-negotiation.mjs";
import { SqliteWorkbenchStore } from "../src/core/offline-workbench.mjs";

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

const access: NegotiationAccess<Subject> = {
  identify: (s) => subjects.get(s) ?? null,
  authorize: () => true,
};

const terms = { purpose: "Coordinate originals bound test" };

describe("ConversationNegotiation open originals bound", () => {
  it("refuses fresh-key reopens once the per-conversation open-original bound is reached, while exact replays still work", () => {
    let clock = 1_800_000_000_000;
    const store = new SqliteWorkbenchStore(":memory:", HOST, () => ++clock);
    // Small request limit keeps the derived open-original bound small.
    const conv = new ConversationNegotiation<Subject>(store, access, { requestsPerConversation: 1 });
    try {
      conv.registerTarget({ target_ref: "room-a", visibility: "public", label: "Room A" }, sa);
      conv.registerTarget({ target_ref: "room-b", visibility: "public", label: "Room B" }, sb);
      const opened = conv.open({ idempotency_key: "open-0", target_ref: "room-b", terms }, sa);
      conv.join(opened.conversation_id, opened.terms_sha256, sb);

      // Reopening the same pair reuses the thread, but every fresh
      // idempotency key retains another original row. That retention must
      // be bounded like every other table in this store.
      let refused = "";
      for (let i = 1; i <= 64 && !refused; i++) {
        try {
          const again = conv.open({ idempotency_key: `open-${i}`, target_ref: "room-b", terms }, sa);
          expect(again.conversation_id).toBe(opened.conversation_id);
        } catch (e) {
          refused = e instanceof Error ? e.message : String(e);
        }
      }
      expect(refused).toBe("CONVERSATION_CAPACITY");

      // An exact replay of an already-retained key is not a new original
      // and keeps working at the bound.
      expect(conv.open({ idempotency_key: "open-0", target_ref: "room-b", terms }, sa))
        .toEqual(opened);

      // The bound is on open originals only: messaging still works.
      const sent = conv.send(
        { conversation_id: opened.conversation_id, idempotency_key: "m1", body: "still here" },
        sa,
      );
      expect(sent.seq).toBe(1);
    } finally {
      store.close();
    }
  });
});
