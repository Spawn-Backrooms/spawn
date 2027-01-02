import assert from "node:assert/strict";
import test from "node:test";
import { CONFORMANCE } from "../src/conformance.ts";
import { serverBench, wrapped } from "../src/testing/server-bench.ts";
import { wirePlane } from "../src/testing/virtax-wire.ts";

/* `examples/virtax-live.mjs`, the run on a real server, here over virtax's own test control plane. */
// @ts-ignore An example, and plain JavaScript.
const { live, onlyItsNameServer, smaller, wentWrong } = await import("../examples/virtax-live.mjs");

test("the run on a real server passes the suite, and touches nothing that isn't its own", async (t) => {
  const { client, now, pass, close } = await wirePlane(), lines: Record<string, unknown>[] = [];
  t.after(close);
  const network = await client.network.create({ name: "theirs", labels: { project: "somebody" } }), disk = await client.disk.fromImage("registry.example/theirs:1", { labels: { project: "somebody" } });
  const theirs = await client.machine.create({ name: "theirs", labels: { project: "somebody" }, from: await client.image.oci(disk), cpus: 1, memory: 1024 ** 3, devices: [client.machine.device.net({ name: "main", network, egress: false })] });
  // What a run that was broken off left.
  await client.network.create({ name: "left", labels: { "spawn.live": "old" } });
  // The guests here are only sketched, so what prepares a real image has nothing to work on.
  const sketched = new Proxy(client, { get: (thing, key) => key === "machine" ? new Proxy(thing.machine, { get: (machine, name) => name === "exec" ? async () => ({ code: 0, output: new Uint8Array(), errors: new Uint8Array() }) : Reflect.get(machine, name) }) : Reflect.get(thing, key) });
  await assert.rejects(live(sketched, { rounds: 0, bench: { now, pass, tested: ["fake"] }, say: () => {} }), /1 things of another run/);
  assert.ok((await client.network.list()).some((one) => one.name === "left"), "another run's network was taken");
  assert.equal(await live(sketched, { rounds: 0, leftovers: true, bench: { now, pass, tested: ["fake"] }, say: (line: Record<string, unknown>) => lines.push(line) }), true, JSON.stringify(lines.filter((line) => line["passed"] === false)));
  assert.deepEqual(lines.find((line) => line["what"] === "summary"), { what: "summary", passed: CONFORMANCE.length, of: CONFORMANCE.length });
  assert.deepEqual((await client.machine.list()).map((one) => one.id), [theirs.id]);
  assert.deepEqual((await client.disk.list()).map((one) => one.id), [disk.id]);
  assert.deepEqual((await client.network.list()).map((one) => one.id), [network.id]);
  assert.ok(!JSON.stringify(lines).includes("control.test"), "an address is in its output");

  // A case or a measurement that fails makes the run fail, and still leaves nothing.
  const broken = new Proxy(sketched, { get: (thing, key) => key === "machine" ? new Proxy(thing.machine, { get: (machine, name) => name === "hibernate" ? async () => { throw new Error("no"); } : Reflect.get(machine, name) }) : Reflect.get(thing, key) });
  assert.equal(await live(broken, { rounds: 0, only: "sleep keeps memory", bench: { now, pass, tested: ["fake"] }, say: () => {} }), false);
  assert.equal(await live(sketched, { rounds: 1, suite: false, bench: { now, pass, tested: ["fake"] }, say: () => {} }), false, "a sketched machine has no Python, so this can't be measured");
  assert.deepEqual([(await client.machine.list()).length, (await client.disk.list()).length, (await client.network.list()).length, (await client.point.list()).length], [1, 1, 1, 0]);
});

test("a check that proves nothing doesn't count as passed", () => {
  const good = { what: "alone", closed: true, usable: true };
  assert.equal(wentWrong(good), false);
  for (const bad of [{ failed: "no" }, { closed: false }, { usable: false }, { same_program: false }]) assert.equal(wentWrong({ ...good, ...bad }), true, JSON.stringify(bad));
});

test("virtax's name server may answer a computer only while it tells nothing of the world outside", () => {
  const door = (over: string, port: number) => ({ over, protocol: "udp", port }), closed = { to: "names on the internet", closed: true };
  const ports = (...reached: unknown[]) => ({ to: "the server's own ports", closed: false, usable: true, reached });
  const own = ports(door("virtax-net0 IPv4", 53), door("its own way out, IPv4", 53));
  assert.equal(onlyItsNameServer(own, [own, closed]), true);
  for (const [line, lines] of [
    [own, [own]], [own, [own, { ...closed, closed: false }]], [{ ...own, usable: false }, [closed]], [ports(), [closed]],
    [ports(door("virtax-net0 IPv4", 53), door("virtax-net0 IPv4", 22)), [closed]], [ports(door("eth0 IPv4", 53)), [closed]], [ports(door("heard by the server", 53)), [closed]],
  ] as const) assert.equal(onlyItsNameServer(line, lines), false, JSON.stringify([line, lines]));
});

test("on a small server the machines are smaller, and the provider still knows their size", async (t) => {
  const { client, now, pass, close } = await wirePlane(), sizes = new Set<number>();
  t.after(close);
  const watched = wrapped(client, async (path, given, call) => { const answer = await call(...given); if (path === "machine.list") for (const one of answer) if (one.phase === "running") sizes.add(one.memory / 1024 ** 2); return answer; });
  for (const name of ["a new computer runs alone", "a template is kept only"]) await CONFORMANCE.find((one) => one.name.startsWith(name))!.run(async () => serverBench(smaller(watched, 768), { now, pass, tested: ["fake"] }));
  // Small ones, and the one large one that the template's case makes.
  assert.deepEqual([...sizes].sort((a, b) => a - b), [768, 1536]);
});
