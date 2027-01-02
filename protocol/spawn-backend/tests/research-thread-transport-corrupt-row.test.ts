import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import * as wire from "../src/core/research-exchange.mjs";
import { ResearchThreadTransport } from "../src/core/research-thread-transport.mjs";

const sha256 = (s: string): `sha256:${string}` =>
  `sha256:${createHash("sha256").update(s).digest("hex")}`;

const source = { project_ref: "proj-a", room_ref: "room-a" };
const target = { project_ref: "proj-b", room_ref: "room-b" };

function makeEnvelope(
  sequence: number,
  replyTo: string | null,
  payload: Record<string, unknown>,
) {
  return {
    version: wire.VERSION,
    assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
    source,
    target,
    actor: { principal_ref: "actor-a", installation_ref: null, agent_ref: null },
    message_id: `msg-${sequence}`,
    thread_id: "thread-1",
    reply_to: replyTo,
    sequence,
    original_key: `orig-${sequence}`,
    grant: { ref: "grant-1", epoch: 1 },
    disclosure: {
      decision_ref: "dec-1",
      policy_sha256: sha256("pol-1"),
      purpose: "research",
      recipient: target,
    },
    expires_at_ms: 1_000_000,
    payload,
    payload_sha256: sha256(wire.canonicalJson(payload)),
  };
}

const request = () =>
  makeEnvelope(1, null, {
    kind: "request",
    purpose: "research",
    question_sha256: sha256("question-1"),
    input: null,
    capability: null,
    budget: {
      mode: "external_self",
      payer_ref: "payer-1",
      cap_micro_usd: null,
      authorization_ref: null,
    },
    parent_thread: null,
  });
const cancel = () => makeEnvelope(2, "msg-1", { kind: "cancel", reason: "Stop" });

function makeTransport(scope = source) {
  let now = 1000;
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q: string, ...p: unknown[]) => db.prepare(q).all(...(p as never[])) };
  const transport = new ResearchThreadTransport(
    sql as never,
    <T>(fn: () => T) => fn(),
    scope,
    wire,
    sha256,
    () => true,
    () => now,
  );
  return { db, transport, advance: (ms: number) => { now += ms; } };
}

