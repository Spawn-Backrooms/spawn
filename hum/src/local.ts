import { spawn, type ChildProcess } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import {
  ProviderError,
  type CommandEnd,
  type CommandSpec,
  type CommandStream,
  type ComputerProvider,
  type MachineSpec,
  type MachineView,
  type Pipe,
  type PipeSpec,
  type Target,
  type TemplateSpec,
  type TemplateTrial,
  type TemplateView,
} from "../../services/computer-host/src/provider.ts";
import { VirtaxProvider } from "../../services/computer-host/src/providers/virtax.ts";
import type { SweepRule } from "../../services/computer-host/src/sweep.ts";
import type { ToolsetPin } from "../../services/computer-host/src/contract.ts";
import { wirePlane } from "../../services/computer-host/src/testing/virtax-wire.ts";

export const LOCAL_MODE_NOTICE = "[hum] simulated local mode (virtax test control plane; no VM isolation)";

const WORKSPACE = "/workspace";
const KEPT_BYTES = 4 * 1024 * 1024;

class LocalCommand {
  end: CommandEnd | null = null;
  private buf: Buffer = Buffer.alloc(0);
  private from = 0;
  private waiters: (() => void)[] = [];
  private reader: { lose: () => void; told: (() => void)[] } | null = null;
  child: ChildProcess | null = null;
  private killTimer: ReturnType<typeof setTimeout> | null = null;

  append(chunk: Uint8Array): void {
    if (this.end) return;
    this.buf = Buffer.concat([this.buf, Buffer.from(chunk)]);
    if (this.buf.byteLength > KEPT_BYTES) {
      const drop = this.buf.byteLength - KEPT_BYTES;
      this.buf = this.buf.subarray(drop);
      this.from += drop;
    }
    this.notify();
  }

  finish(end: CommandEnd): void {
    if (this.end) return;
    this.end = end;
    if (this.killTimer) {
      clearTimeout(this.killTimer);
      this.killTimer = null;
    }
    this.child = null;
    this.notify();
  }

  stop(): void {
    const child = this.child;
    if (!child || this.end) return;
    try {
      child.kill("SIGTERM");
    } catch {}
    if (!this.killTimer) {
      this.killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {}
      }, 500);
      this.killTimer.unref?.();
    }
  }

  clone(): LocalCommand {
    const copy = new LocalCommand();
    copy.end = this.end ? { ...this.end } : null;
    copy.buf = Buffer.from(this.buf);
    copy.from = this.from;
    return copy;
  }

  keptFrom(): number {
    return this.from;
  }

  since(at: number): Uint8Array {
    return this.buf.subarray(Math.max(0, at - this.from));
  }

  onChange(cb: () => void): void {
    this.waiters.push(cb);
  }

  take(lose: () => void): { lost(cb: () => void): void } {
    const before = this.reader;
    const mine = { lose, told: [] as (() => void)[] };
    this.reader = mine;
    if (before) {
      before.lose();
      for (const cb of before.told) cb();
    }
    return { lost: (cb) => mine.told.push(cb) };
  }

  private notify(): void {
    const list = this.waiters;
    this.waiters = [];
    for (const cb of list) cb();
  }
}

/** `endWasRead` is called once its reader had the end: virtax forgets a command then, and so does this. */
function streamFromLocal(cmd: LocalCommand, had: number, endWasRead: () => void): CommandStream {
  let left = false;
  let wake = () => {};
  const missed = Math.max(0, cmd.keptFrom() - had);
  let at = had + missed;
  const turn = cmd.take(() => {
    left = true;
    wake();
  });

  async function* output(): AsyncGenerator<Uint8Array> {
    for (;;) {
      const part = cmd.since(at);
      if (part.byteLength > 0 && !left) {
        at += part.byteLength;
        yield part;
        continue;
      }
      if (left || cmd.end) return;
      await new Promise<void>((resolve) => {
        wake = resolve;
        cmd.onChange(resolve);
      });
    }
  }

  let give: (end: CommandEnd) => void = () => {}, lost = false;
  const ended = new Promise<CommandEnd>((resolve) => {
    give = resolve;
    const check = () => {
      if (cmd.end) {
        if (!left && !lost) endWasRead();
        resolve(cmd.end);
      }
      else if (left) resolve({ taken: true });
      else cmd.onChange(check);
    };
    check();
    turn.lost(() => { lost = true; resolve({ taken: true }); });
  });
  ended.catch(() => {});

  return {
    output: output(),
    ended,
    missed: () => missed,
    async stop() {
      cmd.stop();
    },
    async leave() {
      left = true;
      wake();
      give({ taken: true });
    },
  };
}

