import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { formsOf } from "../../computer-gateway/src/hide.ts";
import { COMPUTER_SCHEMA, type ComputerLeases } from "../src/contract.ts";
import { NAME, planted, search, type Needle } from "../src/planted.ts";
import { TOOLSET } from "../src/testing/host-bench.ts";

const python = (() => { try { execFileSync("python3", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = !python && !process.env["CI"] ? "there is no python3 here" : false;
const folder = (t: TestContext) => { const dir = mkdtempSync(join(tmpdir(), "planted-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

test("a search finds a word wherever it is, also between two parts, and in every form", (t) => {
  const dir = folder(t), key = "key-" + randomBytes(24).toString("base64url"), needles: Needle[] = [{ what: "key", forms: formsOf(key) }, { what: "mark", forms: [Buffer.from("mark-1234")] }], part = 1_000;
  mkdirSync(join(dir, "deep", "er"), { recursive: true });
  // The longest of its forms needs the most of the part before.
  const longest = Buffer.from(key).toString("hex");
  for (let at = part - longest.length - 5; at <= part + 5; at++) {
    const bytes = Buffer.alloc(3 * part); bytes.write(longest, at);
    writeFileSync(join(dir, "deep", "er", "disk"), bytes);
    assert.deepEqual(search([dir], needles, undefined, part).found, [{ what: "key", file: join(dir, "deep", "er", "disk"), at }]);
  }
  for (const form of [Buffer.from(key).toString("base64"), Buffer.from(`ab${key}cd`).toString("base64"), Buffer.from(key).toString("hex")]) {
    writeFileSync(join(dir, "deep", "er", "disk"), `{"a":"${form}"}`);
    assert.equal(search([dir], needles, undefined, part).found.length, 1, form);
  }
  writeFileSync(join(dir, "deep", "er", "disk"), key.slice(1)); writeFileSync(join(dir, "end"), Buffer.concat([Buffer.alloc(part * 2 - 9), Buffer.from("mark-1234")]));
  symlinkSync(join(dir, "end"), join(dir, "link"));
  const { found, files, bytes } = search([dir], needles, undefined, part);
  assert.deepEqual([found, files, bytes], [[{ what: "mark", file: join(dir, "end"), at: part * 2 - 9 }], 2, part * 2 + key.length - 1]);
  assert.throws(() => search([join(dir, "nowhere")], needles), /ENOENT/);
});

/** A server whose disks are a folder. The program really runs, and its memory is written there when its computer sleeps. */
async function server(t: TestContext, change: { leaks?: (key: string, dir: string) => void; refuses?: string; forgets?: "memory" | "both"; says?: string } = {}) {
  const dir = folder(t), asked: string[] = [], states: string[] = [];
  let run: ChildProcess | null = null, output = Buffer.alloc(0), key = "";
  const site = createServer((request, response) => { asked.push(request.url!); response.writeHead(change.refuses ? 403 : 404, change.refuses ? { "x-spawn-gateway": change.refuses } : {}).end("no"); });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  t.after(() => { site.closeAllConnections(); site.close(); run?.kill("SIGKILL"); });
  const now = () => new Date().toISOString();
  const call = async (method: string, path: string, value: any): Promise<unknown> => {
    if (path === "/v1/leases") { const { leases } = value as ComputerLeases; key = leases[0]!.keys[0]!.value; change.leaks?.(key, dir); return { schema: COMPUTER_SCHEMA, answers: [{ computer_id: leases[0]!.computer_id, state: "taken" }] }; }
    if (path.endsWith("/commands")) {
      const { command_id, words } = value.input;
      if (!run) {
        run = spawn(words[0], change.says === undefined ? words.slice(1) : ["-c", change.says], { cwd: dir, env: { ...process.env, SPAWN_GATEWAY: `http://127.0.0.1:${(site.address() as AddressInfo).port}` }, stdio: ["ignore", "pipe", "inherit"] });
        run.stdout!.on("data", (part: Buffer) => { output = Buffer.concat([output, part]); });
        // As the journal does.
        writeFileSync(join(dir, "journal"), JSON.stringify(value));
      }
      const ended = run.exitCode !== null;
      return { schema: COMPUTER_SCHEMA, command_id, state: ended ? "exited" : "running", exit_code: ended ? run.exitCode : null, signal: null, started_at: now(), ended_at: ended ? now() : null, untrusted_output: output.toString("base64"), from: 0, next: output.byteLength, cut: 0, more: false };
    }
    assert.equal(method, "PUT");
    const { operation } = value, { wanted } = operation.input;
    if (states.at(-1) !== wanted) states.push(wanted);
    if (wanted === "asleep") {
      if (!change.forgets) writeFileSync(join(dir, "memory"), memoryOf(run!.pid!));
      if (change.forgets === "both") rmSync(join(dir, "mark"));
    }
    return { schema: COMPUTER_SCHEMA, computer_id: operation.computer_id, generation: 1, revision: 1, lease_generation: 1, seen: wanted, seen_at: now(), server: "srv_one", saved_copy: null, last_used_at: null, changed_at: null, commands_running: 0, filled: true, operation: { op_id: operation.op_id, state: "done", problem: null }, problem: null };
  };
  const lines: Record<string, unknown>[] = [];
  return { states, asked, lines, dir, run: (path = "/left-pad") => planted({ call }, { toolset: TOOLSET, site: "registry.npmjs.org", path, pace: 5, patience: 20_000, say: (line) => lines.push(line), look: (needles) => search([dir], needles) }) };
}
/** All that a program may write to, as a sleeping machine's memory would be on a disk. */
function memoryOf(pid: number): Buffer {
  const parts: Buffer[] = [], file = openSync(`/proc/${pid}/mem`, "r");
  for (const line of readFileSync(`/proc/${pid}/maps`, "utf8").split("\n")) {
    const [, from, to, rest] = /^([0-9a-f]+)-([0-9a-f]+) rw.. \S+ \S+ \d+\s*(.*)$/.exec(line) ?? [];
    if (from === undefined || rest!.startsWith("/")) continue;
    const bytes = Buffer.alloc(Math.min(parseInt(to!, 16) - parseInt(from, 16), 64 * 1024 ** 2));
    try { readSync(file, bytes, 0, bytes.byteLength, parseInt(from, 16)); parts.push(bytes); } catch { /* not all of it can be read */ }
  }
  closeSync(file);
  return Buffer.concat(parts);
}

test("a key that is nowhere passes, because both marks are found", { skip }, async (t) => {
  const one = await server(t);
  await one.run();
  assert.deepEqual(one.states, ["awake", "asleep", "removed"]);
  assert.deepEqual(one.asked, [`/keys/${NAME}/left-pad`, `/keys/${NAME}/left-pad`]);
  assert.deepEqual(one.lines[0], { check: "planted", site: "registry.npmjs.org", answered: 404 });
  const files = (one.lines[1]!["found"] as { what: string; file: string }[]).map(({ what, file }) => `${what}: ${file.slice(one.dir.length + 1)}`);
  assert.ok(files.includes("the mark in a file: mark") && files.includes("the mark in memory: memory"), files.join());
  // What the journal keeps of the command isn't taken for a mark.
  assert.ok(!files.some((one) => one.endsWith("journal")));
});
test("a key that is somewhere, or a search that proves nothing, doesn't pass, and the computer goes all the same", { skip }, async (t) => {
  const fails = async (change: Parameters<typeof server>[1], why: RegExp, path?: string) => { const one = await server(t, change); await assert.rejects(one.run(path), why); assert.equal(one.states.at(-1), "removed"); };
  await fails({ leaks: (key, dir) => writeFileSync(join(dir, "log"), `x-made-up-key: ${key}`) }, /^Wrong: the key is in \S+log at 15$/);
  await fails({ leaks: (key, dir) => writeFileSync(join(dir, "log"), Buffer.from(`{"key":"${key}"}`).toString("base64")) }, /the key is in \S+log at/);
  await fails({ forgets: "memory" }, /the mark in memory wasn't found/);
  await fails({ forgets: "both" }, /the mark in a file wasn't found/);
  await fails({ refuses: "KEY_NOT_ALLOWED" }, /the gateway refused the key: KEY_NOT_ALLOWED, KEY_NOT_ALLOWED/);
  await fails({ says: "print('no gateway')" }, /the program ended: no gateway/);
});
