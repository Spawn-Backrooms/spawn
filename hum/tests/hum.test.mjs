import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { hum, HumError } from "../dist/index.js";
import { HumError as SrcHumError } from "../src/errors.ts";
import { computerIdFor, createHumWithProvider } from "../src/hum.ts";
import { ImageManager } from "../src/image.ts";
import { LOCAL_MODE_NOTICE } from "../src/local.ts";
import { MemoryProvider, MemoryServer } from "../../services/computer-host/src/providers/memory.ts";
import { ProviderError } from "../../services/computer-host/src/provider.ts";
import { VirtaxProvider } from "../../services/computer-host/src/providers/virtax.ts";
import { FakeVirtax } from "../../services/computer-host/src/testing/virtax-fake.ts";
import { wireBench } from "../../services/computer-host/src/testing/virtax-wire.ts";

const GIB = 1024 ** 3;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("local: true prints simulated notice on stderr and runs the README 10-line workflow", async () => {
  const stderrLines = [];
  const origWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...rest) => {
    stderrLines.push(String(chunk));
    return origWrite(chunk, ...rest);
  };

  let swarm;
  try {
    swarm = await hum({ local: true });
    assert.ok(stderrLines.join("").startsWith(LOCAL_MODE_NOTICE), `expected notice first on stderr, got: ${stderrLines.join("")}`);

    const events = [];
    const unsubs = ["wake", "sleep", "run", "copy", "pass"].map((type) =>
      swarm.on(type, (e) => events.push(e)),
    );

    const coder = await swarm.room("coder", { size: "small" });
    const source = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'test("adds", () => { assert.equal(1 + 1, 2); });',
      "",
    ].join("\n");
    await coder.write("app.test.js", source);
    const run = await coder.run("node --test");
    assert.equal(run.code, 0, run.output);
    assert.match(run.output, /pass 1/);
    assert.ok(run.ms >= 0);

    await coder.sleep();
    const listAsleep = await swarm.rooms();
    assert.deepEqual(listAsleep, [{ name: "coder", state: "asleep", memory: 2 * GIB }]);

    // Copying a sleeping room wakes it automatically and warns once about live RAM/keys.
    const reviewer = await swarm.copy("coder", "reviewer");
    const warningsAfterFirst = stderrLines.filter((line) => line.includes("live memory"));
    assert.equal(warningsAfterFirst.length, 1);

    // Copied workspace files are equal and independent.
    assert.equal(Buffer.from(await reviewer.read("app.test.js")).toString("utf8"), source);
    await reviewer.write("fix.patch", "diff --git a/app.test.js b/app.test.js\n");
    await assert.rejects(coder.read("fix.patch"), (err) => err instanceof HumError && err.code === "not_found" && err.hint.length > 0);

    // Second copy in the same swarm does NOT repeat the one-time warning.
    const third = await swarm.copy("coder", "auditor");
    const warningsAfterSecond = stderrLines.filter((line) => line.includes("live memory"));
    assert.equal(warningsAfterSecond.length, 1);
    await third.remove();

    // Pass file from reviewer back to coder.
    await swarm.pass("reviewer", "coder", ["fix.patch"], "apply fix");
    assert.equal(
      Buffer.from(await coder.read("fix.patch")).toString("utf8"),
      "diff --git a/app.test.js b/app.test.js\n",
    );

    const meter = swarm.meter();
    assert.equal(meter.rooms, 2);
    assert.equal(meter.awake, 2);
    assert.equal(meter.memoryAwake, 4 * GIB);
    assert.equal(meter.memoryAlwaysOn, 4 * GIB);
    assert.ok(meter.sleeps >= 1);
    assert.ok(meter.wakes >= 1);
    assert.ok(meter.gbMinutes <= meter.gbMinutesAlwaysOn + 1e-9);

    const types = events.map((e) => e.type);
    for (const expected of ["run", "sleep", "wake", "copy", "pass"]) {
      assert.ok(types.includes(expected), `missing event '${expected}' in [${types.join(", ")}]`);
    }
    const passEvent = events.find((e) => e.type === "pass");
    assert.equal(passEvent.note, "apply fix");
    assert.deepEqual(passEvent.paths, ["fix.patch"]);

    for (const unsub of unsubs) unsub();
    await coder.sleep();
    assert.equal(events.filter((e) => e.type === "sleep").length, 1, "unsubscribed listener still fired");
  } finally {
    process.stderr.write = origWrite;
    await swarm?.close();
  }
});

