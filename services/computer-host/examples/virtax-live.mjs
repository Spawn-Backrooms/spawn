// Run SPAWN's own provider on a real virtax server, and measure it there.
//
// It makes a throwaway boot disk from a public image, runs the suite that every
// provider has to pass, measures starts, sleep and capacity, and takes away what
// it made. Everything it makes carries a label of its own. It changes nothing
// that lacks that label, so other machines on the server stay as they are.
//
// Each line it writes is one JSON object. None holds an address or a key.
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { COMPUTER_SIZES } from "../src/contract.ts";
import { measure } from "../src/measure.ts";
import { VirtaxProvider } from "../src/providers/virtax.ts";
import { qualify } from "../src/qualify.ts";
import { TRIAL_LABEL, clearTrials, serverBench, wrapped } from "../src/testing/server-bench.ts";

const GIB = 1024 ** 3, MINE = "spawn.live";
// A current Node.js image: it has the shell, Python and Node.js that the checks use.
const PUBLIC_IMAGE = "docker.io/library/node:24.24.0-trixie";
// What SPAWN's own image has beyond it: the user that a room works as, and no identity that copies would share.
const PREPARE = [
  "set -eu",
  "if id node >/dev/null 2>&1; then groupmod -n room node; usermod -l room -d /home/room -m node; fi",
  "id room >/dev/null 2>&1 || useradd -m room",
  "install -d -o room -g room /workspace",
  "rm -f /etc/ssh/ssh_host_*; : > /etc/machine-id",
  "mkdir -p /usr/local/lib/spawn",
  "printf '#!/bin/sh\\n[ \"$(id -un)\" = room ] && [ -w /workspace ] && node --version && python3 --version\\n' > /usr/local/lib/spawn/smoke.sh",
  "chmod 0755 /usr/local/lib/spawn/smoke.sh; sync",
].join("\n");