/** Wraps VirtaxProvider over virtax/testing's gRPC control plane so lifecycle,
 * disks, networks, labels, sleep/wake, fork, and files run through the real
 * VirtaxProvider while commands run locally against a materialized `/workspace`. */
class LocalSimulatedProvider implements ComputerProvider {
  readonly name = "virtax";
  readonly can: ComputerProvider["can"];
  readonly files: ComputerProvider["files"];

  private readonly inner: VirtaxProvider;
  private readonly closePlane: () => Promise<void>;
  private readonly kept = new Map<string, Map<string, LocalCommand>>();
  private readonly tempDirs = new Set<string>();
  private readonly activeChildren = new Set<ChildProcess>();

  constructor(inner: VirtaxProvider, closePlane: () => Promise<void>) {
    this.inner = inner;
    this.closePlane = closePlane;
    this.can = inner.can;
    this.files = inner.files;
  }

  version() { return this.inner.version(); }
  space() { return this.inner.space(); }
  ensure(spec: MachineSpec, op: string) { return this.inner.ensure(spec, op); }
  observe(computer: string) { return this.inner.observe(computer); }
  hasWorkspace(computer: string) { return this.inner.hasWorkspace(computer); }
  sleep(target: Target, op: string) { return this.inner.sleep(target, op); }
  wake(target: Target, op: string) { return this.inner.wake(target, op); }
  start(target: Target, op: string) { return this.inner.start(target, op); }
  discard(target: Target, op: string) { return this.inner.discard(target, op); }
  pipe(target: Target, program: PipeSpec): Promise<Pipe> { return this.inner.pipe(target, program); }
  buildTemplate(spec: TemplateSpec, op: string, trial: TemplateTrial): Promise<TemplateView> { return this.inner.buildTemplate(spec, op, trial); }
  template(toolset: ToolsetPin) { return this.inner.template(toolset); }
  removeTemplate(toolset: ToolsetPin, op: string) { return this.inner.removeTemplate(toolset, op); }
  tidyTemplates(keep: readonly ToolsetPin[]) { return this.inner.tidyTemplates(keep); }
  list() { return this.inner.list(); }
  sweep(keep: SweepRule, olderThanMs: number) { return this.inner.sweep(keep, olderThanMs); }

  async fork(source: Target, spec: MachineSpec, op: string): Promise<MachineView> {
    const srcView = await this.inner.observe(source.computer_id);
    const dstView = await this.inner.fork(source, spec, op);
    if (srcView) {
      const srcCmds = this.kept.get(srcView.machine);
      if (srcCmds) {
        const cloned = new Map<string, LocalCommand>();
        for (const [id, cmd] of srcCmds) cloned.set(id, cmd.clone());
        this.kept.set(dstView.machine, cloned);
      }
    }
    return dstView;
  }

  async stop(target: Target, op: string, options?: { force?: boolean }): Promise<MachineView> {
    const before = await this.inner.observe(target.computer_id);
    const view = await this.inner.stop(target, op, options);
    if (before) this.clearMachineCommands(before.machine);
    return view;
  }

  async remove(target: Target, op: string): Promise<void> {
    const before = await this.inner.observe(target.computer_id);
    await this.inner.remove(target, op);
    if (before) this.clearMachineCommands(before.machine);
  }

  private clearMachineCommands(machineId: string): void {
    const cmds = this.kept.get(machineId);
    if (cmds) {
      for (const cmd of cmds.values()) cmd.stop();
      this.kept.delete(machineId);
    }
  }

