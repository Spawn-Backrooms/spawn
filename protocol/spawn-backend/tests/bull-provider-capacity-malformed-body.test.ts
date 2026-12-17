import assert from "node:assert/strict";
import { it } from "vitest";
import {
  activeBullOrders,
  bullOrderCapacityHeld,
  indexOpenBullOrders,
} from "../src/external-work/bull-provider-capacity";
import { TestSql } from "./sql";

// A legacy/damaged funded-order row whose body is not JSON at all. The
// capacity expressions must never surface SQLite's raw "malformed JSON"
// error: the row's seller and terminal state are unknown, so it is held
// capacity, and in shared storage the count is unverifiable (the same
// global denial the x402 unknown-scope check applies).
function fixture(shared: boolean) {
  const sql = new TestSql();
  sql.exec(`CREATE TABLE bull_funded_orders(order_id TEXT PRIMARY KEY,chain TEXT NOT NULL,
    funding_tx TEXT,agreement_id TEXT,terminal_tx TEXT,body TEXT NOT NULL,
    UNIQUE(chain,funding_tx),UNIQUE(chain,agreement_id),UNIQUE(chain,terminal_tx))`);
  const open = (id: string, seller: string) =>
    sql.exec(
      "INSERT INTO bull_funded_orders VALUES(?,?,?,?,?,?)",
      id, "base", null, null, null,
      JSON.stringify({
        terms: { order_id: id, chain: "base", seller_installation: seller },
        funding_tx: null, lock: { agreement_id: null, transaction_hash: null },
        terminal: null, settlement_check: "credit_unclaimed", status: "settlement_intent",
      }),
    );
  open("pending", "seller");
  // Damaged legacy row, written before any expression index existed.
  sql.exec(
    "INSERT INTO bull_funded_orders VALUES(?,?,?,?,?,?)",
    "damaged", "base", null, null, null, "{broken",
  );
  if (shared)
    sql.exec(`CREATE TABLE bull_x402_nonce_journal(
      nonce TEXT PRIMARY KEY, funding_tx TEXT UNIQUE, agreement_id TEXT UNIQUE)`);
  return sql;
}

it("standalone capacity holds a malformed-body row instead of a raw SQLite error", () => {
  const sql = fixture(false);
  try {
    // The initializer reports the damaged legacy row with the typed code,
    // never SQLite's raw "malformed JSON".
    assert.throws(() => indexOpenBullOrders(sql), /BULL_PROVIDER_CAPACITY_UNVERIFIED/);
    assert.equal(bullOrderCapacityHeld(sql, "damaged"), true);
    assert.equal(bullOrderCapacityHeld(sql, "pending"), true);
    // Unknown seller: the damaged row is held against every seller count,
    // never silently dropped (which would free a slot it may occupy).
    assert.equal(activeBullOrders(sql, "seller"), 2);
    assert.equal(activeBullOrders(sql, "other"), 1);
  } finally { sql.db.close(); }
});

it("shared capacity is unverifiable while a malformed-body row is retained", () => {
  const sql = fixture(true);
  try {
    assert.throws(() => indexOpenBullOrders(sql), /BULL_PROVIDER_CAPACITY_UNVERIFIED/);
    assert.equal(bullOrderCapacityHeld(sql, "damaged"), true);
    assert.throws(() => activeBullOrders(sql, "seller"), /BULL_PROVIDER_CAPACITY_UNVERIFIED/);
    assert.throws(() => activeBullOrders(sql, "other"), /BULL_PROVIDER_CAPACITY_UNVERIFIED/);
  } finally { sql.db.close(); }
});
