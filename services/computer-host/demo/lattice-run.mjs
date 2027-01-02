// The demo run on a real virtax server, through SPAWN's own provider.
// It makes throwaway computers of its own, and takes away only what it made.
//   node lattice-run.mjs            the run. Everything it sees goes to run.jsonl
//   node lattice-run.mjs --clean    takes away what an interrupted run left
import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RoomAgent } from "../src/agent.ts";
import { machineSpec } from "../src/conformance.ts";
import { isFault } from "../src/provider.ts";
import { VirtaxProvider } from "../src/providers/virtax.ts";
import { clearTrials, serverBench, wrapped } from "../src/testing/server-bench.ts";
import { SCHEDULE, plan } from "../../../protocol/spawn-backend/src/core/room-computer-scheduler.ts";

const { values: o } = parseArgs({ options: {
  image: { type: "string", default: "docker.io/library/python:3.13-slim" }, "copy-disk": { type: "string" },
  rooms: { type: "string", default: "8" }, awake: { type: "string", default: "3" }, mib: { type: "string", default: "512" }, calls: { type: "string", default: "24" },
  clean: { type: "boolean", default: false }, "stand-in": { type: "string" },
} });
const here = dirname(fileURLToPath(import.meta.url)), file = join(here, "run.jsonl"), began = performance.now();
const hidden = [process.env.VIRTAX_API_KEY, process.env.VIRTAX_API, process.env.VIRTAX_API?.replace(/^\w+:\/\//, "").replace(/:\d+.*$/, ""), o["copy-disk"]].filter((one) => one && one.length > 3);
/** No key, address or name of a thing on the server gets into the file. */
const clean = (text) => hidden.reduce((all, one) => all.replaceAll(one, "(hidden)"), text)
  .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "(address)").replace(/\b(mch|dsk|net|pnt|nod)_[A-Za-z0-9]+/g, "$1_(hidden)");
function say(what, more = {}) {
  const line = clean(JSON.stringify({ at: new Date().toISOString(), ms: Math.round(performance.now() - began), what, ...more }));
  appendFileSync(file, line + "\n");
  if (what !== "row" || more.row % 40 === 0) console.log(line);
}
process.stdout.on("error", () => {});
const op = () => `op_${randomBytes(12).toString("hex")}`, rest = (ms) => new Promise((done) => setTimeout(done, ms));
const timed = async (work) => { const from = performance.now(), value = await work(); return [value, Math.round(performance.now() - from)]; };
function must(fine, words) { if (!fine) throw new Error(words); }

const raw = o["stand-in"] ? await (await import(o["stand-in"])).standIn() : await (await import("virtax")).connect();
if (o.clean) { console.log("taken away:", await clearTrials(raw)); await raw.close(); process.exit(0); }
writeFileSync(file, "");

const others = async (mine) => new Map((await raw.machine.list()).filter((one) => !mine(one)).map((one) => [one.id, one.phase]));
const ours = (one) => one.labels?.["spawn.trial"] !== undefined, before = await others(ours);

// SPAWN's own image has a user called room. A plain Python image gets one here.
let mib = Number(o.mib), awake_rooms = Number(o.awake);
const client = wrapped(raw, async (path, given, call) => {
  if (path === "machine.spawn" && given[1].includes("chown")) {
    const { code } = await raw.machine.exec(given[0], ["sh", "-c", "id room >/dev/null 2>&1 || useradd -m room 2>/dev/null || adduser -D room; py=$(command -v python3 || echo /usr/local/bin/python3); [ -x /usr/bin/python3 ] || ln -s \"$py\" /usr/bin/python3; /usr/bin/python3 -V"]);
    must(code === 0, "the image has no python3, or no user can be added");
  }
  if (path === "disk.fromImage" && o["copy-disk"]) return raw.disk.copy(o["copy-disk"], given[1]);
  // SPAWN's smallest computer has 2 GiB. This server is small and busy, so here each one gets less, and says so.
  if (path === "machine.create" && given[0].memory) return call({ ...given[0], cpus: 1, memory: mib * 1024 ** 2, most: { cpus: 1, memory: mib * 1024 ** 2 } });
  if (path === "machine.resize") return raw.machine.get(given[0]);
  return call(...given);
});
const bench = serverBench(client, { image: o.image });
const GIB = 1024 ** 3, size = { boot_disk_bytes: 4 * 1024 ** 3, workspace_bytes: 1024 ** 3 }, room = machineSpec(size), twin = machineSpec(size);
const program = ["/usr/bin/python3", "/workspace/relief.py"], source = readFileSync(join(here, "relief.py"));

/** Reads a program's lines as they come, and remembers how many bytes it had. */
class Reader {
  had = 0; rest = ""; row = 0; end = null; done = null; who;
  constructor(who) { this.who = who; }
  async read(stream, until = Infinity) {
    for await (const part of stream.output) {
      this.had += part.byteLength; this.rest += Buffer.from(part).toString();
      const lines = this.rest.split("\n"); this.rest = lines.pop();
      for (const line of lines) {
        const [, row, saved, memory] = /^row (\d+) saved (\d+) memory (\w+)$/.exec(line) ?? [];
        if (row) { this.row = Number(row); this.saved = Number(saved); this.memory = memory; say("row", { who: this.who, row: this.row, saved: this.saved, memory }); continue; }
        say("line", { who: this.who, line });
        if (line.startsWith("start ")) this.pid = /pid (\d+)/.exec(line)?.[1];
        if (line.startsWith("done ")) [, , , this.done, this.season] = line.split(" ");
      }
      if (this.row >= until) { await stream.leave(); return; }
    }
    this.end = await stream.ended;
    must(this.end.code === 0, `${this.who}: the program ended with ${JSON.stringify(this.end)}`);
  }
}
const begin = async (provider, target, command_id) => provider.startCommand(target, { command_id, words: program, cwd: "/workspace", user: "room" });
const command = () => `cmd_${randomBytes(12).toString("hex")}`;
/** What virtax says, and what the host's own Linux has left, which counts everything else that runs there. */
const hostFree = () => { try { return Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))[1]) * 1024; } catch { return null; } };
const memory = async (provider) => { const { memory_bytes, memory_free_bytes } = await provider.space(); return { server_memory: memory_bytes, server_memory_free: memory_free_bytes, host_available: hostFree() }; };
/** Stops before the host or the disk runs short. Other things live there. */
async function roomFor(provider, machines) {
  const { server_memory_free, host_available } = await memory(provider), { pool_bytes, pool_used_bytes } = await provider.space(), need = machines * mib * 1024 ** 2;
  say("room_check", { machines, need_mib: machines * mib, virtax_free_mib: Math.round(server_memory_free / 1024 ** 2), host_available_mib: host_available && Math.round(host_available / 1024 ** 2), pool_free_gib: Math.round((pool_bytes - pool_used_bytes) / GIB) });
  must(server_memory_free >= need && (host_available === null || host_available >= need + 2 * GIB) && pool_bytes - pool_used_bytes > 15 * GIB, "there isn't enough free memory or disk, so it stops here");
}
/** All of it but the size, which is smaller here than SPAWN's. */
const facts = ({ networks, shares_network, may_reach, workspace_attached }) => ({ networks, shares_network, may_reach, workspace_attached });