  private async runningMachine(target: Target): Promise<MachineView> {
    const view = await this.inner.observe(target.computer_id);
    if (!view) throw new ProviderError("missing");
    if (view.generation !== target.generation) throw new ProviderError("stale");
    if (view.state !== "running") throw new ProviderError("wrong_state", view.state);
    return view;
  }

  async startCommand(target: Target, command: CommandSpec): Promise<CommandStream> {
    const view = await this.runningMachine(target);
    if (command.boot !== undefined && view.boot !== command.boot) {
      throw new ProviderError("stale", "the machine started again");
    }
    let machineCmds = this.kept.get(view.machine);
    if (!machineCmds) {
      machineCmds = new Map();
      this.kept.set(view.machine, machineCmds);
    }
    if (machineCmds.has(command.command_id)) throw new ProviderError("taken");

    const cmd = new LocalCommand();
    machineCmds.set(command.command_id, cmd);

    // Materialize the room's /workspace from the virtax test plane into a temporary directory.
    const rootDir = mkdtempSync(join(tmpdir(), "hum-local-"));
    this.tempDirs.add(rootDir);
    const priorPaths = new Map<string, "file" | "folder" | "link">();
    try {
      await this.materializeWorkspace(target, WORKSPACE, rootDir, priorPaths);
    } catch (error) {
      machineCmds.delete(command.command_id);
      this.cleanupDir(rootDir);
      throw error;
    }

    const relCwd = command.cwd === WORKSPACE
      ? ""
      : command.cwd.startsWith(`${WORKSPACE}/`)
        ? command.cwd.slice(WORKSPACE.length + 1)
        : "";
    const spawnCwd = relCwd ? join(rootDir, relCwd) : rootDir;

    const nodeBinDir = dirname(process.execPath);
    const currentPath = process.env["PATH"] ?? "";
    const mergedPath = currentPath ? `${nodeBinDir}:${currentPath}` : nodeBinDir;
    const baseEnv: NodeJS.ProcessEnv = { ...process.env };
    delete baseEnv["NODE_TEST_CONTEXT"];
    delete baseEnv["NODE_CHANNEL_FD"];
    delete baseEnv["NODE_CHANNEL_SERIALIZATION_MODE"];
    const env: NodeJS.ProcessEnv = {
      ...baseEnv,
      ...command.env,
      PATH: command.env?.["PATH"] ? `${nodeBinDir}:${command.env["PATH"]}` : mergedPath,
      HOME: rootDir,
    };

    const [exe, ...args] = command.words;
    if (!exe) {
      machineCmds.delete(command.command_id);
      this.cleanupDir(rootDir);
      throw new ProviderError("refused", "empty command");
    }

    const child = spawn(exe, args, { cwd: spawnCwd, env, stdio: ["ignore", "pipe", "pipe"] });
    cmd.child = child;
    this.activeChildren.add(child);

    child.stdout?.on("data", (chunk: Buffer) => cmd.append(chunk));
    child.stderr?.on("data", (chunk: Buffer) => cmd.append(chunk));

    const finishWithSync = async (end: CommandEnd) => {
      this.activeChildren.delete(child);
      try {
        await this.syncBackWorkspace(target, rootDir, priorPaths);
      } catch {
        // Machine may have been stopped/removed while command ran.
      } finally {
        this.cleanupDir(rootDir);
        cmd.finish(end);
      }
    };

    child.once("error", (err: NodeJS.ErrnoException) => {
      cmd.append(Buffer.from(`${err.message}\n`));
      void finishWithSync({ code: err.code === "ENOENT" ? 127 : 1 });
    });
    child.once("close", (code, signal) => {
      const end: CommandEnd = signal ? { signal: String(signal).replace(/^SIG/, "") } : { code: code ?? 0 };
      void finishWithSync(end);
    });

    return streamFromLocal(cmd, 0, () => machineCmds.delete(command.command_id));
  }

  async joinCommand(target: Target, commandId: string, had: number): Promise<CommandStream> {
    const view = await this.runningMachine(target);
    const cmd = this.kept.get(view.machine)?.get(commandId);
    if (!cmd) throw new ProviderError("missing");
    return streamFromLocal(cmd, had, () => this.kept.get(view.machine)?.delete(commandId));
  }