test("deterministic computer_id, room rediscovery, auto-wake, files CRUD, and remove", async () => {
  assert.match(computerIdFor("default", "coder"), /^cmp_[0-9a-f]{24}$/);
  assert.equal(computerIdFor("s1", "a"), computerIdFor("s1", "a"));
  assert.notEqual(computerIdFor("s1", "a"), computerIdFor("s2", "a"));
  assert.notEqual(computerIdFor("s1", "a"), computerIdFor("s1", "b"));

  const swarm = await hum({ local: true, silent: true });
  try {
    const r1 = await swarm.room("alpha");
    await r1.write("sub/hello.txt", "world");
    await r1.sleep();

    // Re-fetching room finds it again without losing files or waking unnecessarily.
    const r1Again = await swarm.room("alpha");
    assert.deepEqual(await swarm.rooms(), [{ name: "alpha", state: "asleep", memory: 2 * GIB }]);

    // Explicit wake returns ms and sameBoot: true.
    const woke = await r1Again.wake();
    assert.equal(woke.sameBoot, true);
    assert.ok(woke.ms >= 0);

    // Sleep again, then read/list/delete auto-wake it.
    await r1.sleep();
    assert.equal(Buffer.from(await r1.read("sub/hello.txt")).toString("utf8"), "world");
    const entries = await r1.list("sub");
    assert.deepEqual(entries, [{ name: "hello.txt", type: "file", bytes: 5 }]);

    await r1.sleep();
    await r1.delete("sub/hello.txt");
    assert.deepEqual(await r1.list("sub"), []);

    await r1.remove();
    assert.deepEqual(await swarm.rooms(), []);
    await assert.rejects(r1.read("sub/hello.txt"), (err) => err instanceof HumError && err.code === "not_found" && err.hint.length > 0);
  } finally {
    await swarm.close();
  }
});

test("run supports string[], cwd, env, onOutput, idempotency (already_ran), and timeoutMs", async () => {
  const swarm = await hum({ local: true, silent: true });
  try {
    const room = await swarm.room("worker");
    await room.write("pkg/data.txt", "payload");

    const streamed = [];
    const res = await room.run(
      ["node", "-e", 'const fs = require("node:fs"); console.log(process.env.GREET + ":" + fs.readFileSync("data.txt", "utf8"));'],
      { cwd: "pkg", env: { GREET: "hi" }, onOutput: (text) => streamed.push(text) },
    );
    assert.equal(res.code, 0);
    assert.equal(res.output.trim(), "hi:payload");
    assert.equal(streamed.join(""), res.output);

    // Command written files sync back to /workspace.
    const mk = await room.run("node -e 'require(\"node:fs\").writeFileSync(\"created.txt\", \"from-run\")'");
    assert.equal(mk.code, 0);
    assert.equal(Buffer.from(await room.read("created.txt")).toString("utf8"), "from-run");

    // Duplicate command id throws HumError("already_ran").
    const fixedId = "cmd_fixed_id_for_test_01";
    const first = await room.run("echo once", { id: fixedId });
    assert.equal(first.code, 0);
    await assert.rejects(
      room.run("echo once", { id: fixedId }),
      (err) => err instanceof HumError && err.code === "already_ran" && err.hint.length > 0,
    );

    // Timeout aborts long command and throws HumError("timeout").
    await assert.rejects(
      room.run("sleep 5", { timeoutMs: 120 }),
      (err) => err instanceof HumError && err.code === "timeout" && err.hint.length > 0,
    );
  } finally {
    await swarm.close();
  }
});

