import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { machineSpec } from "../src/conformance.ts";
import { isFault, templateMachines } from "../src/provider.ts";
import { boxdBench } from "../src/testing/boxd-wire.ts";

const installed = await import("@boxd-sh/sdk").then(() => true, () => false);
const skip = !installed && !process.env["CI"] ? "Boxd SDK not installed (npm ci)" : false;
const op = () => "op_" + randomBytes(12).toString("hex");
const trial = { prepare: async () => {}, compare: async () => {} };
const refused = (error: unknown) => isFault(error, "refused");
const unclear = (error: unknown) => isFault(error, "unclear");
const spec = () => {
  const { image, toolset, size, boot_disk_bytes } = machineSpec();
  return { image, size, boot_disk_bytes, toolset: { ...toolset, digest: "sha256:" + randomBytes(32).toString("hex") } };
};

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "boxd-templates-"));
  const bench = await boxdBench(join(dir, "journal.db"));
  t.after(async () => {
    await bench.close();
    await rm(dir, { recursive: true });
  });
  return bench;
}

test("templates require a separate grant and an isolated builder", { skip }, async t => {
  const b = await fixture(t), s = spec();
  const grant = b.guard.templates;
  b.guard.templates = undefined;
  await assert.rejects(b.provider.buildTemplate(s, op(), trial), refused);
  b.guard.templates = grant;
  await assert.rejects(b.provider.ensure(machineSpec({ ...templateMachines(b.pin.toolset)[0] }), op()), refused);
  await assert.rejects(b.provider.ensure(machineSpec({ toolset: s.toolset }), op()), refused);
  assert.equal(b.calls.filter(c => c.method === "CreateVmFromSnapshot").length, 0);
  await assert.rejects(b.provider.buildTemplate(s, op(), {
    ...trial,
    prepare: async target => {
      await b.provider.files.write(target, "/workspace/untrusted", (async function* () { yield Buffer.from("tenant"); })());
    },
  }), refused);
  assert.equal(b.calls.filter(c => c.method === "CreateSnapshot").length, 0);
  assert.equal(b.rows.size, 0);
});

test("only the verified snapshot is used, and a stale removal cannot delete its replacement", { skip }, async t => {
  const b = await fixture(t), s = spec(), del = op();
  await Promise.all([b.provider.buildTemplate(s, op(), trial), b.provider.buildTemplate(s, op(), trial)]);
  assert.equal(b.calls.filter(c => c.method === "CreateSnapshot").length, 1);
  const restores = b.calls.filter(c => c.method === "CreateVmFromSnapshot");
  assert.deepEqual(restores.map(r => r.input.version), [7, 1, 1]);
  const id = restores[1]!.input.snapshot;
  assert.notEqual(id, b.pin.snapshot.id);
  assert.equal(restores[2]!.input.snapshot, id);
  const next = b.restart();
  assert.equal((await next.template(s.toolset))?.ready, true);
  await next.removeTemplate(s.toolset, del);
  assert.equal(b.calls.find(c => c.method === "DeleteSnapshot")!.input.name, id);
  await next.buildTemplate(s, op(), trial);
  await next.removeTemplate(s.toolset, del);
  assert.equal((await next.template(s.toolset))?.ready, true);
  assert.equal(await next.tidyTemplates([s.toolset]), 0);
  assert.equal(await next.tidyTemplates([]), 1);
  assert.equal(await next.template(s.toolset), null);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 2);
});

test("a lost save stays hidden and fenced until the original receipt is available", { skip }, async t => {
  const b = await fixture(t), s = spec();
  b.flags.recover = false;
  b.flags.loseAfter = "CreateSnapshot";
  await assert.rejects(b.provider.buildTemplate(s, op(), trial), unclear);
  b.flags.loseAfter = "";
  const next = b.restart();
  await assert.rejects(next.buildTemplate(s, op(), trial), unclear);
  assert.equal(await next.template(s.toolset), null);
  assert.equal(b.calls.filter(c => c.method === "CreateSnapshot").length, 1);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 0);
  b.flags.recover = true;
  await next.buildTemplate(s, op(), trial);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 1);
  assert.equal((await next.template(s.toolset))?.ready, true);
  assert.equal(b.rows.size, 0);
});

test("snapshot deletion needs a receipt across restart, even when inventory looks empty", { skip }, async t => {
  const b = await fixture(t), s = spec(), del = op();
  await b.provider.buildTemplate(s, op(), trial);
  b.flags.recover = false;
  b.flags.loseAfter = "DeleteSnapshot";
  await assert.rejects(b.provider.removeTemplate(s.toolset, del), unclear);
  b.flags.loseAfter = "";
  const next = b.restart();
  await assert.rejects(next.removeTemplate(s.toolset, del), unclear);
  assert.equal(await next.template(s.toolset), null);
  b.flags.recover = true;
  await next.removeTemplate(s.toolset, del);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 1);
});

test("an unknown send cannot be replayed on an unrelated never-sent receipt", { skip }, async t => {
  const b = await fixture(t), s = spec();
  b.flags.loseBefore = "CreateSnapshot";
  await assert.rejects(b.provider.buildTemplate(s, op(), trial), unclear);
  b.flags.loseBefore = "";
  b.guard.templates!.recover = async () => ({ digest: "sha256:" + "0".repeat(64), result: "unsent" });
  const next = b.restart();
  await assert.rejects(next.buildTemplate(s, op(), trial), unclear);
  assert.equal(await next.template(s.toolset), null);
  assert.equal(b.calls.filter(c => c.method === "CreateSnapshot").length, 1);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 0);
});

test("only an original never-sent proof permits a second delete of the pinned snapshot", { skip }, async t => {
  const b = await fixture(t), s = spec(), del = op();
  await b.provider.buildTemplate(s, op(), trial);
  const lost = b.loseAnswer(1, "before");
  await assert.rejects(b.provider.removeTemplate(s.toolset, del), unclear);
  assert.equal(lost(), true);
  await b.restart().removeTemplate(s.toolset, del);
  const deletes = b.calls.filter(c => c.method === "DeleteSnapshot");
  assert.equal(deletes.length, 2);
  assert.equal(deletes[0]!.input.name, deletes[1]!.input.name);
  assert.notEqual(deletes[0]!.input.name, b.pin.snapshot.id);
});

test("an unexpected new version prevents deleting a snapshot by its original name", { skip }, async t => {
  const b = await fixture(t), s = spec();
  await b.provider.buildTemplate(s, op(), trial);
  const id = b.calls.filter(c => c.method === "CreateVmFromSnapshot")[1]!.input.snapshot;
  b.templates.lookup(id)!.version++;
  await assert.rejects(b.provider.template(s.toolset), refused);
  await assert.rejects(b.provider.removeTemplate(s.toolset, op()), refused);
  assert.equal(b.calls.filter(c => c.method === "DeleteSnapshot").length, 0);
});