/** Every room holds 100 MiB that was never written anywhere, and counts. Both have to be there after a sleep. */
const KEEPER = `import hashlib, os, time
held = bytearray(b"".join(os.urandom(1 << 20) for _ in range(100)))
count = 0
while True:
    count += 1
    line = f"{count} {hashlib.sha256(held).hexdigest()[:12]}"
    open("/workspace/count.new", "w").write(line); os.replace("/workspace/count.new", "/workspace/count")
    time.sleep(0.25)
`;
const NAMES = ["RELIEF-04", "LATCH-03", "COINOP-40", "GRAIN-02", "BEATMAP-21", "COUNTERFOIL-29", "DRAFTLOT-71", "CALIPER-10", "PARVALUE-94", "BREADBOARD-78", "PORTAGE-79", "DICEWELL-38", "TWENTY-43", "ELSEWHERE-16", "CLIPS-00", "FOURTRACK-17", "GUTTER-07", "CHAR-67", "SNAGLIST-86", "BAROMETER-96", "MOTH-07", "SIDECANON-45", "ANITA-01", "AL1C3-00"];
const text = async (provider, target, path) => Buffer.from(await provider.files.read(target, path, 0, 4096)).toString().trim();
const shell = async (provider, target, words, user = "root") => {
  const stream = await provider.startCommand(target, { command_id: command(), words, cwd: "/", user });
  let all = ""; for await (const part of stream.output) all += Buffer.from(part).toString();
  const end = await stream.ended; must(end.code === 0, `${words[0]} ended with ${JSON.stringify(end)}: ${all.slice(0, 300)}`); return all.trim();
};
const pool = async (provider) => { const { pool_bytes, pool_used_bytes } = await provider.space(); return { pool: pool_bytes, pool_used: pool_used_bytes }; };

