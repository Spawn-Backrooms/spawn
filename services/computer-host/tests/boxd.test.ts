import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { CONFORMANCE, machineSpec, type Bench } from "../src/conformance.ts";
import { isFault, type ProviderFault } from "../src/provider.ts";
import { BOXD_CLIENT_OPTIONS, BOXD_SDK } from "../src/providers/boxd.ts";
import { boxdBench } from "../src/testing/boxd-wire.ts";

const installed = await import("@boxd-sh/sdk").then(() => true, () => false);
const skip = !installed && !process.env["CI"] ? "Boxd SDK not installed (npm ci)" : false;
const op = () => "op_" + randomBytes(12).toString("hex");
const fault = (f: ProviderFault) => (error: unknown) => isFault(error, f);
async function fixture(t: TestContext, disk = false) {
  const dir = disk ? await mkdtemp(join(tmpdir(), "boxd-check-")) : undefined;
  const bench = await boxdBench(dir ? join(dir, "journal.db") : undefined);
  t.after(async () => {
    await bench.close();
    if (dir) await rm(dir, { recursive: true });
  });
  return bench;
}

// Only shared contracts the managed transport can implement today. The guest
// cases verify delegation into the same fixture as the memory suite. Unsupported
// cases stay visible and keep production support disabled.
const blocked = new Set([
  "a lost answer to any change while making one leaves exactly one",
  "a new generation takes the old one's place, with or without its files",
  "a machine that is thrown away comes back with its files and nothing else",
  "a lost answer while replacing one never loses its files",
  "a lost answer while removing one is finished by asking again",
  "a sweep takes only SPAWN's own old strays",
  "files that are gone are said to be, and no empty ones take their place",
  "a sweep never takes the files of a computer whose replacement is unfinished",
  "a sweep takes a second boot disk that nothing uses",
  "a template is kept only if its check passes, and its machine never is",
  "a template counts only after two copies of it were compared",
  "a lost answer while building a template leaves nothing half built",
]);
for (const one of CONFORMANCE) test("boxd wire: " + one.name, { skip: skip || (blocked.has(one.name) && "C26 release blocker") }, async () => {
  const open: Bench[] = [];
  try { await one.run(async () => { const b = await boxdBench(); open.push(b); return b; }); }
  finally { for (const bench of open) await bench.close(); }
});

test("SDK, fixed region, isolated versioned snapshot, deny-all egress and private physical limits", { skip }, async t => {
  const { provider, calls } = await fixture(t);
  assert.deepEqual(await provider.version(), { version: "sdk-" + BOXD_SDK, supported: false });
  assert.equal(BOXD_CLIENT_OPTIONS.maxRetries, 0);
  await provider.ensure(machineSpec(), op());
  const sent = calls.find(c => c.method === "CreateVmFromSnapshot")!;
  assert.equal(sent.region, "fra");
  assert.equal(sent.input.org, "org_test");
  assert.equal(sent.input.version, 7);
  assert.equal(sent.input.snapshot, "snap_test");
  assert.equal(sent.input.isolated, false);
  assert.deepEqual(sent.input.labels, {});
  assert.ok(sent.input.spec.isolated);
  assert.equal(sent.input.spec.labels["spawn.generation"], "1");
  assert.deepEqual(sent.input.spec.egress, ["none"]);
  assert.equal(sent.input.config.network.ssh, false);
  assert.equal(sent.input.config.network.rdp, false);
  assert.deepEqual(sent.input.config.network.proxies, []);
});

test("no SDK requests without qualification, no mutation without a fresh scoped permit", { skip }, async t => {
  const { provider, flags, calls } = await fixture(t);
  flags.qualified = false;
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("refused"));
  assert.equal(calls.length, 0);
  flags.qualified = true;
  flags.allowed = false;
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("refused"));
  assert.ok(!calls.some(c => c.method === "CreateVmFromSnapshot"));
});

test("a host capacity refusal precedes create, start and wake, including implicit resumes", { skip }, async t => {
  const b = await fixture(t, true);
  const sleeper = machineSpec(), stopped = machineSpec(), fresh = machineSpec();
  const original = await b.provider.ensure(sleeper, op());
  await b.provider.ensure(stopped, op());
  await b.provider.sleep(sleeper, op());
  await b.provider.stop(stopped, op());
  const available = b.server.memoryBytes;
  await b.fill();
  const pendingCreate = op(), pendingWake = op();
  const mutations = () => b.calls.filter(c => ["CreateVmFromSnapshot", "StartVm", "WakeVm"].includes(c.method)).length;
  const before = mutations();
  b.flags.allowed = false;
  await assert.rejects(b.provider.wake(sleeper, pendingWake), fault("refused"));
  await assert.rejects(b.provider.ensure(fresh, pendingCreate), fault("refused"));
  b.flags.allowed = true;
  b.server.memoryBytes = Number.NaN;
  await assert.rejects(b.provider.wake(sleeper, pendingWake), fault("refused"));
  await b.fill();
  await assert.rejects(b.provider.wake(sleeper, pendingWake), fault("no_space"));
  await assert.rejects(b.provider.start(stopped, op()), fault("no_space"));
  for (const spec of [sleeper, stopped, fresh])
    await assert.rejects(b.provider.ensure(spec, spec === fresh ? pendingCreate : op()), fault("no_space"));
  assert.equal(mutations(), before);
  const next = b.restart();
  assert.equal((await next.observe(sleeper.computer_id))?.state, "asleep");
  assert.equal((await next.observe(stopped.computer_id))?.state, "stopped");
  assert.equal(await next.observe(fresh.computer_id), null);
  b.server.memoryBytes = available;
  assert.equal((await next.wake(sleeper, pendingWake)).machine, original.machine);
  assert.equal((await next.ensure(fresh, pendingCreate)).state, "running");
  assert.equal(mutations(), before + 2);
});

