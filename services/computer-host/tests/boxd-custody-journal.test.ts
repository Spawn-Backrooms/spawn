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

test("a physical scratch disk cannot be fenced under two computers or reused after deletion", () => {
  const { db, journal, pending } = fixture();
  try {
    const a = pending("one", "own1"), b = pending("two", "own2");
    journal.received(a, "create", "effect", "vm1");
    journal.bind(a, "vm1");
    journal.confirm(a, false, null);
    journal.received(b, "create", "effect", "vm2");
    journal.bind(b, "vm2");
    journal.confirm(b, false, null);
    const reopened = new BoxdJournal(db);
    assert.equal(journal.fenceOrphan(a, "scratch", "orphan1", "digest1"), true);
    assert.equal(reopened.fenceOrphan(b, "scratch", "orphan2", "digest2"), false);
    assert.equal(reopened.effect("orphan2", "orphan", "digest2"), undefined);
    assert.equal(reopened.orphanFenced("scratch"), true);
    assert.throws(() => reopened.completeOrphan(b, "scratch", "orphan1", "digest1"), fault("refused"));
    assert.equal(reopened.completeOrphan(a, "scratch", "orphan1", "digest1"), true);
    assert.equal(reopened.completeOrphan(a, "scratch", "orphan1", "digest1"), false);
    assert.equal(journal.fenceOrphan(b, "scratch", "orphan3", "digest3"), false);
    assert.equal(reopened.fenceOrphan(b, "another-scratch", "orphan4", "digest4"), true);
  } finally { db.close(); }
});

test("old orphan sends without physical custody block new sends until exact original reconciliation", () => {
  const { db, journal, pending } = fixture();
  try {
    const a = pending("one", "own1"), b = pending("two", "own2");
    journal.received(a, "create", "effect", "vm1");
    journal.bind(a, "vm1");
    journal.confirm(a, false, null);
    journal.received(b, "create", "effect", "vm2");
    journal.bind(b, "vm2");
    journal.confirm(b, false, null);
    // A prior journal recorded only an opaque op/digest, not a physical ID.
    db.prepare("INSERT INTO boxd_effect VALUES(?, 'orphan', ?, NULL)").run("old", "digest");
    db.prepare("INSERT INTO boxd_effect VALUES(?, 'orphan', ?, ?)").run("old-done", "digest-done", "old-disk");
    const reopened = new BoxdJournal(db);
    assert.equal(reopened.fenceOrphan(b, "scratch", "new", "new-digest"), false);
    assert.equal(reopened.orphanFenced("old-disk"), true);
    assert.equal(reopened.completeOrphan(a, "scratch", "old", "digest"), true);
    assert.equal(reopened.fenceOrphan(b, "scratch", "new", "new-digest"), false);
    assert.equal(reopened.fenceOrphan(b, "old-disk", "new2", "new-digest2"), false);
    assert.equal(reopened.fenceOrphan(b, "other", "new3", "new-digest3"), true);
  } finally { db.close(); }
});

test("opaque legacy fences reject fresh claims and pending unsent workspace effects atomically", () => {
  const { db, journal, pending } = fixture();
  const newWorkspace = (computer: string, op: string) => {
    const row: Binding = { computer, generation: 1, pin: "policy", machine: null, original: op, last: op, removed: 0 };
    const spec: NonNullable<Transition["spec"]> = {
      computer_id: computer, generation: 1, image: "fixture", size: "small", workspace: "empty",
      boot_disk_bytes: 1, workspace_bytes: 1, toolset: { id: "base", version: 1, digest: "sha256:" + "a".repeat(64) },
    };
    const plan: Transition = { op, digest: "request", action: "ensure", prior: null, spec, snapshot: null };
    return { row, plan };
  };
  try {
    const old = pending("old", "oldowner");
    journal.received(old, "create", "effect", "vm1");
    journal.bind(old, "vm1");
    journal.confirm(old, false, null);
    const claimed = newWorkspace("first", "first-op");
    journal.claim(claimed.row, undefined, claimed.plan.digest, undefined, claimed.plan);
    // Migration encountered an opaque pending send after the plan was claimed,
    // but before the first new provider send fence.
    db.prepare("INSERT INTO boxd_effect VALUES(?, 'orphan', ?, NULL)").run("old-orphan", "old-digest");
    const fresh = newWorkspace("second", "second-op");
    assert.throws(() => journal.claim(fresh.row, undefined, fresh.plan.digest, undefined, fresh.plan), fault("unclear"));
    assert.equal(journal.binding(fresh.row.computer), undefined);
    assert.throws(() => journal.sending(claimed.row, "disk", "disk-effect"), fault("unclear"));
    assert.equal(journal.effect(claimed.row.last, "disk", "disk-effect"), undefined);
    assert.equal(journal.completeOrphan(old, "scratch", "old-orphan", "old-digest"), true);
    journal.sending(claimed.row, "disk", "disk-effect");
    assert.equal(journal.effect(claimed.row.last, "disk", "disk-effect"), null);
    journal.claim(fresh.row, undefined, fresh.plan.digest, undefined, fresh.plan);
    assert.equal(journal.binding(fresh.row.computer)?.last, fresh.row.last);
  } finally { db.close(); }
});

test("an explicitly retained workspace does not become fresh adoption during migration", () => {
  const { db, journal, pending } = fixture();
  try {
    const old = pending("one", "old-op");
    const toolset = { id: "base", version: 1, digest: "sha256:" + "a".repeat(64) };
    const snapshot = { id: "snap", name: "clean", version: 1 };
    journal.received(old, "create", "effect", "vm1");
    journal.bind(old, "vm1");
    journal.confirm(old, false, { disk: "workspace1", name: "workspace", since: 1, snapshot, size: "small", toolset });
    const prior = journal.binding(old.computer)!;
    const next: Binding = { ...prior, generation: 2, machine: null, original: "next-op", last: "next-op" };
    const plan: Transition = { op: next.last, digest: "replace", action: "ensure", prior, snapshot,
      spec: { computer_id: next.computer, generation: next.generation, image: "fixture", toolset,
        boot_disk_bytes: 1, workspace_bytes: 1, workspace: "keep", size: "small" } };
    db.prepare("INSERT INTO boxd_effect VALUES(?, 'orphan', ?, NULL)").run("old-orphan", "old-digest");
    journal.claim(next, prior, plan.digest, undefined, plan);
    journal.sending(next, "detach", "detach-effect");
    assert.equal(journal.residence(old.computer)?.disk, "workspace1");
    assert.equal(journal.effect(next.last, "detach", "detach-effect"), null);
  } finally { db.close(); }
});
