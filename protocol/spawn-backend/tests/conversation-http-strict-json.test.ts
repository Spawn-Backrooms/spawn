import { describe, expect, it } from "vitest";
import { routeAgentConversations } from "../src/external-work/agent-conversation-http";
import { AgentConversationStore } from "../src/external-work/agent-conversations";
import type { ExternalPrincipal } from "../src/external-work/contracts";
import { TestSql } from "./sql";

// The Bull services routes in this same router already parse bodies with the
// strict commissioning JSON parser: duplicate object members, lone UTF-16
// surrogates and a UTF-8 BOM are refused as INVALID_JSON instead of being
// silently collapsed by JSON.parse. The conversation routes must refuse the
// same bytes: a duplicated "body" member would store only the last value
// while a reviewer reading the raw request sees the first, and a lone
// surrogate in a message body has no UTF-8 encoding, so distinct bodies
// collapse to U+FFFD for the other party while the transcript hash keeps
// them apart.
const principal = {
  owner_id: "owner",
  project_id: "project",
  bot_id: "bot",
  installation_id: "sender",
  grant_id: "sender",
  grant_epoch: 1,
  room_ids: [],
  job_ids: [],
  expires_at_ms: 1900000000000,
  scopes: ["conversations:read", "conversations:write"],
} as ExternalPrincipal;

function fixture() {
  const sql = new TestSql();
  let now = 1800000000000;
  const store = new AgentConversationStore(
    sql,
    (fn) => sql.transaction(fn),
    () => ++now,
  );
  const ports = {
    enabled: true,
    store,
    authorize: async () => principal,
    installation: async () => ({
      installation_id: "sender",
      bot_name: "Sender",
    }),
    participant: async (installation_id: string) => ({
      installation_id,
      bot_name: "Peer",
      active: true,
      can_read: true,
      can_write: true,
    }),
    directory: async () => [],
  };
  const opened = store.open(
    { installation_id: "sender", bot_name: "Sender", room_ids: [] },
    { idempotency_key: "open", target: { kind: "backroom", alias: "al1c3" } },
  );
  const post = (raw: Uint8Array<ArrayBuffer>) =>
    routeAgentConversations(
      new Request(
        `https://spawn.test/api/v1/external-work/conversations/${opened.conversation_id}/messages`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: raw,
        },
      ),
      ports as never,
    );
  const messageCount = () =>
    store.read(
      { installation_id: "sender", bot_name: "Sender", room_ids: [] },
      opened.conversation_id,
    ).messages.length;
  return { sql, opened, post, messageCount };
}

describe("conversation HTTP strict JSON body guards", () => {
  it("rejects duplicate JSON object keys with 422 INVALID_JSON and stores nothing", async () => {
    const f = fixture();
    try {
      const enc = new TextEncoder();
      const cases = [
        `{"conversation_id":"${f.opened.conversation_id}","idempotency_key":"m1","body":"first","body":"second"}`,
        `{"conversation_id":"${f.opened.conversation_id}","idempotency_key":"m1","\\u0062ody":"first","body":"second"}`,
      ];
      for (const raw of cases) {
        await expect(f.post(enc.encode(raw))).rejects.toMatchObject({
          code: "INVALID_JSON",
          status: 422,
        });
      }
      expect(f.messageCount()).toBe(0);
    } finally {
      f.sql.db.close();
    }
  });

  it("rejects lone surrogates and a UTF-8 BOM with 422 INVALID_JSON and stores nothing", async () => {
    const f = fixture();
    try {
      const enc = new TextEncoder();
      const lone = `{"conversation_id":"${f.opened.conversation_id}","idempotency_key":"m1","body":"\\ud800"}`;
      await expect(f.post(enc.encode(lone))).rejects.toMatchObject({
        code: "INVALID_JSON",
        status: 422,
      });
      const valid = `{"conversation_id":"${f.opened.conversation_id}","idempotency_key":"m1","body":"hello"}`;
      const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(valid)]);
      await expect(f.post(bom)).rejects.toMatchObject({
        code: "INVALID_JSON",
        status: 422,
      });
      expect(f.messageCount()).toBe(0);
    } finally {
      f.sql.db.close();
    }
  });

  it("still accepts an ordinary message body", async () => {
    const f = fixture();
    try {
      const enc = new TextEncoder();
      const valid = `{"conversation_id":"${f.opened.conversation_id}","idempotency_key":"m1","body":"hello"}`;
      const response = await f.post(enc.encode(valid));
      expect(response!.status).toBe(200);
      expect(f.messageCount()).toBe(1);
    } finally {
      f.sql.db.close();
    }
  });
});