test("a capacity verdict for a non-allocation never grants or misclassifies a mutation", { skip }, async t => {
  const b = await fixture(t), spec = machineSpec();
  const original = await b.provider.ensure(spec, op());
  b.guard.authorize = () => "no_space";
  await assert.rejects(b.provider.ensure(spec, op()), fault("refused"));
  await assert.rejects(b.provider.sleep(spec, op()), fault("refused"));
  await assert.rejects(b.provider.remove(spec, op()), fault("refused"));
  assert.equal(b.calls.some(c => ["HibernateVm", "DestroyVm"].includes(c.method)), false);
  assert.equal((await b.provider.observe(spec.computer_id))?.machine, original.machine);
});

test("a possibly sent delete without an exact receipt stays fenced across restart", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec(), id = op();
  const original = await b.provider.ensure(spec, op());
  b.flags.loseBefore = "DestroyVm";
  await assert.rejects(b.provider.remove(spec, id), fault("unclear"));
  b.flags.loseBefore = "";
  const next = b.restart();
  await assert.rejects(next.remove(spec, id), fault("unclear"));
  b.guard.recover = async () => "unrelated-machine";
  await assert.rejects(next.remove(spec, id), fault("unclear"));
  await assert.rejects(next.remove(spec, op()), fault("unclear"));
  await assert.rejects(next.ensure(spec, op()), fault("unclear"));
  assert.ok(b.rows.has(original.machine));
  assert.equal(b.calls.filter(c => c.method === "DestroyVm").length, 1);
});

