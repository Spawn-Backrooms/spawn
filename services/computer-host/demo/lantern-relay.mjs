// Nineteen rooms' computers on one small virtax server, and one real job that goes through two of them.
//
// COINOP-40 tests the lantern's checkpoint code and finds that it loses people's places. Its whole
// running computer is captured as a virtax point, and a copy starts as LATCH-03's helper: same memory,
// same program, same count. The fix is tested there, goes back as a patch, and passes in COINOP-40 too.
//
//   VIRTAX_API=… VIRTAX_API_KEY=… node lantern-relay.mjs --luau <the runner built from ./luau> --out <folder>
//
// It makes things of its own, with a label, and takes them away. Everything it measures is in <out>/relay.jsonl.
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connect } from "virtax";

const { values: o } = parseArgs({ options: { luau: { type: "string" }, out: { type: "string", default: "relay" }, mib: { type: "string", default: "512" }, rounds: { type: "string", default: "10" }, image: { type: "string", default: "docker.io/library/node:24.24.0-trixie" } } });
const here = dirname(fileURLToPath(import.meta.url)), run = randomBytes(6).toString("hex"), LABEL = "spawn.relay", began = performance.now(), MIB = 1024 ** 2;
mkdirSync(o.out, { recursive: true }); const file = join(o.out, "relay.jsonl"); writeFileSync(file, "");
const since = () => Math.round(performance.now() - began), limit = (seconds) => AbortSignal.timeout(seconds * 1000);
function say(what, more = {}, quiet = false) { const line = JSON.stringify({ ms: since(), what, ...more }); appendFileSync(file, line + "\n"); if (!quiet) console.log(line); }
const timed = async (work) => { const from = performance.now(), value = await work(); return [value, Math.round((performance.now() - from) * 10) / 10]; };
function must(fine, words) { if (!fine) throw new Error(words); }
const middle = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)], range = (all) => ({ n: all.length, median: middle(all), least: Math.min(...all), most: Math.max(...all) });

// The specialist rooms of the film, each with one computer.
const ROOMS = ["MOTH-07", "TURNAROUND-12", "CHIMERA-00", "LIVERY-83", "VESPER-04", "CHAR-67", "NIGHTSHIFT-22", "COINOP-40", "LATCH-03", "SCENESHOP-44", "SIDECANON-45", "FOURTRACK-17", "SPLICE-01", "CLIPS-00", "THUMBPRINT-81", "GRAVITY-01", "INDEX-09", "M4J0RD0M0-07", "ANITA-01"];
// Every room holds 32 MiB that is only in its memory, and counts four times a second.
const KEEPER = `const { randomBytes, createHash } = require("node:crypto"), { writeFileSync, renameSync } = require("node:fs");
const held = randomBytes(32 << 20); let count = 0;
setInterval(() => { count++; writeFileSync("/run/keeper.new", count + " " + process.pid + " " + createHash("sha256").update(held).digest("hex").slice(0, 16)); renameSync("/run/keeper.new", "/run/keeper"); }, 250);`;

