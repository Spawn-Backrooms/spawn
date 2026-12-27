import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, constants, lstatSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { formsOf } from "../../computer-gateway/src/hide.ts";
import { Wrong } from "./checks.ts";
import { COMPUTER_SCHEMA, commandHasEnded, makeOperation, readCommandView, readLeaseAnswers, readReport, type CommandInput, type ComputerReport, type DesiredComputer } from "./contract.ts";
import type { Caller } from "./cuts.ts";
import { Driver } from "./drive.ts";

/** The third of the ten checks in `docs/backroom-computers.md`: a made-up key that a
 * room may use is found nowhere on the server.
 *
 * A program in the computer uses the key through the gateway, as an agent does. It
 * also makes two marks of its own, one in a file and one only in its memory. Then
 * the computer sleeps, so its memory lies on the server's disk too, and everything
 * there is searched. Both marks have to turn up, or a key wouldn't either. */
export const NAME = "made-up";
const id = (kind: string) => `${kind}_${randomBytes(12).toString("hex")}`;
const rest = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function hold(fine: unknown, detail: string): asserts fine { if (!fine) throw new Wrong(detail); }

/** Runs in the computer. It is told its marks back to front, so that whoever keeps what it was told doesn't keep a mark. */
export const USE = `import os,sys,time,urllib.request,urllib.error
file,memory=[bytearray(one[::-1],'ascii')*64 for one in sys.argv[1:3]]
with open('mark','wb') as f: f.write(file); f.flush(); os.fsync(f.fileno())
file[:]=bytes(len(file))
ask=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def go():
  try: a=ask.open(os.environ['SPAWN_GATEWAY']+'/keys/'+sys.argv[3],timeout=30)
  except urllib.error.HTTPError as e: a=e
  a.read(); return a.headers.get('x-spawn-gateway') or a.status
print('used',go(),go(),flush=True)
while True: time.sleep(1); memory[0]=memory[0]
`;