test("a lost create receipt stays fenced across restart and different operation IDs", { skip }, async t => {
  const bench = await fixture(t, true);
  const { provider, flags, calls } = bench, id = op(), spec = machineSpec();
  flags.loseAfter = "CreateVmFromSnapshot";
  await assert.rejects(provider.ensure(spec, id), error => isFault(error, "unclear") && !error.message.includes("private"));
  const next = bench.restart();
  flags.recover = false;
  await assert.rejects(next.ensure(spec, id), fault("unclear"));
  await assert.rejects(next.ensure(spec, op()), fault("unclear"));
  await assert.rejects(next.ensure({ ...spec, boot_disk_bytes: spec.boot_disk_bytes + 1 }, id), fault("refused"));
  flags.recover = true;
  flags.ready = false;
  await assert.rejects(next.ensure(spec, id), fault("unclear"));
  flags.ready = true;
  assert.equal((await next.ensure(spec, id)).state, "running");
  assert.equal(calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
});

test("a possible send with an empty provider list is never retried", { skip }, async t => {
  const { provider, flags, calls } = await fixture(t);
  flags.loseBefore = "CreateVmFromSnapshot";
  const id = op(), spec = machineSpec();
  await assert.rejects(provider.ensure(spec, id), fault("unclear"));
  flags.loseBefore = "";
  await assert.rejects(provider.ensure(spec, id), fault("unclear"));
  await assert.rejects(provider.ensure(spec, op()), fault("unclear"));
  assert.equal(calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
});

test("stop, start, hibernate, wake and delete recover lost responses without a second RPC", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec();
  let provider = b.provider;
  await provider.ensure(spec, op());
  for (const [call, name] of [["stop","StopVm"], ["start","StartVm"], ["sleep","HibernateVm"], ["wake","WakeVm"], ["remove","DestroyVm"]] as const) {
    const id = op();
    b.flags.loseAfter = name;
    await assert.rejects(provider[call](spec, id) as Promise<unknown>, fault("unclear"));
    provider = b.restart();
    if (call === "remove") {
      b.flags.recover = false;
      await assert.rejects(provider.remove(spec, id), fault("unclear"));
      b.flags.recover = true;
    }
    await provider[call](spec, id);
    assert.equal(b.calls.filter(c => c.method === name).length, 1);
  }
  assert.equal(await provider.observe(spec.computer_id), null);
  await assert.rejects(provider.ensure(spec, op()), fault("stale"));
});

test("the original ID is mandatory even if the name, labels and snapshot still match", { skip }, async t => {
  const { provider, rows, calls } = await fixture(t), spec = machineSpec();
  const { machine } = await provider.ensure(spec, op());
  const row = rows.get(machine)!;
  row.vmId = "different";
  await assert.rejects(provider.observe(spec.computer_id), fault("refused"));
  await assert.rejects(provider.stop(spec, op()), fault("refused"));
  assert.equal(calls.filter(c => c.method === "StopVm").length, 0);
});

test("reject changed region, org, size, isolation, inheritance and public ingress", { skip }, async t => {
  const { provider, rows, flags, calls } = await fixture(t), spec = machineSpec();
  const { machine } = await provider.ensure(spec, op());
  const row = rows.get(machine)!;
  for (const patch of [
    { region: "nyc" }, { org: "shared" }, { billingOrgId: "other" }, { vcpu: 4 },
    { isolated: false }, { egressAllow: [] }, { networks: ["other"] },
    { createdSpec: { ...row.createdSpec, agents: ["codex"] } },
    { sourceInfo: { ...row.sourceInfo, version: 9 } }, { sshDisabled: false },
  ]) {
    rows.set(machine, { ...row, ...patch });
    await assert.rejects(provider.observe(spec.computer_id), fault("refused"));
  }
  rows.set(machine, row);
  flags.privateIngress = false;
  await assert.rejects(provider.files.list(spec, "/workspace"), fault("refused"));
  flags.privateIngress = true;
  flags.clean = false;
  await assert.rejects(provider.startCommand(spec, { command_id: "example", cwd: "/workspace", words: ["true"], user: "room" }), fault("refused"));
  assert.equal(calls.some(c => c.method === "Exec"), false);
});

test("partial inventory, unapproved snapshots and excess capacity deny allocation", { skip }, async t => {
  const { provider, flags, snapshot, calls } = await fixture(t);
  flags.vmCountOffset = 1;
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("unclear"));
  flags.vmCountOffset = 0;
  flags.foreign = true;
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("unclear"));
  flags.foreign = false;
  snapshot.storage = "archived";
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("refused"));
  snapshot.storage = "local";
  snapshot.status = "saving";
  await assert.rejects(provider.ensure(machineSpec(), op()), fault("refused"));
  snapshot.status = "ready";
  assert.equal(calls.some(c => c.method === "CreateVmFromSnapshot"), false);
  const fixed = machineSpec();
  await provider.ensure(fixed, op());
  await provider.sleep(fixed, op());
  const jobs = await Promise.allSettled(Array.from({ length: 6 }, () => provider.ensure(machineSpec(), op())));
  assert.equal(jobs.filter(x => x.status === "fulfilled").length, 3);
  assert.ok(jobs.filter(x => x.status === "rejected").every(x => isFault(x.reason, "no_space")));
  assert.equal(calls.filter(c => c.method === "CreateVmFromSnapshot").length, 4);
});

test("the host disables and restores auto-hibernate, and observation cannot wake a sleeping machine", { skip }, async t => {
  const { provider, calls, rows } = await fixture(t), spec = machineSpec();
  const { machine } = await provider.ensure(spec, op());
  await provider.setActivity(spec, op(), "active");
  assert.equal(rows.get(machine)!.autoHibernateTimeoutSecs, 0);
  await provider.setActivity(spec, op(), "idle");
  assert.equal(rows.get(machine)!.autoHibernateTimeoutSecs, 600);
  await provider.sleep(spec, op());
  const n = calls.length;
  assert.equal((await provider.observe(spec.computer_id))?.state, "asleep");
  assert.deepEqual(calls.slice(n).map(c => c.method), ["GetVm"]);
});

test("restore automation contamination survives restart even when GetVm drops the count", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec(), id = op();
  b.flags.paused = 1;
  await assert.rejects(b.provider.ensure(spec, id), fault("refused"));
  b.flags.paused = 0;
  const next = b.restart();
  await assert.rejects(next.ensure(spec, id), fault("refused"));
  await assert.rejects(next.ensure(spec, op()), fault("unclear"));
  assert.equal(b.calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
});

test("ensure resumes only the pinned machine and refuses a replacement with a missing workspace", { skip }, async t => {
  const { provider, calls } = await fixture(t), spec = machineSpec();
  await assert.rejects(provider.ensure({ ...spec, workspace: "keep" }, op()), fault("gone"));
  const first = await provider.ensure(spec, op());
  await provider.sleep(spec, op());
  const resumed = await provider.ensure({ ...spec, workspace: "keep" }, op());
  assert.equal(resumed.machine, first.machine);
  assert.equal(resumed.boot, first.boot);
  await provider.stop(spec, op());
  const restarted = await provider.ensure({ ...spec, workspace: "keep" }, op());
  assert.equal(restarted.machine, first.machine);
  assert.notEqual(restarted.boot, first.boot);
  assert.equal(calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
});
