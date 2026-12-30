import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { BoxdJournal, type Binding, type Transition } from "../src/providers/boxd-journal.ts";
import { isFault } from "../src/provider.ts";

const fault = (name: "refused" | "unclear") => (error: unknown) => isFault(error, name);
function fixture() {
  const db = new DatabaseSync(":memory:");
  const journal = new BoxdJournal(db);
  const effect = (op: string) => db.prepare("SELECT result FROM boxd_effect WHERE op=? AND step='create'").get(op)?.result;
  const pending = (computer: string, op: string) => {
    const row: Binding = { computer, generation: 1, pin: "policy", machine: null, original: op, last: op, removed: 0 };
    const plan: Transition = { op, digest: "request", action: "ensure", prior: null, spec: null, snapshot: null };
    journal.claim(row, undefined, plan.digest, undefined, plan);
    journal.sending(row, "create", "effect");
    return row;
  };
  return { db, journal, effect, pending };
}

test("quarantine keeps the original machine and create receipt fenced together", () => {
  const { db, journal, effect, pending } = fixture();
  try {
    const row = pending("one", "op1");
    journal.quarantineCreate(row, "vm1");
    const reopened = new BoxdJournal(db);
    assert.equal(reopened.binding(row.computer)?.machine, "vm1");
    assert.equal(effect(row.last), "vm1");
    assert.throws(() => reopened.check(row.computer, row.last, "request"), fault("refused"));
    assert.throws(() => reopened.check(row.computer, "other", "request"), fault("unclear"));
  } finally { db.close(); }
});

test("quarantine records but does not claim an ID already held by another computer", () => {
  const { db, journal, effect, pending } = fixture();
  try {
    const one = pending("one", "op1");
    journal.received(one, "create", "effect", "vm1");
    journal.bind(one, "vm1");
    journal.confirm(one, false);
    const two = pending("two", "op2");
    journal.quarantineCreate(two, "vm1");
    assert.equal(journal.binding(one.computer)?.machine, "vm1");
    assert.equal(journal.binding(two.computer)?.machine, null);
    assert.equal(effect(two.last), "vm1");
    assert.throws(() => journal.check(two.computer, two.last, "request"), fault("refused"));
  } finally { db.close(); }
});

test("a contamination response without a valid machine identity remains fenced but not received", () => {
  const { db, journal, effect, pending } = fixture();
  try {
    const row = pending("one", "op1");
    journal.quarantineCreate(row, null);
    assert.equal(journal.binding(row.computer)?.machine, null);
    assert.equal(effect(row.last), null);
    assert.throws(() => journal.check(row.computer, row.last, "request"), fault("refused"));
  } finally { db.close(); }
});