export interface Needle { what: string; forms: readonly Buffer[] }
export interface Found { what: string; file: string; at: number }
/** Looks for all of them in every file and disk under these paths. What can't be read is an error, not a clean file. */
export function search(paths: readonly string[], needles: readonly Needle[], say: (bytes: number) => void = () => {}, part = 4 * 1024 * 1024): { found: Found[]; files: number; bytes: number } {
  const longest = Math.max(...needles.flatMap((one) => one.forms.map((form) => form.byteLength))), room = Buffer.alloc(longest + part), empty = Buffer.alloc(room.byteLength), found: Found[] = [];
  let files = 0, bytes = 0, told = 0;
  const look = (path: string, first: boolean): void => {
    let about;
    try { about = lstatSync(path); } catch (error) { if (!first && (error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
    if (about.isDirectory()) { for (const name of readdirSync(path)) look(join(path, name), false); return; }
    if (!about.isFile() && !about.isBlockDevice()) return;
    let file: number;
    // Logs and sockets come and go while it looks.
    try { file = openSync(path, constants.O_RDONLY | constants.O_NOATIME); } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (!first && code === "ENOENT") return;
      if (code !== "EPERM") throw error;
      file = openSync(path, "r");
    }
    files++;
    const here = new Set<string>();
    try {
      for (let at = 0, kept = 0; ;) {
        const read = readSync(file, room, kept, part, at);
        if (read === 0) break;
        const all = room.subarray(0, kept + read);
        // Most of a disk was never written.
        if (!all.equals(empty.subarray(0, all.byteLength))) for (const { what, forms } of needles) for (const form of forms) {
          const place = all.indexOf(form);
          if (place >= 0 && !here.has(what)) { here.add(what); found.push({ what, file: path, at: at - kept + place }); }
        }
        at += read; bytes += read;
        const next = Math.min(longest - 1, all.byteLength);
        room.copy(room, 0, all.byteLength - next, all.byteLength); kept = next;
        if (bytes - told >= 20 * 1024 ** 3) { told = bytes; say(bytes); }
      }
    } finally { closeSync(file); }
  };
  for (const path of paths) look(path, true);
  return { found, files, bytes };
}

export interface PlantOptions {
  toolset: DesiredComputer["toolset"];
  /** Where the key is used, as an owner would name it. */
  site: string; path: string;
  /** Everything on the server that a key could end up in. */
  look: (needles: readonly Needle[]) => ReturnType<typeof search>;
  patience?: number; pace?: number;
  say?: (line: Record<string, unknown>) => void;
}
/** Resolves when both marks were found and the key wasn't. Its computer goes in any case. */
export async function planted(host: Caller, given: PlantOptions): Promise<void> {
  const { say = () => {}, patience = 300_000, pace = 50 } = given, computer_id = id("cmp"), generation = 1, path = `/v1/computers/${computer_id}`, value = `key-${randomBytes(24).toString("base64url")}`;
  const mark = () => `mark-${randomBytes(16).toString("hex")}`, inFile = mark(), inMemory = mark(), back = (word: string) => [...word].reverse().join("");
  const about = () => ({ op_id: id("op"), computer_id, generation, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() });
  const want = async (wanted: DesiredComputer["wanted"], from: "empty" | "keep"): Promise<void> => {
    const operation = makeOperation<DesiredComputer>("ensure", { ...about(), input: { wanted, restart: false, lease_generation: 1, toolset: given.toolset, size: "small", rules: { sites: [], keys: [NAME] }, workspace: { from, saved_copy: null }, cloned_from: null, lose_unsaved: true, only_idle: false } }), until = performance.now() + patience;
    let report: ComputerReport;
    while (!["done", "failed", "refused"].includes((report = readReport(await host.call("PUT", path, { operation, place: null }))).operation?.state ?? "")) { hold(performance.now() < until, `it isn't ${wanted} in time`); await rest(pace); }
    hold(report.operation!.state === "done" && report.seen === wanted, `it is ${report.seen}, and not ${wanted}: ${report.operation!.problem?.code}`);
  };
  await want("awake", "empty");
  try {
    const now = Date.now(), { answers } = readLeaseAnswers(await host.call("PUT", "/v1/leases", { schema: COMPUTER_SCHEMA, issued_at: new Date(now).toISOString(), leases: [{ computer_id, generation, lease_generation: 1, expires_at: new Date(now + 240_000).toISOString(), keys: [{ name: NAME, site: given.site, paths: [given.path], header: "x-made-up-key", value }] }] }));
    hold(answers[0]?.state === "taken", `the gateway didn't take the key: ${answers[0]?.state}`);
    const command = makeOperation<CommandInput>("command", { ...about(), input: { command_id: id("cmd"), words: ["python3", "-c", USE, back(inFile), back(inMemory), `${NAME}${given.path}`], folder: "", time_limit_seconds: 3600, asked_by: "planted" } }), until = performance.now() + patience;
    let said = "", used: RegExpExecArray | null = null;
    while (!used) {
      const view = readCommandView(await host.call("POST", `${path}/commands`, command));
      said = Buffer.from(view.untrusted_output, "base64").toString();
      used = /^used (\S+) (\S+)$/m.exec(said);
      hold(used || !commandHasEnded(view.state), `the program ended: ${said.slice(-300)}`);
      hold(performance.now() < until, "the key wasn't used in time");
      if (!used) await rest(pace);
    }
    // An answer of the site shows that the key went out with it. One of the gateway's own says why it didn't.
    hold(/^\d{3}$/.test(used[1]!) && /^\d{3}$/.test(used[2]!), `the gateway refused the key: ${used[1]}, ${used[2]}`);
    say({ check: "planted", site: given.site, answered: Number(used[1]) });
    await want("asleep", "keep");
    const { found, files, bytes } = given.look([{ what: "the key", forms: formsOf(value) }, { what: "the mark in a file", forms: [Buffer.from(inFile)] }, { what: "the mark in memory", forms: [Buffer.from(inMemory)] }]);
    say({ check: "planted", files, gib: Math.round(bytes / 1024 ** 3), found });
    const key = found.filter((one) => one.what === "the key");
    hold(key.length === 0, `the key is in ${key.map((one) => `${one.file} at ${one.at}`).join(", ")}`);
    for (const what of ["the mark in a file", "the mark in memory"]) hold(found.some((one) => one.what === what), `${what} wasn't found either, so this search shows nothing. Look in more places, or the disk is written in a way that it can't read`);
  } finally { await want("removed", "keep"); }
}

if (import.meta.main) {
  const { values, positionals: [folder] } = parseArgs({ allowPositionals: true, options: { look: { type: "string", multiple: true }, site: { type: "string", default: "registry.npmjs.org" }, path: { type: "string", default: "/left-pad" } } });
  if (!folder || !values.look) { console.error("usage: node src/planted.ts <folder of drive.ts> --look <path> [--look <path>…] [--site registry.npmjs.org] [--path /left-pad]"); process.exit(2); }
  // Whoever can't read everything can't say that it is nowhere.
  if (process.getuid?.() !== 0) throw new Error("only root can read all of it");
  const say = (line: Record<string, unknown>) => { console.log(JSON.stringify(line)); }, driver = new Driver(folder), paths = values.look;
  let failed: string | null = null;
  try {
    await planted(driver, { toolset: driver.toolset, site: values.site, path: values.path, say, look: (needles) => {
      // What Linux still holds back goes to the disk first.
      execFileSync("sync");
      return search(paths, needles, (bytes) => say({ check: "planted", gib_so_far: Math.round(bytes / 1024 ** 3) }));
    } });
  } catch (error) { failed = error instanceof Error ? error.message : String(error); process.exitCode = 1; }
  say({ check: "planted", passed: failed === null, ...(failed === null ? {} : { failed }) });
}