test("one command id runs once in a room, also for another controller, after sleep and in a copy", async () => {
  const fake = new FakeVirtax(), client = fake.client();
  const open = () => createHumWithProvider(new VirtaxProvider(client, { tested: ["fake"] }), { simulated: true, warn: () => {} });
  const ranOnce = (err) => err.code === "already_ran";
  const command = ["sh", "-c", "echo ran >> count"];
  const first = open(), room = await first.room("coder");
  assert.equal((await room.run(command, { id: "job-1" })).code, 0);
  // Its end was read, so virtax has forgotten it by now. The room hasn't.
  await assert.rejects(room.run(command, { id: "job-1" }), ranOnce);
  const second = open(), again = await second.room("coder", { create: false });
  await assert.rejects(again.run(command, { id: "job-1" }), ranOnce);
  await again.sleep();
  await assert.rejects(again.run(command, { id: "job-1" }), ranOnce);
  // A third one wakes it, and can tell that it is the same start of Linux.
  await again.sleep();
  const third = await open().room("coder", { create: false });
  assert.equal((await third.wake()).sameBoot, true);
  const copy = await second.copy("coder", "reviewer");
  await assert.rejects(copy.run(command, { id: "job-1" }), ranOnce);
  assert.equal(Buffer.from(await copy.read("count")).toString(), "ran\n");
  assert.equal((await copy.run(command, { id: "job-2" })).code, 0);
  assert.equal(Buffer.from(await copy.read("count")).toString(), "ran\nran\n");
});