/** Act 1: many rooms, all asleep, and SPAWN's own scheduler with less memory than they would take together. */
async function idle(provider, rooms) {
  const count = Math.min(Number(o.rooms), NAMES.length), awake_most = awake_rooms, budget = awake_most * 2 * GIB;
  const until = Date.now() + 6 * 60_000;
  for (const name of NAMES.slice(0, count)) rooms.push({ name, spec: machineSpec(size), last: null, count: 0 });
  say("rooms_begin", { rooms: count, together_mib: count * mib, may_use_mib: awake_most * mib, ...await memory(provider), ...await pool(provider) });
  // Two at a time, and each goes to sleep as soon as it is ready.
  const queue = [...rooms];
  await Promise.all([1, 2].map(async () => {
    for (let one = queue.shift(); one; one = queue.shift()) {
      const [, made_ms] = await timed(() => provider.ensure(one.spec, op()));
      await provider.files.write(one.spec, "/workspace/keeper.py", Buffer.from(KEEPER));
      const stream = await provider.startCommand(one.spec, { command_id: command(), words: ["/usr/bin/python3", "/workspace/keeper.py"], cwd: "/workspace", user: "room" });
      for (let tries = 0; ; tries++) { try { const [n, sum] = (await text(provider, one.spec, "/workspace/count")).split(" "); if (Number(n) > 1) { one.count = Number(n); one.sum = sum; break; } } catch { /* not yet */ } must(tries < 200, "the room's program doesn't count"); await rest(100); }
      await stream.leave();
      const [, sleep_ms] = await timed(() => provider.sleep(one.spec, op()));
      say("room_ready", { name: one.name, made_ms, sleep_ms, count: one.count, memory: one.sum });
    }
  }));
  say("all_asleep", { rooms: count, asleep: (await Promise.all(rooms.map((one) => provider.observe(one.spec.computer_id)))).filter((one) => one.state === "asleep").length, ...await memory(provider), ...await pool(provider) });

  // Work arrives. `plan` is the function that SPAWN's server uses, and counts 2 GiB for each computer, so it gets that many times 2 GiB. It alone decides who wakes and who sleeps.
  const rules = { ...SCHEDULE, memoryKeptPart: 0, memoryKeptBytes: 0, shortIdleSeconds: 2, poolFullAt: 0.97, poolStoreAt: 0.97 };
  const load = (one) => ({ computer_id: one.spec.computer_id, owner: one.name, size: "small", server: "this", wanted: one.asked || one.awake ? "awake" : "asleep", seen: one.awake ? "awake" : "asleep", powered: true, holds_memory: Boolean(one.awake || one.moving), waits_ms: one.asked && !one.awake && !one.moving ? one.asked : null, seen_ms: one.since ?? 0, last_used_ms: one.last, commands_running: one.working ? 1 : 0, stay_awake_until_ms: null, unsaved: false, saved_ms: null, saving: false, tried_ms: null, busy: Boolean(one.moving), giving_way: false });
  const calls = Number(o.calls), waits = [], wakes = [], running = new Set();
  let sent = 0, done = 0, most = 0, next = 0, seed = 7;
  const go = (work) => { const one = work().finally(() => running.delete(one)); running.add(one); one.catch(() => {}); return one; };
  const problems = [];
  while (done < calls) {
    must(problems.length === 0, String(problems[0]?.stack ?? problems[0]));
    must(Date.now() < until, "it took too long");
    const now = Date.now();
    if (sent < calls && now >= next) {
      const free = rooms.filter((one) => !one.asked && !one.working && !one.moving);
      if (free.length > 0) { seed = (seed * 1103515245 + 12345) % 2147483648; const one = free[seed % free.length]; one.asked = now; sent++; next = now + 700; say("call", { name: one.name, was: one.awake ? "awake" : "asleep", number: sent }); }
    }
    for (const one of rooms) if (one.asked && one.awake && !one.working && !one.moving) {
      one.working = true; const asked = one.asked;
      go(async () => {
        try {
          const [n, sum] = (await text(provider, one.spec, "/workspace/count")).split(" ");
          must(sum === one.sum && Number(n) >= one.count, `${one.name} lost its memory`);
          one.count = Number(n); waits.push(Date.now() - asked); say("answered", { name: one.name, after_ms: Date.now() - asked, count: one.count, same_memory: true });
          await rest(900);
        } catch (error) { problems.push(error); } finally { one.asked = null; one.working = false; one.last = Date.now(); done++; }
      });
    }
    const held = rooms.filter((one) => one.awake || one.moving).length;
    most = Math.max(most, held);
    const answer = plan(now, rooms.map(load), [{ server: "this", answers: true, open: true, memory_bytes: budget, memory_free_bytes: budget - held * 2 * GIB, pool_bytes: 1e15, pool_used_bytes: 0 }], { rules });
    for (const { computer_id, why } of answer.sleep) {
      const one = rooms.find((room) => room.spec.computer_id === computer_id);
      if (one.moving || one.working || one.asked) continue;
      one.moving = true;
      go(async () => { try { const [, ms] = await timed(() => provider.sleep(one.spec, op())); one.awake = false; one.since = Date.now(); say("slept", { name: one.name, why, ms_taken: ms }); } catch (error) { problems.push(error); } finally { one.moving = false; } });
    }
    for (const computer_id of answer.wake) {
      const one = rooms.find((room) => room.spec.computer_id === computer_id);
      if (one.moving) continue;
      one.moving = true;
      go(async () => { try { const [, ms] = await timed(() => provider.wake(one.spec, op())); wakes.push(ms); one.awake = true; one.since = Date.now(); say("woke", { name: one.name, ms_taken: ms }); } catch (error) { problems.push(error); } finally { one.moving = false; } });
    }
    if (now - (idle.told ?? 0) > 500) { idle.told = now; say("load", { awake: rooms.filter((one) => one.awake).map((one) => one.name), moving: rooms.filter((one) => one.moving).map((one) => one.name), waiting: rooms.filter((one) => one.asked && !one.awake).length, ...await memory(provider) }); }
    await rest(40);
  }
  await Promise.all(running);
  const middle = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)];
  say("work_done", { calls: done, rooms: count, together_mib: count * mib, most_awake: most, most_mib: most * mib, wake_ms_median: middle(wakes), wake_ms_most: Math.max(...wakes), wakes: wakes.length, answer_ms_median: middle(waits) });
  for (const one of rooms) if (one.awake) await provider.sleep(one.spec, op());
  say("idle_again", { ...await memory(provider), ...await pool(provider) });
  return rooms;
}