const client = await connect(), labels = (part) => ({ name: `relay-${part}-${run}`.toLowerCase(), labels: { [LABEL]: run } });
const sh = async (machine, words, seconds = 120) => { const { code, output, errors } = await client.machine.exec(machine, ["sh", "-c", words], { user: "root", signal: limit(seconds) }); return { code, out: Buffer.from(output).toString(), err: Buffer.from(errors).toString() }; };
const keeper = async (machine) => { const { out } = await sh(machine, "cat /run/keeper /proc/sys/kernel/random/boot_id"); const [, count, pid, memory, boot] = /^(\d+) (\d+) (\w+)([\w-]{36})/.exec(out.replace("\n", "")) ?? []; return { count: Number(count), pid: Number(pid), memory, boot: boot && createHash("sha256").update(boot).digest("hex").slice(0, 12) }; };
const available = () => Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1024;
const names = new Map(); let sampling = true;
/** The phase of every computer and the memory they and the server hold, four times a second. */
async function sample() {
  while (sampling) {
    const from = performance.now();
    try {
      const [machines, nodes] = await Promise.all([client.machine.list(), client.node.list()]), phases = {}, worker = nodes.find((one) => one.kind === "worker");
      for (const one of machines) if (names.has(one.id)) phases[names.get(one.id)] = one.phase;
      const awake = Object.keys(phases).filter((name) => phases[name] === "running");
      say("sample", { awake: awake.length, asleep: Object.values(phases).filter((one) => one === "hibernated").length, awake_mib: awake.length * Number(o.mib), phases, in_use_mib: worker?.memoryInUse && Math.round(worker.memoryInUse / MIB), given_mib: worker?.memoryGiven && Math.round(worker.memoryGiven / MIB), host_available_mib: Math.round(available()), pool_free_mib: worker?.poolFree && Math.round(worker.poolFree / MIB) }, true);
    } catch (error) { say("sample missed", { why: String(error.message).slice(0, 80) }, true); }
    await new Promise((done) => setTimeout(done, Math.max(20, 250 - (performance.now() - from))));
  }
}
async function takeAway() {
  const ours = (one) => one.labels?.[LABEL] === run, tries = async (act) => { for (let n = 0; ; n++) { try { return await act(); } catch (error) { if (n > 20) { say("left", { why: String(error.message).slice(0, 120) }); return; } await new Promise((done) => setTimeout(done, 300)); } } };
  for (const one of (await client.machine.list()).filter(ours)) { await client.machine.stop(one.id, { wait: true, force: true, signal: limit(60) }).catch(() => {}); await tries(() => client.machine.remove(one.id)); }
  for (const one of (await client.point.list()).filter(ours)) await tries(() => client.point.remove(one.id));
  for (const one of (await client.disk.list({ frozen: false })).filter(ours)) await tries(() => client.disk.remove(one));
  for (const one of (await client.network.list()).filter(ours)) await tries(() => client.network.remove(one));
}
/** Runs the lantern's tests in a computer and answers what they say. */
async function test(machine, room, folder, step) {
  const [done, took] = await timed(() => sh(machine, `cd ${folder} && /work/runluau tests.luau > run.jsonl; echo $?`));
  const all = (await sh(machine, `cat ${folder}/run.jsonl`)).out, last = JSON.parse(all.trim().split("\n").at(-1)); must(last.done, "the tests didn't end");
  writeFileSync(join(o.out, `${room}-${step}.jsonl`), all);
  const said = { room, step, tests: last.tests, passed: last.tests - last.failed, failed: last.failed, exit: Number(done.out.trim()), luau_ms: last.us / 1000, with_exec_ms: took }; say("tests", said); return said;
}