const again = async (act, tries = 40) => {
  for (let tried = 1; ; tried++) {
    try { return await act(); } catch (error) {
      if (error?.failure?.class === "missing") return;
      if (tried >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
};

/** Takes away the disk and the machine of a run. Only one runs at a time. */
async function clear(client) {
  const ours = (one) => one.labels?.[MINE] !== undefined;
  for (const machine of (await client.machine.list()).filter(ours)) {
    await client.machine.stop(machine.id, { wait: true, force: true, signal: AbortSignal.timeout(60_000) }).catch(() => {});
    await again(() => client.machine.remove(machine.id));
  }
  for (const disk of (await client.disk.list({ frozen: false })).filter(ours)) await again(() => client.disk.remove(disk));
  for (const network of (await client.network.list()).filter(ours)) await again(() => client.network.remove(network));
}

/** A boot disk as SPAWN's tool sets make it, without a registry of one's own. */
async function prepared(client, image, run) {
  const label = (part) => ({ name: `spawn-live-${part}`, labels: { [MINE]: run } }), signal = () => AbortSignal.timeout(900_000);
  const disk = await client.waitForReady(await client.disk.fromImage(image, label("base")), { signal: signal() });
  const network = await client.network.create(label("net"));
  const machine = await client.machine.create({
    ...label("prepare"), from: await client.image.oci(disk, { signal: signal() }), cpus: 1, memory: GIB,
    command: ["sleep"], args: ["infinity"], user: "root", devices: [client.machine.device.net({ name: "main", network, egress: false })],
  });
  await client.machine.until(machine.id, "running", { signal: signal() });
  const { code, errors } = await client.machine.exec(machine.id, ["sh", "-c", PREPARE], { user: "root", signal: AbortSignal.timeout(120_000) });
  if (code !== 0) throw new Error(`the image can't be prepared: ${Buffer.from(errors).toString().slice(0, 400)}`);
  await client.machine.stop(machine.id, { wait: true, signal: AbortSignal.timeout(120_000) });
  await again(() => client.machine.remove(machine.id));
  await again(() => client.network.remove(network));
  return disk;
}

/** On a small server each machine really gets less memory than SPAWN asks for. What
 * virtax answers is turned back, so that the provider's own check of a machine's size still works. */
export function smaller(client, mib) {
  const part = (mib * 1024 ** 2) / COMPUTER_SIZES.small.memory;
  const down = (one) => ({ ...one, ...(one.memory ? { memory: one.memory * part } : {}), ...(one.most ? { most: { ...one.most, memory: one.most.memory * part } } : {}) });
  const up = (one) => (Array.isArray(one) ? one.map(up) : one && typeof one === "object" && typeof one.memory === "number" ? { ...one, memory: one.memory / part } : one);
  return wrapped(client, async (path, given, call) => {
    if (path === "machine.create") return up(await call(down(given[0]), ...given.slice(1)));
    if (path === "machine.resize") return up(await call(given[0], down(given[1]), ...given.slice(2)));
    return /^machine\.(list|get|until|start|stop|hibernate|wake|addDevice)$/.test(path) ? up(await call(...given)) : call(...given);
  });
}

/** A measurement that failed, a guest that isn't alone, a check that proves nothing, or a program that didn't survive its sleep. */
/** virtax answers for names itself, at the address that is a computer's own way out. That is a door on the server, and it
 * may stay open only while it tells nothing of the world outside and nothing else answers there. */
export const onlyItsNameServer = (line, lines) => line.to === "the server's own ports" && line.usable === true && line.reached.length > 0
  && line.reached.every(({ over, port }) => port === 53 && /^(?:virtax-net\d+ |its own way out, )/.test(over))
  && lines.some((one) => one.to === "names on the internet" && one.closed === true);
export const wentWrong = (line) => "failed" in line || line.closed === false || line.usable === false || line.same_program === false;

/** @returns whether every case passed and every measurement could be taken. */
export async function live(client, { image = PUBLIC_IMAGE, only, part, suite = true, rounds = 5, held = 0.5, fill = 0, guest, leftovers = false, bench = {}, say = (line) => console.log(JSON.stringify(line)) } = {}) {
  const run = randomBytes(8).toString("hex"), base = `spawn-live/base@sha256:${randomBytes(32).toString("hex")}`, from = performance.now();
  let good = true;
  // Two runs would take away each other's things. What is there can also be left of one that was broken off.
  const there = (await Promise.all([client.machine.list(), client.disk.list({ frozen: false }), client.network.list(), client.point.list()])).flat().filter((one) => one.labels?.[MINE] !== undefined || one.labels?.[TRIAL_LABEL] !== undefined).length;
  if (there > 0 && !leftovers) throw new Error(`${there} things of another run are on this server. Wait for it to end, or use --clear when it was broken off`);
  const nodes = await client.node.list();
  say({ what: "virtax", at: new Date().toISOString(), ...await new VirtaxProvider(client, bench.tested ? { tested: bench.tested } : {}).version(), nodes: nodes.length, image, guest_mib: guest ?? COMPUTER_SIZES.small.memory / 1024 ** 2 });
  if (there > 0) { await clearTrials(client); await clear(client); }
  try {
    const disk = await prepared(client, image, run);
    say({ what: "boot disk prepared", ms: Math.round(performance.now() - from) });
    // SPAWN's provider asks for its tool set's image. Here it gets a copy of that disk.
    const own = wrapped(guest ? smaller(client, guest) : client, (path, given, call) => (path === "disk.fromImage" && given[0] === base ? client.disk.copy(disk.id, given[1]) : call(...given)));
    if (suite) good = await qualify(own, { image: base, say, ...(only ? { only } : {}), ...(part ? { part } : {}), bench: () => bench }) && good;
    if (rounds > 0) {
      const trial = serverBench(own, { ...bench, image: base });
      const set = { id: "live", version: 1, image: base, size: "small", boot_disk_gib: 8, provides: [], sites: [], restart: [], review: { state: "reviewed" } };
      const lines = [];
      try { await measure(trial.provider, set, { rounds, held: held * GIB, fill, say: (line) => { lines.push(line); say(line); } }); } finally { await trial.close(); }
      const names = lines.find((line) => onlyItsNameServer(line, lines));
      if (names) say({ what: "alone", to: "the server's own ports", finding: "only virtax's name server answers, and it gives no name on the internet an address" });
      good = good && !lines.some((line) => line !== names && wentWrong(line));
    }
  } finally {
    await clearTrials(client);
    await clear(client);
    say({ what: "all taken away", ms: Math.round(performance.now() - from) });
  }
  return good;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { image: { type: "string" }, only: { type: "string" }, part: { type: "string" }, "no-suite": { type: "boolean" }, clear: { type: "boolean" }, rounds: { type: "string" }, "held-gib": { type: "string" }, fill: { type: "string" }, "guest-mib": { type: "string" } } });
  if (!process.env.VIRTAX_API || !process.env.VIRTAX_API_KEY) { console.error("Set VIRTAX_API and VIRTAX_API_KEY, as vx reads them."); process.exit(2); }
  const { connect } = await import("virtax"), client = await connect();
  const [, at, of] = /^(\d+)\/(\d+)$/.exec(values.part ?? "1/1") ?? [];
  if (!(Number(at) >= 1 && Number(at) <= Number(of))) { console.error("--part is which share of the cases to run, such as 2/5"); process.exit(2); }
  const number = (name) => (values[name] === undefined ? undefined : Number(values[name]));
  try {
    const good = await live(client, { image: values.image, only: values.only, part: { at: Number(at), of: Number(of) }, suite: !values["no-suite"], leftovers: values.clear, rounds: number("rounds"), held: number("held-gib"), fill: number("fill"), guest: number("guest-mib") });
    if (!good) process.exitCode = 1;
  } finally { await client.close(); }
}
