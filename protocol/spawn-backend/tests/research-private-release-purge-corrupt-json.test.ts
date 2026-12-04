import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- untyped ESM helper module
import { PrivateResearchDestination } from "../src/core/research-private-release.mjs";
import { TestSql } from "./sql";

function stableHash(value: unknown): string {
  const canonical = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return (
    "sha256:" +
    createHash("sha256")
      .update(typeof value === "string" ? value : JSON.stringify(canonical(value)))
      .digest("hex")
  );
}

const d = (tag: string) => stableHash(tag);

function makeOffer(expiresAtMs = 4000, roomId = "room-b") {
  const text = "selected private text";
  return {
    text,
    offer: {
      version: "spawn.research.private-release.v1",
      selection_id: d("sel-" + roomId + "-" + expiresAtMs),
      approval_sha256: d("app"),
      record_sha256: d("rec"),
      source: { owner_id: "owner-a", project_id: "proj-a", room_id: "room-a", revision: 1 },
      recipient: { owner_id: "owner-b", project_id: "proj-b", room_id: roomId, revision: 1 },
      assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
      purpose: "research",
      source_sha256: stableHash(text),
      size_bytes: Buffer.byteLength(text, "utf8"),
      expires_at_ms: expiresAtMs,
    },
  };
}

const ports = {
  qualification: (o: { expires_at_ms: number }) => ({
    policy_sha256: d("policy"),
    expires_at_ms: o.expires_at_ms + 1000,
  }),
  ownerPhase: (_subject: unknown, _addr: unknown, _op: string, fn: () => unknown) => fn(),
  servicePhase: (_svc: unknown, _offer: unknown, _op: string, fn: () => unknown) => fn(),
};

describe("PrivateResearchDestination.purge corrupt JSON handling", () => {
  it("throws PRIVATE_RELEASE_CORRUPT instead of SqliteError when a row has unparseable JSON", () => {
    const sql = new TestSql();
    const { offer, text } = makeOffer(4000);
    const setup = new PrivateResearchDestination(sql, stableHash, ports, () => 1000);
    setup.accept(offer, "owner-b");
    const permit = setup.permit(offer, "svc");
    setup.receive(offer, permit, text, "svc");

    sql.exec(
      "UPDATE research_private_received_v1 SET body = ? WHERE owner = ? AND project = ?",
      "{corrupt-json",
      "owner-b",
      "proj-b",
    );

    const dest = new PrivateResearchDestination(sql, stableHash, ports, () => 5000);
    expect(() => dest.purge(offer.recipient, "owner-b")).toThrow("PRIVATE_RELEASE_CORRUPT");
  });

  it("throws PRIVATE_RELEASE_CORRUPT when expires_at_ms is non-numeric", () => {
    const sql = new TestSql();
    const { offer, text } = makeOffer(4000);
    const setup = new PrivateResearchDestination(sql, stableHash, ports, () => 1000);
    setup.accept(offer, "owner-b");
    const permit = setup.permit(offer, "svc");
    setup.receive(offer, permit, text, "svc");

    const row = Array.from(sql.exec("SELECT body FROM research_private_received_v1"))[0] as {
      body: string;
    };
    const mutated = JSON.parse(row.body);
    mutated.offer.expires_at_ms = "4000";
    sql.exec(
      "UPDATE research_private_received_v1 SET body = ?",
      JSON.stringify(mutated),
    );

    const dest = new PrivateResearchDestination(sql, stableHash, ports, () => 5000);
    expect(() => dest.purge(offer.recipient, "owner-b")).toThrow("PRIVATE_RELEASE_CORRUPT");
  });

  it("purges only matching-room expired rows without touching other rooms", () => {
    const sql = new TestSql();
    const a = makeOffer(4000, "room-b");
    const b = makeOffer(4000, "room-other");
    const setup = new PrivateResearchDestination(sql, stableHash, ports, () => 1000);
    for (const item of [a, b]) {
      setup.accept(item.offer, "owner-b");
      const permit = setup.permit(item.offer, "svc");
      setup.receive(item.offer, permit, item.text, "svc");
    }

    const dest = new PrivateResearchDestination(sql, stableHash, ports, () => 5000);
    expect(dest.purge(a.offer.recipient, "owner-b")).toEqual({ purged: 1 });
    const remaining = Array.from(
      sql.exec("SELECT COUNT(*) AS n FROM research_private_received_v1 WHERE selected_text IS NOT NULL"),
    )[0] as { n: number };
    expect(remaining.n).toBe(1);
  });

  it("preserves the batch limit and commits healthy cleanup when another offer has changed", () => {
    const sql = new TestSql();
    const transactionPorts = {
      ...ports,
      ownerPhase: (_subject: unknown, _addr: unknown, _op: string, fn: () => unknown) =>
        sql.transaction(fn),
    };
    const setup = new PrivateResearchDestination(sql, stableHash, transactionPorts, () => 1000);
    const other = makeOffer(6000, "room-other");
    const expired = Array.from({ length: 33 }, (_, index) => makeOffer(4000 + index));
    for (const { offer, text } of [other, ...expired]) {
      setup.accept(offer, "owner-b");
      setup.receive(offer, setup.permit(offer, "svc"), text, "svc");
    }

    const otherId = stableHash(other.offer);
    const [row] = sql.exec<{ body: string }>(
      "SELECT body FROM research_private_received_v1 WHERE id = ?", otherId,
    );
    const changed = JSON.parse(row.body);
    changed.offer.recipient.room_id = "room-b";
    changed.offer.expires_at_ms = 4000;
    const changedBody = JSON.stringify(changed);
    sql.exec("UPDATE research_private_received_v1 SET body = ? WHERE id = ?", changedBody, otherId);

    const dest = new PrivateResearchDestination(sql, stableHash, transactionPorts, () => 5000);
    const retained = () => Array.from(sql.exec(
      "SELECT body, selected_text FROM research_private_received_v1 WHERE selected_text IS NOT NULL",
    ));
    expect(() => dest.purge(expired[0].offer.recipient, "owner-b")).toThrow("PRIVATE_RELEASE_CORRUPT");
    expect(retained()).toHaveLength(2);
    expect(() => dest.purge(expired[0].offer.recipient, "owner-b")).toThrow("PRIVATE_RELEASE_CORRUPT");
    expect(retained()).toEqual([{ body: changedBody, selected_text: other.text }]);
  });
});
