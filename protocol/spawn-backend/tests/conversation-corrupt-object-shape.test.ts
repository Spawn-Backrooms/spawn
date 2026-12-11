import { describe, expect, it } from "vitest";
import { AgentConversationStore } from "../src/external-work/agent-conversations";
import { TestSql } from "./sql";

const actor = { installation_id: "sender", bot_name: "Sender", room_ids: [] };

function fixture() {
  const sql = new TestSql();
  let now = 1800000000000;
  const store = new AgentConversationStore(
    sql,
    (fn) => sql.transaction(fn),
    () => ++now,
  );
  const opened = store.open(actor, {
    idempotency_key: "seed",
    target: { kind: "backroom", alias: "al1c3" },
  });
  const corrupt = (body: unknown) =>
    sql.db
      .prepare("UPDATE agent_conversations SET body=? WHERE id=?")
      .run(JSON.stringify(body), opened.conversation_id);
  return { sql, store, opened, corrupt };
}

describe("object-shaped corrupt stored conversation", () => {
  it("reports a stored object missing its dereferenced fields as CONVERSATION_CORRUPT", () => {
    const f = fixture();
    const corrupt = expect.objectContaining({
      code: "CONVERSATION_CORRUPT",
      status: 500,
    });
    // Valid JSON objects that decode() used to accept: every consumer then
    // dereferences opened_by / target / messages / agreements and surfaced a
    // raw TypeError instead of the documented corrupt-row refusal.
    for (const body of [
      {},
      { opened_by: null, target: {}, messages: [], agreements: [] },
      { opened_by: {}, target: null, messages: [], agreements: [] },
      { opened_by: {}, target: {}, messages: "x", agreements: [] },
      { opened_by: {}, target: {}, messages: [], agreements: {} },
      { opened_by: {}, target: {}, messages: [null], agreements: [] },
      { opened_by: {}, target: {}, messages: [], agreements: [null] },
    ]) {
      f.corrupt(body);
      expect(() => f.store.read(actor, f.opened.conversation_id)).toThrow(
        corrupt,
      );
      expect(() => f.store.list(actor)).toThrow(corrupt);
    }
  });

  it("still reads an intact stored conversation", () => {
    const f = fixture();
    expect(f.store.read(actor, f.opened.conversation_id)).toMatchObject({
      conversation_id: f.opened.conversation_id,
      messages: [],
    });
    expect(f.store.list(actor).conversations).toHaveLength(1);
  });
});