describe("research-thread-transport stored rows", () => {
  it("refuses an unparsable stored outbox packet as RESEARCH_PACKET", () => {
    const { db, transport } = makeTransport();
    try {
      const receipt = transport.append(request(), "sub");
      expect(transport.next("sub")?.delivery_id).toBe(receipt.delivery_id);
      db.prepare("UPDATE research_outbox_v1 SET packet=?").run("{not valid json");
      expect(() => transport.status(receipt.delivery_id, "sub")).toThrow("RESEARCH_PACKET");
      expect(() => transport.acknowledge(receipt, "sub")).toThrow("RESEARCH_PACKET");
      expect(() => transport.append(request(), "sub")).toThrow("RESEARCH_PACKET");
    } finally {
      db.close();
    }
  });

  it("refuses an unparsable stored inbox packet as RESEARCH_PACKET", () => {
    const sender = makeTransport();
    const recipient = makeTransport(target);
    try {
      sender.transport.append(request(), "sub");
      const packet = sender.transport.next("sub");
      const receipt = recipient.transport.receive(packet, "sub");
      recipient.db.prepare("UPDATE research_inbox_v1 SET packet=?").run("{not valid json");
      expect(() => recipient.transport.read(receipt.delivery_id, "sub")).toThrow("RESEARCH_PACKET");
      expect(() => recipient.transport.receive(packet, "sub")).toThrow("RESEARCH_PACKET");
    } finally {
      sender.db.close();
      recipient.db.close();
    }
  });

  it("does not lease a cancelled request again when its thread row is damaged", () => {
    for (const body of ["{not valid json", "null", "[]"]) {
      const { db, transport, advance } = makeTransport();
      try {
        const sent = transport.append(request(), "sub");
        expect(transport.next("sub")?.delivery_id).toBe(sent.delivery_id);
        transport.append(cancel(), "sub");
        db.prepare("UPDATE research_thread_v1 SET body=?").run(body);
        advance(30_001);
        expect(() => transport.next("sub")).toThrow("RESEARCH_THREAD_CORRUPT");
        expect(transport.status(sent.delivery_id, "sub")).toMatchObject({ state: "leased", attempts: 1 });
      } finally {
        db.close();
      }
    }
  });

  it("does not lease a cancelled request again when its thread row is missing", () => {
    const { db, transport, advance } = makeTransport();
    try {
      const sent = transport.append(request(), "sub");
      expect(transport.next("sub")?.delivery_id).toBe(sent.delivery_id);
      transport.append(cancel(), "sub");
      db.prepare("DELETE FROM research_thread_v1").run();
      advance(30_001);
      expect(() => transport.next("sub")).toThrow("RESEARCH_THREAD_CORRUPT");
      expect(transport.status(sent.delivery_id, "sub")).toMatchObject({ state: "leased", attempts: 1 });
    } finally {
      db.close();
    }
  });

  it("does not retry a blocked request when its thread row is missing", () => {
    const { db, transport, advance } = makeTransport();
    try {
      const sent = transport.append(request(), "sub");
      transport.next("sub");
      transport.append(cancel(), "sub");
      advance(30_001);
      expect(transport.next("sub")).toBeNull();
      expect(transport.status(sent.delivery_id, "sub").state).toBe("blocked");
      db.prepare("DELETE FROM research_thread_v1").run();
      expect(() => transport.retry(sent.delivery_id, "sub")).toThrow("RESEARCH_THREAD_CORRUPT");
      expect(transport.status(sent.delivery_id, "sub")).toMatchObject({ state: "blocked", attempts: 1 });
    } finally {
      db.close();
    }
  });

  it("still blocks the cancelled request when the thread row is sound", () => {
    const { db, transport, advance } = makeTransport();
    try {
      const sent = transport.append(request(), "sub");
      transport.next("sub");
      transport.append(cancel(), "sub");
      advance(30_001);
      expect(transport.next("sub")).toBeNull();
      expect(transport.status(sent.delivery_id, "sub").state).toBe("blocked");
    } finally {
      db.close();
    }
  });

  it("refuses a stored outbox packet naming one member twice as RESEARCH_PACKET", () => {
    const { db, transport } = makeTransport();
    try {
      const receipt = transport.append(request(), "sub");
      expect(transport.next("sub")?.delivery_id).toBe(receipt.delivery_id);
      const row = db.prepare("SELECT packet FROM research_outbox_v1 WHERE id=?").get(receipt.delivery_id) as { packet: string };
      const dup = row.packet.replace('"kind":"request"', '"kind":"request","kind":"request"');
      expect(dup).not.toBe(row.packet);
      db.prepare("UPDATE research_outbox_v1 SET packet=? WHERE id=?").run(dup, receipt.delivery_id);
      expect(() => transport.status(receipt.delivery_id, "sub")).toThrow("RESEARCH_PACKET");
      expect(() => transport.append(request(), "sub")).toThrow("RESEARCH_PACKET");
    } finally {
      db.close();
    }
  });

  it("refuses a stored inbox packet naming one member twice as RESEARCH_PACKET", () => {
    const sender = makeTransport();
    const recipient = makeTransport(target);
    try {
      sender.transport.append(request(), "sub");
      const packet = sender.transport.next("sub");
      const receipt = recipient.transport.receive(packet, "sub");
      const row = recipient.db.prepare("SELECT packet FROM research_inbox_v1 WHERE id=?").get(receipt.delivery_id) as { packet: string };
      const dup = row.packet.replace('"kind":"request"', '"kind":"request","kind":"request"');
      expect(dup).not.toBe(row.packet);
      recipient.db.prepare("UPDATE research_inbox_v1 SET packet=? WHERE id=?").run(dup, receipt.delivery_id);
      expect(() => recipient.transport.read(receipt.delivery_id, "sub")).toThrow("RESEARCH_PACKET");
      expect(() => recipient.transport.receive(packet, "sub")).toThrow("RESEARCH_PACKET");
    } finally {
      sender.db.close();
      recipient.db.close();
    }
  });

  it("does not lease a cancelled request again when its thread row names one member twice", () => {
    const { db, transport, advance } = makeTransport();
    try {
      const sent = transport.append(request(), "sub");
      expect(transport.next("sub")?.delivery_id).toBe(sent.delivery_id);
      transport.append(cancel(), "sub");
      const row = db.prepare("SELECT body FROM research_thread_v1").get() as { body: string };
      const dup = row.body.replace('"state":"cancel"', '"state":"requested","state":"cancel"');
      expect(dup).not.toBe(row.body);
      db.prepare("UPDATE research_thread_v1 SET body=?").run(dup);
      advance(30_001);
      expect(() => transport.next("sub")).toThrow("RESEARCH_THREAD_CORRUPT");
      expect(transport.status(sent.delivery_id, "sub")).toMatchObject({ state: "leased", attempts: 1 });
    } finally {
      db.close();
    }
  });
});
