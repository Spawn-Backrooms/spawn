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

for (const one of CONFORMANCE) test("boxd wire: " + one.name, { skip }, async () => {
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
  assert.deepEqual(calls.slice(n).map(c => c.method), ["ListDisks", "GetVm"]);
});

test("restore automation contamination survives restart even when GetVm drops the count", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec(), id = op();
  b.flags.paused = 1;
  await assert.rejects(b.provider.ensure(spec, id), fault("refused"));
  const [machine] = b.rows.keys();
  assert.ok(machine);
  assert.deepEqual(b.createCustody(spec.computer_id, id), { machine, state: -1, receipt: machine });
  b.flags.paused = 0;
  const next = b.restart();
  assert.deepEqual(b.createCustody(spec.computer_id, id), { machine, state: -1, receipt: machine });
  await assert.rejects(next.ensure(spec, id), fault("refused"));
  await assert.rejects(next.ensure(spec, op()), fault("unclear"));
  await assert.rejects(next.observe(spec.computer_id), fault("unclear"));
  await assert.rejects(next.files.list(spec, "/workspace"), fault("unclear"));
  assert.equal(b.calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
  assert.equal(b.calls.some(c => ["AttachDisk", "ResizeVm", "DestroyVm"].includes(c.method)), false);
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

test("a retained disk never reaches a replacement before its isolation proof", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec();
  await b.provider.ensure(spec, op());
  await b.provider.files.write(spec, "/workspace/private", Buffer.from("tenant"));
  await b.provider.discard(spec, op());
  const n = b.calls.length, retry = op();
  b.flags.privateIngress = false;
  await assert.rejects(b.provider.ensure(spec, retry), fault("refused"));
  assert.equal(b.calls.slice(n).some(c => c.method === "AttachDisk"), false);
  assert.equal([...b.disks.values()][0]!.attachments.length, 0);
  b.flags.privateIngress = true;
  const next = b.restart();
  await next.ensure(spec, retry);
  assert.equal(Buffer.from(await next.files.read(spec, "/workspace/private", 0, 10)).toString(), "tenant");
});

test("retry before an unsent allocation rechecks the physical reservation", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec(), id = op();
  const lost = b.loseAnswer(1, "before");
  await assert.rejects(b.provider.ensure(spec, id), fault("unreachable"));
  assert.equal(lost(), true);
  const available = b.server.memoryBytes;
  await b.fill();
  const next = b.restart();
  await assert.rejects(next.ensure(spec, id), fault("no_space"));
  assert.equal(b.calls.some(c => c.method === "CreateVmFromSnapshot"), false);
  b.server.memoryBytes = available;
  await next.ensure(spec, id);
  assert.equal(b.calls.filter(c => c.method === "CreateVmFromSnapshot").length, 1);
});

test("replacement recovery rejects an operation ID used by another machine", { skip }, async t => {
  const b = await fixture(t, true), a = machineSpec(), other = machineSpec(), otherOp = op();
  await b.provider.ensure(a, op());
  await b.provider.ensure(other, otherOp);
  const replace = { ...a, generation: 2, workspace: "keep" as const }, original = op();
  b.flags.loseAfter = "DetachDisk";
  await assert.rejects(b.provider.ensure(replace, original), fault("unclear"));
  b.flags.loseAfter = "";
  const next = b.restart();
  await assert.rejects(next.ensure(replace, otherOp), fault("refused"));
  assert.equal((await next.ensure(replace, original)).generation, 2);
  assert.equal(b.calls.filter(c => c.method === "DetachDisk").length, 1);
});

test("sweep recovers only its own original and never repeats destruction", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec();
  await b.provider.ensure(spec, op());
  b.pass(120_000);
  b.flags.loseAfter = "DestroyVm";
  await assert.rejects(b.provider.sweep(() => null, 60_000), fault("unclear"));
  b.flags.loseAfter = "";
  const next = b.restart();
  assert.equal(await next.sweep(() => "all", 60_000), 0);
  assert.equal(b.disks.size, 1);
  assert.equal(await next.sweep(() => null, 60_000), 1);
  assert.equal(b.disks.size, 0);
  assert.equal(b.calls.filter(c => c.method === "DestroyVm").length, 1);
});

