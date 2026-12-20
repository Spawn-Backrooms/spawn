import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import * as wire from "../src/core/research-exchange.mjs";
import { ResearchThreadTransport } from "../src/core/research-thread-transport.mjs";

const sha256 = (s: string): `sha256:${string}` =>
  `sha256:${createHash("sha256").update(s).digest("hex")}`;
const A = { project_ref: "proj-a", room_ref: "room-a" };
const B = { project_ref: "proj-b", room_ref: "room-b" };

function packet(sequence: number, kind: "progress" | "cancel") {
  const payload =
    kind === "progress"
      ? { kind, text: "Still working" }
      : { kind, reason: "Stop" };
  const envelope = {
    version: wire.VERSION,
    assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
    source: A,
    target: B,
    actor: { principal_ref: "actor-a", installation_ref: null, agent_ref: null },
    message_id: `msg-${sequence}`,
    thread_id: "thread-1",
    reply_to: `msg-${sequence - 1}`,
    sequence,
    original_key: `orig-${sequence}`,
    grant: { ref: "grant-1", epoch: 1 },
    disclosure: {
      decision_ref: "dec-1",
      policy_sha256: sha256("pol-1"),
      purpose: "research",
      recipient: B,
    },
    expires_at_ms: 50_000,
    payload,
    payload_sha256: sha256(wire.canonicalJson(payload)),
  };
  const envelope_sha256 = sha256(wire.canonicalJson(envelope));
  return {
    coordinator: A,
    delivery_id: sha256(
      JSON.stringify([JSON.stringify([A.project_ref, A.room_ref]), envelope_sha256, null]),
    ),
    previous_delivery_id: null,
    envelope_sha256,
    envelope,
  };
}

function receiver() {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q: string, ...p: unknown[]) => db.prepare(q).all(...(p as never[])) };
  const transport = new ResearchThreadTransport(
    sql as never,
    <T>(fn: () => T) => fn(),
    B,
    wire,
    sha256,
    () => true,
    () => 1000,
  );
  return { db, transport };
}

describe("research-thread-transport receive sequence bound", () => {
  it("refuses a fresh packet past the sender thread bound instead of poisoning the inbox chain", () => {
    for (const [sequence, kind] of [
      [65, "progress"],
      [66, "cancel"],
      [1_000_000, "progress"],
    ] as const) {
      const { db, transport } = receiver();
      try {
        expect(() => transport.receive(packet(sequence, kind), "sub")).toThrow(
          "RESEARCH_SEQUENCE",
        );
        expect(
          db.prepare("SELECT count(*) AS n FROM research_inbox_v1").get(),
        ).toEqual({ n: 0 });
      } finally {
        db.close();
      }
    }
  });

  it("still accepts a stop at the bound append() allows", () => {
    const { db, transport } = receiver();
    try {
      const stop = packet(65, "cancel");
      expect(transport.receive(stop, "sub")).toEqual({
        delivery_id: stop.delivery_id,
        envelope_sha256: stop.envelope_sha256,
      });
    } finally {
      db.close();
    }
  });
});