test("strict /workspace path guard refuses '..' and symlinks escaping /workspace", async () => {
  const swarm = await hum({ local: true, silent: true });
  try {
    const a = await swarm.room("a");
    const b = await swarm.room("b");

    for (const bad of ["../etc/passwd", "/etc/passwd", "x/../../etc/passwd", "./foo", "a//b", "a\nb", "a\0b", ""]) {
      await assert.rejects(a.read(bad), (err) => err instanceof HumError && err.code === "refused" && err.hint.length > 0, `read(${JSON.stringify(bad)})`);
      await assert.rejects(a.write(bad, "x"), (err) => err instanceof HumError && err.code === "refused" && err.hint.length > 0, `write(${JSON.stringify(bad)})`);
      await assert.rejects(a.delete(bad), (err) => err instanceof HumError && err.code === "refused" && err.hint.length > 0, `delete(${JSON.stringify(bad)})`);
    }
    await assert.rejects(a.run("pwd", { cwd: "../etc" }), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.run("pwd", { cwd: "/etc" }), (err) => err instanceof HumError && err.code === "refused");

    // Create a symlink inside /workspace pointing to /etc.
    const ln = await a.run("ln -s /etc escape");
    assert.equal(ln.code, 0, ln.output);

    await assert.rejects(a.read("escape"), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.read("escape/hosts"), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.write("escape/evil.txt", "no"), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.list("escape"), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.delete("escape"), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(swarm.pass("a", "b", ["escape"]), (err) => err instanceof HumError && err.code === "refused");
    await assert.rejects(a.run("pwd", { cwd: "escape" }), (err) => err instanceof HumError && err.code === "refused");
  } finally {
    await swarm.close();
  }
});

test("idle timer never fires during a running command and respects keepAwakeMs", async () => {
  const swarm = await hum({ local: true, silent: true });
  try {
    const sleepEvents = [];
    swarm.on("sleep", (e) => sleepEvents.push(e));

    const room = await swarm.room("idle-test", { idleMs: 120 });
    // Command takes 260ms (> idleMs 120ms): room MUST NOT sleep while running.
    const run = await room.run("node -e 'setTimeout(() => console.log(\"done\"), 260)'");
    assert.equal(run.code, 0);
    assert.equal(run.output.trim(), "done");
    assert.equal(sleepEvents.length, 0, "room slept while command was running");

    // After command completes, room goes to sleep after idleMs.
    await wait(240);
    assert.equal(sleepEvents.length, 1);
    assert.equal(sleepEvents[0].reason, "idle");
    assert.deepEqual(await swarm.rooms(), [{ name: "idle-test", state: "asleep", memory: 2 * GIB }]);

    // keepAwakeMs holds the room awake past idleMs.
    const sticky = await swarm.room("sticky", { idleMs: 60, keepAwakeMs: 260 });
    await sticky.write("k.txt", "1");
    await wait(140);
    const mid = (await swarm.rooms()).find((r) => r.name === "sticky");
    assert.equal(mid?.state, "awake", "room slept before keepAwakeMs elapsed");
    await wait(220);
    const end = (await swarm.rooms()).find((r) => r.name === "sticky");
    assert.equal(end?.state, "asleep", "room did not sleep after keepAwakeMs elapsed");
  } finally {
    await swarm.close();
  }
});

test("capacity evicts longest-idle room on tight memory and refuses with no_space when full", async () => {
  let clock = 1_000_000;
  const server = new MemoryServer({ memoryBytes: 4 * GIB, poolBytes: 64 * GIB, now: () => clock });
  const provider = new MemoryProvider(server);
  const swarm = createHumWithProvider(provider, { simulated: true, now: () => clock, idleMs: 0, warn: () => {} });

  try {
    const capacitySleeps = [];
    swarm.on("sleep", (e) => { if (e.reason === "capacity") capacitySleeps.push(e.room); });

    const a = await swarm.room("a", { size: "small" });
    clock += 1_000;
    const b = await swarm.room("b", { size: "small" });
    clock += 1_000;
    await b.write("touch.txt", "recent"); // b is more recently used than a

    clock += 1_000;
    await swarm.room("c", { size: "small" });
    assert.deepEqual(capacitySleeps, ["a"], "expected longest-idle room 'a' to be evicted");

    const states = Object.fromEntries((await swarm.rooms()).map((r) => [r.name, r.state]));
    assert.deepEqual(states, { a: "asleep", b: "awake", c: "awake" });

    // Protect both awake rooms with keepAwakeMs so neither can be evicted -> no_space.
    await swarm.room("b", { keepAwakeMs: 60_000 });
    await swarm.room("c", { keepAwakeMs: 60_000 });
    await assert.rejects(
      a.wake(),
      (err) => err instanceof SrcHumError && err.code === "no_space" && err.hint.length > 0,
    );

    // Pool too small for all awake rooms to sleep -> no_space.
    const smallPoolServer = new MemoryServer({ memoryBytes: 64 * GIB, poolBytes: 1 * GIB, now: () => clock });
    const smallPoolSwarm = createHumWithProvider(new MemoryProvider(smallPoolServer), { simulated: true, now: () => clock, idleMs: 0, warn: () => {} });
    try {
      await assert.rejects(
        smallPoolSwarm.room("too-big", { size: "small" }),
        (err) => err instanceof SrcHumError && err.code === "no_space" && err.hint.length > 0,
      );
    } finally {
      await smallPoolSwarm.close();
    }
  } finally {
    await swarm.close();
  }
});

test("run automatically rejoins from last byte via joinCommand when stream drops with 'lost'", async () => {
  const server = new MemoryServer();
  const base = new MemoryProvider(server);
  let droppedOnce = false;
  let rejoinArgs = null;

  const flaky = Object.assign(Object.create(Object.getPrototypeOf(base)), base, {
    async startCommand(target, command) {
      const inner = await base.startCommand(target, command);
      if (droppedOnce) return inner;
      droppedOnce = true;
      const dropped = Promise.reject(new ProviderError("lost", "simulated drop"));
      dropped.catch(() => {});
      return {
        ...inner,
        output: (async function* () {
          for await (const part of inner.output) {
            yield part;
            await inner.leave();
            throw new ProviderError("lost", "simulated drop");
          }
        })(),
        ended: dropped,
      };
    },
    async joinCommand(target, commandId, had) {
      rejoinArgs = { commandId, had };
      return base.joinCommand(target, commandId, had);
    },
  });

  const swarm = createHumWithProvider(flaky, { simulated: true, idleMs: 0, warn: () => {} });
  try {
    const room = await swarm.room("flaky");
    const res = await room.run("echo start; sleep 0.1; echo finish");
    assert.equal(res.code, 0);
    assert.equal(res.output, "start\nfinish\n");
    assert.ok(rejoinArgs !== null, "joinCommand was not called after lost stream");
    assert.equal(rejoinArgs.had, 6, "expected rejoin from exact byte offset after 'start\\n'");
  } finally {
    await swarm.close();
  }
});

test("meter tracks exact GiB-minutes awake vs always-on with zero money/energy fields", async () => {
  let clock = 0;
  const server = new MemoryServer({ now: () => clock });
  const swarm = createHumWithProvider(new MemoryProvider(server), { simulated: true, now: () => clock, idleMs: 0, warn: () => {} });
  try {
    const a = await swarm.room("a", { size: "small" }); // 2 GiB
    clock += 60_000; // 1 minute awake => 2 GiB-min awake, 2 GiB-min always-on
    await a.sleep();
    clock += 60_000; // 1 minute asleep => 2 GiB-min awake, 4 GiB-min always-on
    const mid = swarm.meter();
    assert.equal(mid.rooms, 1);
    assert.equal(mid.awake, 0);
    assert.equal(mid.memoryAwake, 0);
    assert.equal(mid.memoryAlwaysOn, 2 * GIB);
    assert.equal(mid.gbMinutes, 2);
    assert.equal(mid.gbMinutesAlwaysOn, 4);
    assert.equal(mid.sleeps, 1);
    assert.equal(mid.wakes, 0);

    await a.wake();
    clock += 30_000; // 0.5 minute awake => 3 GiB-min awake, 5 GiB-min always-on
    const end = swarm.meter();
    assert.equal(end.awake, 1);
    assert.equal(end.wakes, 1);
    assert.equal(end.gbMinutes, 3);
    assert.equal(end.gbMinutesAlwaysOn, 5);
    assert.deepEqual(Object.keys(end).sort(), [
      "awake",
      "gbMinutes",
      "gbMinutesAlwaysOn",
      "memoryAlwaysOn",
      "memoryAwake",
      "rooms",
      "sleeps",
      "wakes",
    ]);
  } finally {
    await swarm.close();
  }
});

test("missing credentials throws HumError('unreachable') with actionable hint", async () => {
  const savedEndpoint = process.env["HUM_ENDPOINT"];
  const savedKey = process.env["HUM_API_KEY"];
  delete process.env["HUM_ENDPOINT"];
  delete process.env["HUM_API_KEY"];
  try {
    await assert.rejects(
      hum({}),
      (err) => err instanceof HumError && err.code === "unreachable" && err.hint.includes("HUM_ENDPOINT") && err.hint.includes("local: true"),
    );
  } finally {
    if (savedEndpoint !== undefined) process.env["HUM_ENDPOINT"] = savedEndpoint;
    if (savedKey !== undefined) process.env["HUM_API_KEY"] = savedKey;
  }
});

test("ImageManager pins OCI image tags to digest on first use and prepares plain image once", async () => {
  const fake = new FakeVirtax();
  const client = fake.client();
  const resolvedDigest = "sha256:" + "a".repeat(64);
  let ociCalls = 0;
  let prepareCalls = 0;

  const origOci = client.image.oci;
  client.image.oci = async (refOrDisk, opts) => {
    if (typeof refOrDisk === "string") {
      ociCalls += 1;
      const disk = await client.disk.fromImage(refOrDisk);
      await client.waitForReady(disk);
      return { kind: "oci", disk: disk.id, reference: refOrDisk, digest: resolvedDigest, defaults: { command: [], args: [], env: {} } };
    }
    return origOci(refOrDisk, opts);
  };

  // Allow the plain-image preparation script to succeed on FakeVirtax's tiny shell.
  const origSpawn = client.machine.spawn;
  client.machine.spawn = async (machine, words, opts) => {
    if (words.some((w) => typeof w === "string" && w.includes("useradd -m room"))) {
      prepareCalls += 1;
      return origSpawn(machine, ["true"], opts);
    }
    return origSpawn(machine, words, opts);
  };

  const provider = new VirtaxProvider(client);
  const manager = new ImageManager(provider, { client, simulated: false });

  const first = await manager.resolve("docker.io/library/node:24.24.0-trixie");
  assert.equal(first.digest, resolvedDigest);
  assert.equal(first.reference, `docker.io/library/node@${resolvedDigest}`);
  assert.equal(ociCalls, 1);
  assert.equal(prepareCalls, 1);
  assert.equal((await provider.template(first.toolset))?.ready, true);

  // Second resolve uses cache without re-pulling or re-preparing.
  const second = await manager.resolve("docker.io/library/node:24.24.0-trixie");
  assert.deepEqual(second, first);
  assert.equal(ociCalls, 1);
  assert.equal(prepareCalls, 1);
});

test("Node < 24 exits with a crisp one-line error", (t) => {
  const probe = spawnSync("/opt/nvm/current/bin/node", ["-v"], { encoding: "utf8" });
  if (probe.status !== 0 || !/^v(1\d|2[0-3])\./.test(probe.stdout.trim())) {
    t.skip("no Node < 24 binary available to test version guard");
    return;
  }
  const cli = spawnSync("/opt/nvm/current/bin/node", [new URL("../dist/cli.js", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr.trim(), /^hum requires Node\.js 24 or newer \(found v22\./);
  assert.equal(cli.stderr.trim().split("\n").length, 1);
});

test("two hum controllers on one wireBench persist room and swarm labels across close/restart", async () => {
  const bench = await wireBench();
  const sharedProvider = (provider) =>
    new Proxy(provider, {
      get(target, prop) {
        if (prop === "close") return async () => {};
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  try {
    // First controller creates "coder" in swarm "alpha" and closes.
    const swarm1 = createHumWithProvider(sharedProvider(bench.provider), {
      swarm: "alpha",
      simulated: true,
      silent: true,
      warn: () => {},
    });
    const coder1 = await swarm1.room("coder", { size: "small" });
    await coder1.write("notes.txt", "from-controller-1\n");
    const firstRun = await coder1.run(["cat", "/workspace/notes.txt"]);
    assert.equal(firstRun.code, 0);
    assert.match(firstRun.output, /from-controller-1/);
    await swarm1.close();

    // Another swarm on the same server must not leak into "alpha"'s rooms().
    const otherSwarm = createHumWithProvider(sharedProvider(await bench.again()), {
      swarm: "beta",
      simulated: true,
      silent: true,
      warn: () => {},
    });
    await otherSwarm.room("outsider", { size: "small" });
    await otherSwarm.close();

    // Second controller on the same wireBench starts empty, discovers "coder", sleeps, wakes, copies, and passes.
    const provider2 = sharedProvider(await bench.again());
    let listCalls = 0;
    const countingProvider2 = new Proxy(provider2, {
      get(target, prop) {
        if (prop === "list") {
          return async () => {
            listCalls += 1;
            return target.list();
          };
        }
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const swarm2 = createHumWithProvider(countingProvider2, {
      swarm: "alpha",
      simulated: true,
      silent: true,
      warn: () => {},
    });

    // Direct lookup by name (create: false) must not call provider.list().
    const coderDirect = await swarm2.room("coder", { create: false });
    assert.equal(listCalls, 0, "direct room lookup should observe by name, not call provider.list()");
    assert.equal(coderDirect.name, "coder");
    await assert.rejects(
      swarm2.room("does-not-exist", { create: false }),
      (err) => err instanceof SrcHumError && err.code === "not_found",
    );
    assert.equal(listCalls, 0);

    // rooms() discovers only "alpha" rooms, excluding "beta"'s "outsider".
    const listedBefore = await swarm2.rooms();
    assert.deepEqual(
      listedBefore.map((r) => ({ name: r.name, state: r.state })),
      [{ name: "coder", state: "awake" }],
    );

    await coderDirect.sleep();
    const listedAsleep = await swarm2.rooms();
    assert.deepEqual(
      listedAsleep.map((r) => ({ name: r.name, state: r.state })),
      [{ name: "coder", state: "asleep" }],
    );

    const woke = await coderDirect.wake();
    assert.equal(woke.sameBoot, true);

    const reviewer = await swarm2.copy("coder", "reviewer");
    assert.equal(reviewer.name, "reviewer");
    await reviewer.write("fix.patch", "diff --git a/notes.txt b/notes.txt\n");
    await swarm2.pass("reviewer", "coder", ["fix.patch"], "handoff across controllers");

    const passed = Buffer.from(await coderDirect.read("fix.patch")).toString("utf8");
    assert.equal(passed, "diff --git a/notes.txt b/notes.txt\n");
    await swarm2.close();

    // Third controller verifies forked room "reviewer" also persisted its name and swarm labels.
    const swarm3 = createHumWithProvider(sharedProvider(await bench.again()), {
      swarm: "alpha",
      simulated: true,
      silent: true,
      warn: () => {},
    });
    const listedAfterCopy = await swarm3.rooms();
    assert.deepEqual(
      listedAfterCopy.map((r) => r.name),
      ["coder", "reviewer"],
    );
    await swarm3.close();
  } finally {
    await bench.close();
  }
});

test("idle or capacity sleep aborts inside the turn when a run starts while observe is open", async () => {
  const server = new MemoryServer({ memoryBytes: 8 * GIB });
  const base = new MemoryProvider(server);

  let holdNextObserve = false;
  let observeEnteredResolve;
  const observeEntered = new Promise((resolve) => { observeEnteredResolve = resolve; });
  let releaseObserve;
  const observeGate = new Promise((resolve) => { releaseObserve = resolve; });
  let sleepCalls = 0;

  const fakeProvider = new Proxy(base, {
    get(target, prop) {
      if (prop === "observe") {
        return async (computerId) => {
          if (holdNextObserve) {
            holdNextObserve = false;
            observeEnteredResolve();
            await observeGate;
          }
          return target.observe(computerId);
        };
      }
      if (prop === "sleep") {
        return async (t, op) => {
          sleepCalls += 1;
          return target.sleep(t, op);
        };
      }
      const value = target[prop];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  const swarm = createHumWithProvider(fakeProvider, { swarm: "race", simulated: true, silent: true });
  const sleepEvents = [];
  swarm.on("sleep", (e) => sleepEvents.push(e));

  try {
    const coder = await swarm.room("coder", { size: "small", idleMs: 50 });
    // Arm the observe gate so the idle sleep's observe() call pauses inside the room's turn.
    holdNextObserve = true;
    await observeEntered;

    // Start a run that stays active while observe() is released with the turn in hand.
    const runPromise = coder.run(["sleep", "0.12"]);
    await wait(15);
    releaseObserve();

    const res = await runPromise;
    assert.equal(res.code, 0);
    assert.equal(sleepCalls, 0, "idle sleep must abort without calling provider.sleep when a run started");
    assert.equal(sleepEvents.length, 0);

    // Manual sleep still works as before.
    await coder.sleep();
    assert.equal(sleepCalls, 1);
    assert.equal(sleepEvents.length, 1);
    assert.equal(sleepEvents[0].reason, "manual");
  } finally {
    await swarm.close();
  }
});