test("orphan delete reconciles only an exact receipt without retrying destruction", { skip }, async t => {
  const b = await fixture(t, true), spec = machineSpec();
  await b.provider.ensure(spec, op());
  await b.spareBootDisk(spec.computer_id);
  const orphan = b.orphanBoots[0]!.id;
  b.pass(120_000);
  const keep = () => spec.generation;
  b.flags.loseAfter = "DestroyDisk";
  await assert.rejects(b.provider.sweep(keep, 60_000), fault("unclear"));
  assert.equal(b.disks.has(orphan), false);
  b.flags.loseAfter = "";
  const next = b.restart(), recover = b.guard.recover;
  b.flags.recover = false;
  await assert.rejects(next.sweep(keep, 60_000), fault("unclear"));
  b.flags.recover = true;
  b.guard.recover = async () => "other-disk";
  await assert.rejects(next.sweep(keep, 60_000), fault("unclear"));
  b.guard.recover = recover;
  assert.equal(await next.sweep(keep, 60_000), 1);
  assert.equal(await next.sweep(keep, 60_000), 0);
  assert.equal(b.calls.filter(c => c.method === "DestroyDisk").length, 1);
  assert.equal(b.disks.size, 1);
});

test("a second computer cannot send another delete for a fenced physical scratch disk", { skip }, async t => {
  const b = await fixture(t, true), a = machineSpec(), other = machineSpec();
  await b.provider.ensure(a, op());
  await b.provider.ensure(other, op());
  await b.spareBootDisk(a.computer_id);
  const first = { ...b.orphanBoots[0]! };
  const rival = { ...first, computer_id: other.computer_id, generation: other.generation };
  b.pass(120_000);
  const keep = () => a.generation;
  b.flags.loseBefore = "DestroyDisk";
  await assert.rejects(b.provider.sweep(keep, 60_000), fault("unclear"));
  b.flags.loseBefore = "";
  b.orphanBoots.splice(0, 1, rival);
  const next = b.restart();
  assert.equal(await next.sweep(keep, 60_000), 0);
  assert.equal(b.disks.has(first.id), true);
  assert.equal(b.calls.filter(c => c.method === "DestroyDisk").length, 1);
  b.orphanBoots.splice(0, 1, first);
  await assert.rejects(next.sweep(keep, 60_000), fault("unclear"));
  assert.equal(b.calls.filter(c => c.method === "DestroyDisk").length, 1);
});

test("opaque legacy delete gates new workspace admission but not existing verified workspace", { skip }, async t => {
  const b = await fixture(t, true), own = machineSpec(), fresh = machineSpec(), freshOp = op();
  const original = await b.provider.ensure(own, op());
  await b.spareBootDisk(own.computer_id);
  b.pass(120_000);
  b.flags.loseAfter = "DestroyDisk";
  const keeping = () => own.generation;
  await assert.rejects(b.provider.sweep(keeping, 60_000), fault("unclear"));
  b.flags.loseAfter = "";
  b.legacyOrphanJournal();
  // A provider that returns the old physical identity must not get as far as
  // an allocation or attachment while the original send is opaque.
  b.flags.reuseDiskId = b.orphanBoots[0]!.id;
  const next = b.restart(), allocations = () => b.calls.filter(c => ["CreateDisk", "CreateVmFromSnapshot", "AttachDisk"].includes(c.method)).length;
  const before = allocations();
  assert.equal((await next.observe(own.computer_id))?.machine, original.machine);
  assert.equal((await next.ensure(own, op())).machine, original.machine);
  await assert.rejects(next.ensure(fresh, freshOp), fault("unclear"));
  assert.equal(await next.observe(fresh.computer_id), null);
  assert.equal(allocations(), before);
  b.flags.reuseDiskId = "";
  assert.equal(await next.sweep(keeping, 60_000), 1);
  assert.equal((await next.ensure(fresh, freshOp)).state, "running");
  assert.equal(allocations(), before + 3);
});

