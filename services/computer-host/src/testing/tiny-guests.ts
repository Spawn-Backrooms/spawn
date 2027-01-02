import { mounted } from "./tiny-files.ts";
import { runTinyShell, type TinyFiles, type TinyProgram } from "./tiny-shell.ts";

/** The insides of virtax machines that aren't real: what is on their disks, in
 * their memory, and which commands virtax keeps by name. Both stand-ins for
 * virtax use it, the one in `virtax-fake.ts` and virtax's own at the wire. */
export class TinyGuests {
  now: () => number;
  private disks = new Map<string, TinyFiles>();
  private points = new Map<string, { memory: Record<string, string>; boot: string; programs: Map<string, TinyProgram> }>();
  private guests = new Map<string, { memory: Record<string, string>; boot: string; programs: Map<string, TinyProgram> }>();
  private boots = 0;
  constructor(now: () => number) { this.now = now; }

  disk(id: string): TinyFiles {
    let files = this.disks.get(id);
    if (!files) this.disks.set(id, (files = new Map()));
    return files;
  }
  /** A new one isn't quite empty: ext4 leaves a folder on it. */
  emptyDisk(id: string): void { this.disk(id).set("/workspace/lost+found", { type: "folder", modified_ms: 0 }); this.writeOut(id); }
  /** What is on the disk itself. The rest is only in the memory of the machine that wrote it. */
  private written = new Map<string, TinyFiles>();
  writeOut(disk: string): void { this.written.set(disk, new Map(this.disk(disk))); }
  /** The power went, and with it whatever wasn't written out. */
  cutPower(disk: string): void {
    const files = this.disk(disk), kept = this.written.get(disk);
    files.clear();
    for (const [path, file] of kept ?? []) files.set(path, file);
  }
  copyDisk(from: string, to: string): void {
    const copy: TinyFiles = new Map();
    for (const [path, entry] of this.disk(from)) copy.set(path, entry.type === "file" ? { ...entry, bytes: Uint8Array.from(entry.bytes) } : { ...entry });
    this.disks.set(to, copy);
    // What wasn't written out isn't on the copy's own disk either. A machine that is copied with its memory still holds it.
    const kept = this.written.get(from);
    if (kept) this.written.set(to, new Map(kept));
  }

  private guest(machine: string) {
    let guest = this.guests.get(machine);
    if (!guest) this.guests.set(machine, (guest = { memory: {}, boot: `00000000-0000-4000-8000-${String(++this.boots).padStart(12, "0")}`, programs: new Map() }));
    return guest;
  }
  /** Its memory is gone, as after a stop or when it is removed. */
  end(machine: string): void {
    for (const program of this.guests.get(machine)?.programs.values() ?? []) program.kill("KILL");
    this.guests.delete(machine);
  }
  pause(machine: string): void { for (const program of this.guest(machine).programs.values()) program.pause(); }
  resume(machine: string): void { for (const program of this.guest(machine).programs.values()) program.resume(); }
  capture(machine: string, point: string): void {
    const { memory, boot, programs } = this.guest(machine), saved = new Map<string, TinyProgram>();
    for (const [name, program] of programs) saved.set(name, program.clone(true));
    this.points.set(point, { memory: { ...memory }, boot, programs: saved });
  }
  /** Every machine from one point wakes with the same memory, its boot id and running programs too. */
  fromPoint(machine: string, point: string): void {
    const { memory, boot, programs: saved } = this.points.get(point)!, programs = new Map<string, TinyProgram>();
    for (const [name, program] of saved) { const copy = program.clone(false); copy.resume("point"); programs.set(name, copy); }
    this.guests.set(machine, { memory: { ...memory }, boot, programs });
  }

  files(blocks: { boot: string; workspace: string | null }): TinyFiles { return mounted(this.disk(blocks.boot), blocks.workspace === null ? null : this.disk(blocks.workspace)); }
  kept(machine: string, name: string): TinyProgram | undefined { return this.guest(machine).programs.get(name); }
  /** virtax forgets a command as soon as somebody had its end. */
  forget(machine: string, name: string): void { this.guests.get(machine)?.programs.delete(name); }
  run(machine: string, files: TinyFiles, exec: { words: readonly string[]; cwd: string; user: string; env: Readonly<Record<string, string>>; as?: string | undefined }): TinyProgram {
    const { memory, boot, programs } = this.guest(machine);
    const program = runTinyShell(exec.words, { cwd: exec.cwd, user: exec.user, env: exec.env, files, memory, now: this.now, boot, others: () => programs.values() });
    if (exec.as !== undefined) programs.set(exec.as, program);
    return program;
  }
}