  private async materializeWorkspace(
    target: Target,
    remoteDir: string,
    localDir: string,
    seen: Map<string, "file" | "folder" | "link">,
  ): Promise<void> {
    const entries = await this.inner.files.list(target, remoteDir);
    for (const entry of entries) {
      const remotePath = posix.join(remoteDir, entry.name);
      const localPath = join(localDir, entry.name);
      if (entry.type === "folder") {
        seen.set(remotePath, "folder");
        mkdirSync(localPath, { recursive: true });
        await this.materializeWorkspace(target, remotePath, localPath, seen);
      } else if (entry.type === "file") {
        seen.set(remotePath, "file");
        const parts: Uint8Array[] = [];
        for await (const part of this.inner.files.stream(target, remotePath)) parts.push(part);
        writeFileSync(localPath, Buffer.concat(parts));
      } else if (entry.type === "link") {
        seen.set(remotePath, "link");
      }
    }
  }

  private async syncBackWorkspace(
    target: Target,
    rootDir: string,
    priorPaths: Map<string, "file" | "folder" | "link">,
  ): Promise<void> {
    const view = await this.inner.observe(target.computer_id);
    if (!view || view.generation !== target.generation || view.state !== "running") return;

    const currentPaths = new Set<string>();
    const walk = async (localDir: string, remoteDir: string): Promise<void> => {
      for (const name of readdirSync(localDir)) {
        const localPath = join(localDir, name);
        const remotePath = posix.join(remoteDir, name);
        const st = lstatSync(localPath);
        if (st.isSymbolicLink()) {
          currentPaths.add(remotePath);
          const linkTarget = readlinkSync(localPath);
          const stream = await this.inner.startCommand(target, {
            command_id: `cmd_ln_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`,
            words: ["ln", "-s", linkTarget, remotePath],
            cwd: WORKSPACE,
            user: "room",
          });
          for await (const _ of stream.output) { /* drain */ }
          await stream.ended.catch(() => {});
        } else if (st.isDirectory()) {
          currentPaths.add(remotePath);
          if (readdirSync(localPath).length === 0) {
            const stream = await this.inner.startCommand(target, {
              command_id: `cmd_mkdir_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`,
              words: ["mkdir", "-p", remotePath],
              cwd: WORKSPACE,
              user: "room",
            });
            for await (const _ of stream.output) { /* drain */ }
            await stream.ended.catch(() => {});
          } else {
            await walk(localPath, remotePath);
          }
        } else if (st.isFile()) {
          currentPaths.add(remotePath);
          const bytes = readFileSync(localPath);
          await this.inner.files.write(target, remotePath, bytes);
        }
      }
    };

    await walk(rootDir, WORKSPACE);

    // Remove workspace files/folders that existed before the command and were deleted.
    const removed = [...priorPaths.keys()]
      .filter((p) => !currentPaths.has(p))
      .sort((a, b) => b.length - a.length);
    for (const remotePath of removed) {
      if (priorPaths.get(remotePath) === "link") continue;
      await this.inner.files.remove(target, remotePath).catch(() => {});
    }
  }

  private cleanupDir(dir: string): void {
    this.tempDirs.delete(dir);
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }

  async close(): Promise<void> {
    for (const child of this.activeChildren) {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
    this.activeChildren.clear();
    for (const dir of [...this.tempDirs]) this.cleanupDir(dir);
    this.kept.clear();
    try {
      await this.inner.close();
    } finally {
      await this.closePlane();
    }
  }
}

export async function openLocalProvider(options: { silent?: boolean } = {}): Promise<{ provider: ComputerProvider }> {
  if (!options.silent) {
    process.stderr.write(`${LOCAL_MODE_NOTICE}\n`);
  }
  const plane = await wirePlane();
  const inner = new VirtaxProvider(plane.client, { now: plane.now, tested: ["fake"] });
  return { provider: new LocalSimulatedProvider(inner, plane.close) };
}