let good = true;
const sampler = sample();
try {
  const version = await client.node.version?.().catch(() => undefined), [node] = (await client.node.list()).filter((one) => one.kind === "worker");
  say("server", { build: node.build ?? version?.build, cpus: node.cpus, memory_mib: Math.round(node.memoryTotal / MIB), host_available_mib: Math.round(available()), pool_gib: Math.round(node.pool / 1024 ** 3), room_mib: Number(o.mib), image: o.image });
  const [base, pulled] = await timed(async () => client.waitForReady(await client.disk.fromImage(o.image, labels("base")), { signal: limit(900) }));
  say("boot disk", { from_image_ms: pulled });

  // 1. Nineteen computers. Each goes to sleep as soon as its program counts.
  const rooms = new Map(), made = [], slept = [], copied = [], queue = [...ROOMS];
  const make = async (name) => {
    const [disk, copy_ms] = await timed(async () => client.waitForReady(await client.disk.copy(base.id, labels(`${name}-boot`)), { signal: limit(120) }));
    const network = await client.network.create(labels(`${name}-net`));
    const [machine, made_ms] = await timed(async () => { const one = await client.machine.create({ ...labels(name), from: await client.image.oci(disk, { signal: limit(120) }), cpus: 1, memory: Number(o.mib) * MIB, command: ["node"], args: ["-e", KEEPER], user: "root", devices: [client.machine.device.net({ name: "main", network, egress: false })] }); names.set(one.id, name); return client.machine.until(one.id, "running", { signal: limit(120) }); });
    let state; for (let n = 0; n < 200; n++) { state = await keeper(machine.id).catch(() => ({})); if (state.count > 1) break; await new Promise((done) => setTimeout(done, 100)); }
    must(state.count > 1, `${name}'s program doesn't count`);
    const [, sleep_ms] = await timed(() => client.machine.hibernate(machine.id, { wait: true, signal: limit(120) }));
    rooms.set(name, { id: machine.id, disk: disk.id, network: network.id, state }); made.push(made_ms); slept.push(sleep_ms); copied.push(copy_ms);
    say("room asleep", { name, copy_ms, made_ms, sleep_ms, ...state });
  };
  await Promise.all([1, 2].map(async () => { for (let name = queue.shift(); name; name = queue.shift()) await make(name); }));
  const asleep = (await client.machine.list()).filter((one) => names.has(one.id) && one.phase === "hibernated").length;
  say("nineteen asleep", { asleep, made_ms: range(made), sleep_ms: range(slept), boot_copy_ms: range(copied), host_available_mib: Math.round(available()) }); must(asleep === ROOMS.length, "not all of them sleep");

  // 2. COINOP-40 wakes where it stopped, and tests the code.
  const coin = rooms.get("COINOP-40"), [, woke] = await timed(() => client.machine.wake(coin.id, { wait: true, signal: limit(60) })), after = await keeper(coin.id);
  say("woke", { name: "COINOP-40", wake_ms: woke, before: coin.state, after, same_memory: after.memory === coin.state.memory, same_boot: after.boot === coin.state.boot, same_process: after.pid === coin.state.pid });
  must(after.memory === coin.state.memory && after.boot === coin.state.boot && after.pid === coin.state.pid && after.count >= coin.state.count, "COINOP-40 isn't where it stopped");
  // Its network is closed. What can it still ask the name server that virtax gives it?
  const asks = await sh(coin.id, `cat /etc/resolv.conf; node -e 'const d=require("node:dns/promises"),n=require("node:net");(async()=>{for(const one of ["example.com","virtax.dev"]){try{console.log(one,(await d.resolve4(one)).length+" addresses")}catch(e){console.log(one,e.code)}}const s=n.connect({host:"1.1.1.1",port:443,timeout:2000});s.on("connect",()=>{console.log("1.1.1.1 reached");process.exit()});for(const w of ["timeout","error"])s.on(w,()=>{console.log("1.1.1.1 "+w);process.exit()})})()'`, 30);
  say("closed network", { answers: asks.out.trim().split("\n").filter((line) => !/^(nameserver|search|options|#)/.test(line)) });
  const put = async (machine, to, folder, list) => { await sh(machine, `mkdir -p ${to}`); for (const name of list) await client.machine.fs.write(machine, `${to}/${name}`, readFileSync(join(here, "lantern", folder, name))); };
  await sh(coin.id, "mkdir -p /work"); await client.machine.fs.write(coin.id, "/work/runluau", readFileSync(o.luau), { mode: 0o755 }); await put(coin.id, "/work/lantern", "first", ["Checkpoint.luau", "tests.luau", "Lantern.server.luau"]);
  const red = await test(coin.id, "COINOP-40", "/work/lantern", "1-first"); must(red.failed > 0, "nothing failed, so there is nothing to fix");

  // 3. The whole running computer, copied.
  const from = performance.now(), before = await keeper(coin.id), [taken, capture_ms] = await timed(() => client.machine.capture(coin.id, labels("point"))), point = await client.waitForReady(taken, { signal: limit(180) }), ready_ms = Math.round(performance.now() - from);
  const network = await client.network.create(labels("copy-net")), boot = await client.waitForReady(await client.disk.copy(point.disks.boot, labels("copy-boot")), { signal: limit(120) });
  const copy = await client.machine.create({ ...labels("copy"), from: await client.image.point(point, { disk: boot, signal: limit(120) }), devices: [client.machine.device.net({ name: "main", network, egress: false })] });
  names.set(copy.id, "LATCH-03 (copy of COINOP-40)"); await client.machine.until(copy.id, "running", { signal: limit(120) });
  const [one, two] = await Promise.all([keeper(coin.id), keeper(copy.id)]);
  say("copied while it ran", { capture_ms, point_ready_ms: ready_ms, copy_runs_ms: Math.round(performance.now() - from), before, original: one, copy: two, same_memory: one.memory === two.memory, same_process: one.pid === two.pid, counts_go_on: one.count >= before.count && two.count >= before.count });
  must(one.memory === two.memory && one.pid === two.pid && two.count >= before.count, "the copy isn't COINOP-40's running computer");

  // 4. The review: the same failures there, then the fix, then the patch goes back.
  const same = await test(copy.id, "LATCH-03", "/work/lantern", "2-same"); must(same.failed === red.failed, "the copy fails differently");
  await sh(copy.id, "cp -a /work/lantern /work/a"); await put(copy.id, "/work/lantern", "fixed", ["Checkpoint.luau", "tests.luau", "Lantern.server.luau", "Lantern.client.luau"]);
  const green = await test(copy.id, "LATCH-03", "/work/lantern", "3-fixed"); must(green.failed === 0, "the fix doesn't pass");
  const { out: patch } = await sh(copy.id, "cd /work && diff -ruN -x run.jsonl a lantern"); must(patch.length > 100, "no patch"); writeFileSync(join(o.out, "fix.patch"), patch);
  await client.machine.fs.write(coin.id, "/work/fix.patch", patch); const applied = await sh(coin.id, "cd /work/lantern && patch -p1 < ../fix.patch"); say("patch goes back", { bytes: patch.length, code: applied.code, out: applied.out.trim().split("\n") }); must(applied.code === 0, applied.err);
  const back = await test(coin.id, "COINOP-40", "/work/lantern", "4-patched"); must(back.failed === 0, "the patch doesn't pass in COINOP-40");
  for (const [name, id] of [["COINOP-40", coin.id], ["LATCH-03 (copy of COINOP-40)", copy.id]]) { const [, ms] = await timed(() => client.machine.hibernate(id, { wait: true, signal: limit(120) })); say("asleep again", { name, sleep_ms: ms }); }

  // 5. The times, over and over, in rooms that did nothing else.
  const wakes = [], sleeps = [], copies = [], points = [], rounds = Number(o.rounds);
  for (let n = 0; n < rounds; n++) { const name = ROOMS[n % 7], room = rooms.get(name); const [, w] = await timed(() => client.machine.wake(room.id, { wait: true, signal: limit(60) })); const now = await keeper(room.id); must(now.memory === room.state.memory && now.boot === room.state.boot, `${name} lost its memory`); const [, s] = await timed(() => client.machine.hibernate(room.id, { wait: true, signal: limit(120) })); wakes.push(w); sleeps.push(s); }
  for (let n = 0; n < rounds; n++) { const [disk, ms] = await timed(async () => client.waitForReady(await client.disk.copy(base.id, labels(`c${n}`)), { signal: limit(60) })); copies.push(ms); await client.disk.remove(disk).catch(() => {}); }
  await client.machine.wake(coin.id, { wait: true, signal: limit(60) });
  for (let n = 0; n < 5; n++) { const [p, ms] = await timed(async () => client.waitForReady(await client.machine.capture(coin.id, labels(`p${n}`)), { signal: limit(180) })); points.push(ms); await client.point.remove(p.id).catch(() => {}); }
  say("measured", { wake_ms: range(wakes), sleep_ms: range(sleeps), disk_copy_ms: range(copies), point_ms: range(points), wakes, sleeps, copies, points });
} catch (error) { good = false; say("failed", { why: String(error?.stack ?? error).slice(0, 900) }); } finally {
  sampling = false; await sampler; await takeAway(); say("all taken away", { good }); await client.close();
}
process.exitCode = good ? 0 : 1;
