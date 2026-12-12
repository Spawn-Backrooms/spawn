import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { BullProviderRateGate } from "../src/external-work/bull-provider-rate.ts";

function fixture() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec: (query, ...params) => {
      const statement = db.prepare(query);
      return /^\s*(select|pragma)\b/i.test(query) ? { toArray: () => statement.all(...params) } : statement.run(...params);
    },
  };
  const tx = (run) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  return { db, gate: new BullProviderRateGate({ sql, tx }) };
}

test("corrupt stored next_at fails closed in reserve and throttle", () => {
  const { db, gate } = fixture();
  gate.reserve("planner", 1_000_000);
  db.prepare("UPDATE bull_provider_rate SET next_at = 'corrupt' WHERE bucket = 'planner'").run();
  assert.throws(() => gate.reserve("planner", 1_000_000), /Corrupt Bull provider rate row/);
  assert.throws(() => gate.throttle("planner", 1_000_000, "30"), /Corrupt Bull provider rate row/);
});