/** A room and its computer, copied while it works. virtax copies the memory and both disks. SPAWN gives the copy a network and an identity of its own. */
async function clone(provider, view, from_row) {
  const source = await raw.machine.get(view.machine), target = machineSpec(size), id = op();
  const labels = (part, more = {}) => ({ ...Object.fromEntries(Object.entries(source.labels).filter(([name]) => name.startsWith("spawn.") )), "spawn.computer": target.computer_id, "spawn.generation": "1", "spawn.op": id, "spawn.part": part, "spawn.made": String(Date.now()), ...more });
  const from = performance.now();
  say("clone_asked", { row: from_row, by: "virtax: a point of the running machine" });
  const [taken, held_ms] = await timed(() => raw.machine.capture(source.id, { name: target.computer_id, labels: labels("candidate") }));
  const point = await raw.waitForReady(taken, { signal: AbortSignal.timeout(120_000) });
  say("point_ready", { capture_ms: held_ms, ready_ms: Math.round(performance.now() - from) });
  const boot = await raw.waitForReady(await raw.disk.copy(point.disks.boot, { name: `${target.computer_id}-boot`, labels: labels("boot") }), { signal: AbortSignal.timeout(120_000) });
  const workspace = await raw.waitForReady(await raw.disk.copy(point.disks.workspace, { name: `${target.computer_id}-workspace`, labels: labels("workspace", { "spawn.used": "yes" }) }), { signal: AbortSignal.timeout(120_000) });
  const network = await raw.network.create({ name: target.computer_id, labels: labels("network") });
  const made = await raw.machine.create({ name: target.computer_id, labels: labels("machine"), from: await raw.image.point(point, { disk: boot, signal: AbortSignal.timeout(120_000) }),
    devices: [raw.machine.device.net({ name: "main", network, egress: false }), raw.machine.device.block({ name: "workspace", disk: workspace, mountAt: "/workspace" })] });
  await raw.machine.until(made.id, "running", { signal: AbortSignal.timeout(120_000) });
  await provider.files.write(target, "/workspace/season", Buffer.from("winter\n"));
  say("clone_runs", { ms_taken: Math.round(performance.now() - from), facts: facts((await provider.observe(target.computer_id)).facts) });
  const ids = () => Promise.all([room, target].map((one) => shell(provider, one, ["sh", "-c", "cat /etc/machine-id 2>/dev/null | sha256sum | cut -c1-12"]))), first = await ids();
  const renewed = await new RoomAgent(provider).renew(target, []);
  const second = await ids();
  say("identity", { renewed, before: first, after: second, its_own: second[0] !== second[1] });
  must(renewed && second[0] !== second[1], "the clone has no identity of its own");
  return target;
}