for (const transition of ["remove", "discard", "replace"] as const) {
  test("opaque original orphan receipt can reconcile after " + transition + " without a fresh delete", { skip }, async t => {
    const b = await fixture(t, true), own = machineSpec(), fresh = machineSpec(), freshOp = op();
    await b.provider.ensure(own, op());
    await b.spareBootDisk(own.computer_id);
    await b.spareBootDisk(own.computer_id);
    const [orphan, untouched] = b.orphanBoots;
    b.pass(120_000);
    b.flags.loseAfter = "DestroyDisk";
    await assert.rejects(b.provider.sweep(() => own.generation, 60_000), fault("unclear"));
    assert.equal(b.disks.has(orphan!.id), false);
    assert.equal(b.disks.has(untouched!.id), true);
    b.flags.loseAfter = "";
    b.legacyOrphanJournal();
    if (transition === "replace") {
      await b.provider.ensure({ ...own, generation: own.generation + 1, workspace: "keep" }, op());
    } else {
      await b.provider[transition](own, op());
    }
    const next = b.restart(), keep = (computer: string) =>
      computer === own.computer_id && transition === "replace" ? own.generation + 1 : "all" as const;
    const originalDeletes = () => b.calls.filter(c => c.method === "DestroyDisk" && c.input.diskId === orphan!.id).length;
    const unrelatedDeletes = () => b.calls.filter(c => c.method === "DestroyDisk" && c.input.diskId === untouched!.id).length;
    const allocations = () => b.calls.filter(c => ["CreateDisk", "CreateVmFromSnapshot", "AttachDisk"].includes(c.method)).length;
    const before = allocations();
    await assert.rejects(next.ensure(fresh, freshOp), fault("unclear"));
    assert.equal(allocations(), before);
    // Missing/foreign receipts cannot release the admission fence.
    b.flags.recover = false;
    await assert.rejects(next.sweep(keep, 60_000), fault("unclear"));
    b.flags.recover = true;
    const recover = b.guard.recover;
    b.guard.recover = async () => untouched!.id;
    await assert.rejects(next.sweep(keep, 60_000), fault("unclear"));
    b.guard.recover = recover;
    await assert.rejects(next.ensure(fresh, freshOp), fault("unclear"));
    assert.equal(allocations(), before);
    assert.equal(await next.sweep(keep, 60_000), 1);
    assert.equal(await next.sweep(keep, 60_000), 0);
    assert.equal(originalDeletes(), 1);
    assert.equal(unrelatedDeletes(), 0);
    assert.equal(b.disks.has(untouched!.id), true);
    assert.equal((await next.ensure(fresh, freshOp)).state, "running");
    assert.equal(allocations(), before + 3);
  });
}

test("wrong disk, wrong mount and incomplete metadata cannot expose guest files", { skip }, async t => {
  const b = await fixture(t), a = machineSpec(), other = machineSpec();
  const first = await b.provider.ensure(a, op());
  const second = await b.provider.ensure(other, op());
  const own = [...b.disks.values()].find(d => d.attachments[0]?.vmId === first.machine)!;
  const original = structuredClone(own.attachments);
  for (const patch of [{vmId: second.machine}, {mountMode: "ro"}, {mountPath: "/root"}]) {
    own.attachments = [{...original[0], ...patch}];
    await assert.rejects(b.provider.files.list(a, "/workspace"), fault("refused"));
  }
  own.attachments = original;
  b.disks.delete(own.diskId);
  await assert.rejects(b.provider.hasWorkspace(a.computer_id), fault("unclear"));
  await assert.rejects(b.provider.remove(a, op()), fault("unclear"));
  assert.equal(b.rows.size, 2);
});

test("discard retains a detached workspace through a real journal reopen", { skip }, async t => {
  const b = await fixture(t, true), s = machineSpec();
  const first = await b.provider.ensure(s, op());
  await b.provider.files.write(s,"/workspace/persist",Buffer.from("original"));
  const disk = [...b.disks.keys()][0]!;
  await b.provider.discard(s,op());
  const host = b.restart();
  assert.equal(await host.hasWorkspace(s.computer_id), true);
  assert.equal(await host.observe(s.computer_id), null);
  assert.deepEqual(b.disks.get(disk)!.attachments, []);
  const resumed = await host.ensure(s,op());
  assert.notEqual(resumed.machine,first.machine);
  assert.equal(b.disks.get(disk)!.attachments[0].vmId,resumed.machine);
  assert.equal(Buffer.from(await host.files.read(s,"/workspace/persist",0,20)).toString(),"original");
  assert.equal(b.calls.filter(c=>c.method==="CreateDisk").length,1);
});

test("a timed-out disk allocation stays fenced without an independent original", { skip }, async t => {
  const b = await fixture(t, true), s = machineSpec(), id = op();
  b.flags.loseAfter = "CreateDisk";
  await assert.rejects(b.provider.ensure(s,id),fault("unclear"));
  b.flags.loseAfter = "";
  const host = b.restart();
  b.flags.recover = false;
  await assert.rejects(host.ensure(s,id),fault("unclear"));
  await assert.rejects(host.ensure(s,op()),fault("unclear"));
  assert.equal(b.rows.size,0);
  b.flags.recover = true;
  await host.ensure(s,id);
  assert.equal(b.calls.filter(c=>c.method==="CreateDisk").length,1);
});
