import assert from "node:assert/strict";
import { it } from "vitest";
import { activeBullOrders, bullOrderCapacityHeld, indexOpenBullOrders } from "../src/external-work/bull-provider-capacity";
import { TestSql } from "./sql";

const digest = (n: number) => "0x" + n.toString(16).padStart(64, "0");

it("holds a terminal slot whose indexed terminal_tx pin is missing or mismatched", () => {
  const sql = new TestSql();
  sql.exec(`CREATE TABLE bull_funded_orders(order_id TEXT PRIMARY KEY,chain TEXT NOT NULL,
    funding_tx TEXT,agreement_id TEXT,terminal_tx TEXT,body TEXT NOT NULL,
    UNIQUE(chain,funding_tx),UNIQUE(chain,agreement_id),UNIQUE(chain,terminal_tx))`);
  indexOpenBullOrders(sql);
  const receipt = { transaction_hash: digest(100001), agreement_id: "1", kind: "release" };
  const body = {
    terms: { order_id: "done", chain: "base", seller_installation: "seller" },
    funding_tx: digest(1), lock: { agreement_id: "1", transaction_hash: digest(1) },
    terminal: receipt, settlement_check: "confirmed", status: "released",
  };
  sql.exec("INSERT INTO bull_funded_orders VALUES(?,?,?,?,?,?)",
    "done", "base", digest(1), "1", receipt.transaction_hash, JSON.stringify(body));
  sql.exec(`CREATE TABLE bull_x402_nonce_journal(
    nonce TEXT PRIMARY KEY, funding_tx TEXT UNIQUE, agreement_id TEXT UNIQUE)`);
  indexOpenBullOrders(sql);

  // Healthy pin: the terminal slot is free, as before.
  assert.equal(bullOrderCapacityHeld(sql, "done"), false);
  assert.equal(activeBullOrders(sql, "seller"), 0);

  // A missing indexed terminal pin is the same unverifiable original as a
  // missing funding/agreement pin, which already holds the slot.
  sql.exec("UPDATE bull_funded_orders SET terminal_tx=NULL WHERE order_id='done'");
  assert.equal(bullOrderCapacityHeld(sql, "done"), true);
  assert.equal(activeBullOrders(sql, "seller"), 1);

  // A terminal pin naming a different transaction than the body's receipt
  // must not free the slot either.
  sql.exec("UPDATE bull_funded_orders SET terminal_tx=? WHERE order_id='done'", digest(777));
  assert.equal(bullOrderCapacityHeld(sql, "done"), true);
  assert.equal(activeBullOrders(sql, "seller"), 1);
});

it("holds a released_unreviewed slot whose observed receipt is not the pinned terminal receipt", () => {
  const sql = new TestSql();
  sql.exec(`CREATE TABLE bull_funded_orders(order_id TEXT PRIMARY KEY,chain TEXT NOT NULL,
    funding_tx TEXT,agreement_id TEXT,terminal_tx TEXT,body TEXT NOT NULL,
    UNIQUE(chain,funding_tx),UNIQUE(chain,agreement_id),UNIQUE(chain,terminal_tx))`);
  indexOpenBullOrders(sql);
  const receipt = { transaction_hash: digest(100001), agreement_id: "1", kind: "release",
    amount_micro: "5000", recipient: "0xabc" };
  const body = {
    terms: { order_id: "done", chain: "base", seller_installation: "seller" },
    funding_tx: digest(1), lock: { agreement_id: "1", transaction_hash: digest(1) },
    terminal: receipt, settlement_check: "confirmed", status: "released_unreviewed",
    observed_settlement: { review_chronology: "unproven", receipt },
  };
  sql.exec("INSERT INTO bull_funded_orders VALUES(?,?,?,?,?,?)",
    "done", "base", digest(1), "1", receipt.transaction_hash, JSON.stringify(body));
  sql.exec(`CREATE TABLE bull_x402_nonce_journal(
    nonce TEXT PRIMARY KEY, funding_tx TEXT UNIQUE, agreement_id TEXT UNIQUE)`);
  indexOpenBullOrders(sql);

  // Healthy observed receipt: the slot is free, as before.
  assert.equal(bullOrderCapacityHeld(sql, "done"), false);
  assert.equal(activeBullOrders(sql, "seller"), 0);

  // An observed receipt naming a different transaction than the pinned
  // terminal receipt is unverifiable and must hold the slot.
  const diverged = { ...body, observed_settlement: { review_chronology: "unproven",
    receipt: { ...receipt, transaction_hash: digest(200002) } } };
  sql.exec("UPDATE bull_funded_orders SET body=? WHERE order_id='done'", JSON.stringify(diverged));
  assert.equal(bullOrderCapacityHeld(sql, "done"), true);
  assert.equal(activeBullOrders(sql, "seller"), 1);

  // Same transaction but a different amount/recipient is not the pinned
  // terminal receipt either.
  const altered = { ...body, observed_settlement: { review_chronology: "unproven",
    receipt: { ...receipt, amount_micro: "9000", recipient: "0xdef" } } };
  sql.exec("UPDATE bull_funded_orders SET body=? WHERE order_id='done'", JSON.stringify(altered));
  assert.equal(bullOrderCapacityHeld(sql, "done"), true);
  assert.equal(activeBullOrders(sql, "seller"), 1);
});