async function story() {
  let provider = bench.provider;
  say("server", { ...await provider.version(), ...await memory(provider), ...await pool(provider), others: before.size, others_running: [...before.values()].filter((one) => one === "running").length, image: o["copy-disk"] ? "a copied disk" : o.image, spawn: "SPAWN's VirtaxProvider", stand_in: Boolean(o["stand-in"]) });

  // The largest size that leaves 2 GiB of the host to everything else that runs there.
  const now = await memory(provider), spare = Math.min(now.server_memory_free, now.host_available === null ? Infinity : now.host_available - 2 * GIB);
  const fits = [[mib, awake_rooms], [512, 2], [384, 2], [320, 2]].find(([size_mib, awake]) => size_mib <= mib && (1 + awake) * size_mib * 1024 ** 2 <= spare);
  say("size_chosen", { spare_mib: Math.round(spare / 1024 ** 2), room_mib: fits?.[0] ?? null, awake_at_once: fits?.[1] ?? null });
  must(fits, "not even the smallest size fits. Nothing was made");
  [mib, awake_rooms] = fits;
  await roomFor(provider, 1 + awake_rooms);

  // 0. The answer to the second change is thrown away here, after the server made it. A new provider that knows nothing finds what is there.
  const lost = bench.loseAnswer(2, "after"), first = op(), from = performance.now();
  say("make", { answer_to_change_2: "thrown away" });
  await provider.ensure(room, first).then(() => { throw new Error("no answer was lost"); }, (error) => { must(isFault(error, "unclear", "unreachable") && lost(), String(error?.stack ?? error)); say("answer_lost", { fault: error.fault }); });
  provider = await bench.again();
  const made = await provider.ensure(room, first);
  say("made", { state: made.state, facts: facts(made.facts), room_mib: mib, server_has: await bench.left(room.computer_id), ms_taken: Math.round(performance.now() - from), linux: await shell(provider, room, ["uname", "-r"]) });

  // 1. Many rooms.
  if (Number(o.rooms) > 0) {
    const all = [];
    try { await idle(provider, all); } catch (error) { say("idle_failed", { error: String(error?.stack ?? error).slice(0, 1_500) }); process.exitCode = 1; for (const one of all) await provider.remove(one.spec, op()).catch(() => {}); }
  }

  await roomFor(provider, 2);
  // A twin draws the same map and never sleeps.
  const second = await provider.ensure(twin, op());
  must(second.state === "running", "the twin doesn't run");
  for (const one of [room, twin]) await provider.files.write(one, "/workspace/relief.py", source);
  const quiet = new Reader("twin"), drawn = quiet.read(await begin(provider, twin, command()));
  drawn.catch(() => {});

  // 2. The work, a sleep in the middle of it, and the same program going on.
  const work = command(), reader = new Reader("room");
  say("start", { who: "room" });
  await reader.read(await begin(provider, room, work), 200);
  const kept = { row: reader.row, memory: reader.memory, bytes: reader.had };
  say("sleep_asked", { ...kept, ...await memory(provider) });
  const [asleep, sleep_ms] = await timed(() => provider.sleep(room, op()));
  must(asleep.state === "asleep", "it doesn't sleep");
  say("asleep", { ms_taken: sleep_ms, ...await memory(provider) });
  await rest(10_000);
  say("still_asleep", { state: (await provider.observe(room.computer_id)).state, ...await memory(provider) });
  provider = await bench.again();
  say("wake_asked", { by: "a new provider that remembers nothing" });
  const [awake, wake_ms] = await timed(() => provider.wake(room, op()));
  must(awake.state === "running" && awake.boot === made.boot, "it started anew");
  say("awake", { ms_taken: wake_ms, same_boot: awake.boot === made.boot });
  await begin(provider, room, work).then(() => { throw new Error("the command ran twice"); }, (error) => { must(isFault(error, "taken"), String(error?.stack ?? error)); say("second_start_refused", { fault: error.fault }); });
  say("reading_on", { from_byte: reader.had });
  await reader.read(await provider.joinCommand(room, work, reader.had), 340);
  must(reader.memory === kept.memory, "its memory is another one");
  say("carried_on", { same_memory: true, memory: reader.memory, row: reader.row, saved: reader.saved });

  await roomFor(provider, 1);
  // 3. The room is cloned in the middle of its work, and both go on.
  const onward = reader.read(await provider.joinCommand(room, work, reader.had), 560);
  onward.catch(() => {});
  let copied = null, other = null;
  try {
    other = await clone(provider, awake, reader.row);
    const second_reader = new Reader("clone");
    second_reader.had = 0;
    copied = (async () => {
      let stream = null;
      try { stream = await provider.joinCommand(other, work, 0); } catch (error) { say("clone_read_from_disk", { fault: error?.fault ?? String(error) }); }
      if (stream) await second_reader.read(stream);
      else for (let rows = 0; rows < 720;) { await rest(300); const now = Math.floor(((await provider.files.stat(other, "/workspace/relief.part"))?.bytes ?? 0) / 3840); if (now !== rows) { rows = now; say("row", { who: "clone", row: rows, saved: rows, memory: null }); } }
      if (!second_reader.done) { const script = "import zlib,hashlib,struct;d=open('/workspace/relief.part','rb').read();print(hashlib.sha256(d).hexdigest())"; second_reader.done = await shell(provider, other, ["/usr/bin/python3", "-c", script], "room"); }
      return second_reader;
    })();
    copied.catch(() => {});
  } catch (error) { say("clone_failed", { error: String(error?.stack ?? error).slice(0, 1_500) }); process.exitCode = 1; }
  await onward;

  // 4. The machine is lost, with its memory and its boot disk. Its workspace is not.
  const gone = { row: reader.row, saved: reader.saved };
  await provider.stop(room, op(), { force: true });
  await provider.discard(room, op());
  say("machine_destroyed", { ...gone, server_has: await bench.left(room.computer_id) });
  const next = { ...room, generation: 2, workspace: "keep" };
  provider = await bench.again();
  const [again, again_ms] = await timed(() => provider.ensure(next, op()));
  say("made_again", { ms_taken: again_ms, generation: again.generation, state: again.state, another_machine: again.machine !== made.machine, facts: facts(again.facts), server_has: await bench.left(room.computer_id) });
  await begin(provider, room, command()).then(() => { throw new Error("the old generation was obeyed"); }, (error) => { must(isFault(error, "stale"), String(error?.stack ?? error)); say("old_generation_refused", { fault: error.fault }); });
  const last = new Reader("room");
  await last.read(await begin(provider, next, command()));
  await drawn;
  say("finished", { same_picture: last.done === quiet.done, room: last.done, twin: quiet.done, lost_rows_drawn_again: gone.row - gone.saved });
  must(last.done && last.done === quiet.done, "the two pictures differ");
  if (copied) { const one = await copied; say("clone_finished", { pixels: one.done, season: one.season ?? null, another_picture: one.done !== last.done }); }
}

let worked = false;
const stop = () => { say("interrupted"); process.exitCode = 1; bench.close().finally(() => process.exit(1)); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
setTimeout(() => { say("too_long", { minutes: 25 }); stop(); }, 25 * 60_000).unref();
try { await story(); worked = true; } catch (error) { say("failed", { error: String(error?.stack ?? error).slice(0, 2_000), cause: error?.cause ? String(error.cause).slice(0, 1_000) : null }); process.exitCode = 1; } finally {
  try { await bench.close(); const now = await others(ours); say("cleaned", { server_has: [await bench.left(room.computer_id), await bench.left(twin.computer_id)], others_before: before.size, others_still_there: [...before.keys()].filter((id) => now.has(id)).length }); }
  catch (error) { say("not_cleaned", { error: String(error).slice(0, 500) }); process.exitCode = 1; }
  say(worked ? "RESULT go" : "RESULT stop");
  await raw.close().catch(() => {});
  process.exit(process.exitCode ?? 0);
}
