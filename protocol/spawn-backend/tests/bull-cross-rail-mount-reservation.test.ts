import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { requireBaseBullCrossRailMount } from "../src/external-work/bull-cross-rail-lock";

class TestSql {
  db = new DatabaseSync(":memory:");
  exec<T>(sql: string, ...params: unknown[]): Iterable<T> {
    const s = this.db.prepare(sql);
    if (/^\s*(SELECT|WITH|PRAGMA)/i.test(sql)) return s.all(...(params as never[])) as T[];
    s.run(...(params as never[]));
    return [];
  }
}

const fundingTx = "0x" + "a".repeat(64);
const reservation = "sha256:" + "b".repeat(64);

function mountWith(reservationId: unknown, reservedAt: unknown) {
  const sql = new TestSql();
  try {
    sql.exec(`CREATE TABLE bull_funded_orders(
      order_id TEXT, chain TEXT, funding_tx TEXT, agreement_id TEXT, body TEXT)`);
    sql.exec(`CREATE TABLE bull_x402_nonce_journal(
      nonce TEXT, request_id TEXT, offer_digest TEXT, offer TEXT,
      agreement_id TEXT, funding_tx TEXT, reservation_id TEXT, reserved_at_seconds INTEGER)`);
    const body = JSON.stringify({
      terms: { order_id: "order-1", chain: "base" },
      funding_tx: null,
      lock: null,
    });
    sql.exec(
      "INSERT INTO bull_funded_orders VALUES(?,?,?,?,?)",
      "order-1", "base", null, null, body,
    );
    sql.exec(
      "INSERT INTO bull_x402_nonce_journal VALUES(?,?,?,?,?,?,?,?)",
      "nonce_01", "req-1", "sha256:" + "c".repeat(64), "{}",
      "7", fundingTx, reservationId, reservedAt,
    );
    return requireBaseBullCrossRailMount(sql);
  } finally {
    sql.db.close();
  }
}

describe("requireBaseBullCrossRailMount reservation index shape", () => {
  it("accepts a canonical bound reservation", () => {
    expect(mountWith(reservation, 1_700_000_000)).toMatchObject({ indexAudit: "passed" });
  });

  it.each([
    ["a non-digest reservation id", "reservation-1", 1_700_000_000],
    ["an uppercase reservation digest", "sha256:" + "B".repeat(64), 1_700_000_000],
    ["a short reservation digest", "sha256:" + "b".repeat(63), 1_700_000_000],
    ["a blob reservation id", new Uint8Array([1, 2, 3]), 1_700_000_000],
    ["a zero reservation time", reservation, 0],
    ["a negative reservation time", reservation, -1],
    ["a fractional reservation time", reservation, 1_700_000_000.5],
    ["a text reservation time", reservation, "banana"],
    ["an unsafe reservation time", reservation, 9_007_199_254_740_992],
  ])("refuses %s", (_label, reservationId, reservedAt) => {
    expect(() => mountWith(reservationId, reservedAt))
      .toThrow("BULL_CROSS_RAIL_LOCK_INDEX_INVALID");
  });
});
