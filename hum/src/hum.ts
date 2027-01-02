import { createHash, randomBytes } from "node:crypto";
import { COMPUTER_SIZES } from "../../services/computer-host/src/contract.ts";
import {
  isFault,
  ProviderError,
  type CommandEnd,
  type CommandStream,
  type ComputerProvider,
  type MachineSpec,
  type MachineState,
  type MachineView,
  type ProviderSpace,
  type Target,
} from "../../services/computer-host/src/provider.ts";
import { VirtaxProvider, type VirtaxClient } from "../../services/computer-host/src/providers/virtax.ts";
import { Turns } from "../../services/computer-host/src/sweep.ts";
import { HumError, toHumError } from "./errors.ts";
import { DEFAULT_IMAGE, ImageManager } from "./image.ts";
import { openLocalProvider } from "./local.ts";
import { SwarmMeter } from "./meter.ts";
import {
  WORKSPACE_ROOT,
  normalizeWorkspacePath,
  resolveExistingWorkspacePath,
  resolveWritableWorkspacePath,
} from "./paths.ts";
import type {
  FileEntry,
  Hum,
  HumEvent,
  HumEventType,
  HumOptions,
  Meter,
  Room,
  RoomOptions,
  RoomSize,
  RoomState,
  RoomSummary,
  RunOptions,
  RunResult,
  WakeResult,
} from "./types.ts";
import { checkNodeVersion } from "./version-check.ts";

const GIB = 1024 ** 3;
const DEFAULT_IDLE_MS = 600_000;
const BOOT_DISK_BYTES = 8 * GIB;
const WORKSPACE_BYTES = 5 * GIB;
/** Where a room keeps which command ids have run. It is on the boot disk, so sleep, wake and a copy keep it. */
const RAN = "/home/room/.hum/ran";
/** And which start of Linux it fell asleep in, so that whoever wakes it can tell whether it went on. */
const SLEPT_IN = "/home/room/.hum/boot";
const RECONNECT_DELAYS_MS = [50, 150, 400, 1_000, 2_000];
const COPY_MEMORY_WARNING = "[hum] warning: copy includes live memory and any keys in RAM; keep copies inside one swarm";

/** Deterministic `computer_id` for a room inside a swarm: `cmp_` + 24 hex chars of SHA-256. */
export function computerIdFor(swarmName: string, roomName: string): string {
  const hash = createHash("sha256").update(`${swarmName}\0${roomName}`).digest("hex").slice(0, 24);
  return `cmp_${hash}`;
}

function newOp(): string {
  return `op_${randomBytes(12).toString("hex")}`;
}

function mapMachineState(state: MachineState): RoomState {
  if (state === "asleep") return "asleep";
  if (state === "stopped") return "off";
  return "awake";
}

function validateRoomName(name: string): string {
  if (typeof name !== "string" || name.trim() === "" || name.length > 120 || /[\p{Cc}\0]/u.test(name)) {
    throw new HumError(
      "refused",
      `Invalid room name: ${JSON.stringify(name)}.`,
      "Pass a non-empty room name up to 120 printable characters (for example 'coder' or 'reviewer').",
    );
  }
  return name;
}

function validateSize(size: RoomSize | undefined, fallback: RoomSize): RoomSize {
  const chosen = size ?? fallback;
  if (chosen !== "small" && chosen !== "large") {
    throw new HumError(
      "refused",
      `Unknown room size '${String(chosen)}'.`,
      "Use size 'small' or 'large' (matching COMPUTER_SIZES).",
    );
  }
  return chosen;
}

interface RoomRecord {
  readonly name: string;
  readonly computerId: string;
  generation: number;
  size: RoomSize;
  image: string;
  idleMs: number;
  keepAwakeMs: number;
  keepAwakeUntil: number;
  lastUsedAt: number;
  lastBoot: string | null;
  state: RoomState;
  activeCalls: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

export interface InternalHumOptions extends HumOptions {
  client?: VirtaxClient | null;
  simulated?: boolean;
  now?: () => number;
  warn?: (message: string) => void;
}

/** Creates a `Hum` swarm controller around any `ComputerProvider` (used by `hum()` and tests). */
export function createHumWithProvider(provider: ComputerProvider, options: InternalHumOptions = {}): Hum {
  const swarmName = options.swarm ?? "default";
  const defaultImage = options.image ?? DEFAULT_IMAGE;
  const defaultSize = validateSize(options.size, "small");
  const defaultIdleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message: string) => { process.stderr.write(`${message}\n`); });

  const images = new ImageManager(provider, { client: options.client ?? null, simulated: options.simulated ?? false });
  const meter = new SwarmMeter(now);
  const turns = new Turns();
  const records = new Map<string, RoomRecord>();
  const namesByComputerId = new Map<string, string>();
  const listeners = new Map<HumEventType, Set<(e: HumEvent) => void>>();

  let copyWarned = false;
  let closed = false;

  const ensureOpen = () => {
    if (closed) {
      throw new HumError("refused", "This hum swarm has already been closed.", "Create a new swarm with hum() before calling room methods.");
    }
  };

  const emit = (event: HumEvent): void => {
    const subs = listeners.get(event.type);
    if (!subs) return;
    for (const listener of [...subs]) {
      try {
        listener(event);
      } catch {
        // Listener errors must not break swarm control flow.
      }
    }
  };

  const clearIdleTimer = (record: RoomRecord): void => {
    if (record.idleTimer !== null) {
      clearTimeout(record.idleTimer);
      record.idleTimer = null;
    }
  };

  const scheduleIdleTimer = (record: RoomRecord): void => {
    clearIdleTimer(record);
    if (closed || record.state !== "awake" || record.activeCalls > 0) return;
    if (!Number.isFinite(record.idleMs) || record.idleMs <= 0) return;
    const waitKeepAwake = Math.max(0, record.keepAwakeUntil - now());
    const delay = Math.max(record.idleMs, waitKeepAwake);
    const timer = setTimeout(() => {
      record.idleTimer = null;
      if (closed || record.activeCalls > 0 || record.state !== "awake") return;
      const remainingKeepAwake = record.keepAwakeUntil - now();
      if (remainingKeepAwake > 0) {
        scheduleIdleTimer(record);
        return;
      }
      void sleepRecord(record, "idle").catch(() => {});
    }, delay);
    timer.unref?.();
    record.idleTimer = timer;
  };

  const markActivityEnd = (record: RoomRecord): void => {
    record.lastUsedAt = now();
    if (record.keepAwakeMs > 0) {
      record.keepAwakeUntil = Math.max(record.keepAwakeUntil, record.lastUsedAt + record.keepAwakeMs);
    }
    scheduleIdleTimer(record);
  };

  const targetOf = (record: RoomRecord): Target => ({
    computer_id: record.computerId,
    generation: record.generation,
  });

  const sleepRecord = async (record: RoomRecord, reason: "idle" | "capacity" | "manual"): Promise<void> => {
    clearIdleTimer(record);
    const deferIfActive = () => (reason === "idle" || reason === "capacity") && record.activeCalls > 0;
    await turns.take(record.computerId, async () => {
      if (deferIfActive()) return;
      let seen: MachineView | null;
      try {
        seen = await provider.observe(record.computerId);
      } catch (error) {
        throw toHumError(error, `sleep '${record.name}'`);
      }
      if (deferIfActive()) return;
      if (!seen) {
        records.delete(record.name);
        meter.remove(record.name);
        throw new HumError("not_found", `Room '${record.name}' no longer exists.`, "Create it again with swarm.room(name).");
      }
      record.generation = seen.generation;
      record.size = seen.size;
      const mem = COMPUTER_SIZES[seen.size].memory;
      if (seen.state === "asleep") {
        record.state = "asleep";
        meter.observe(record.name, "asleep", mem);
        return;
      }
      if (seen.boot) record.lastBoot = seen.boot;
      if (seen.boot) await provider.files.write(targetOf(record), SLEPT_IN, Buffer.from(seen.boot)).catch(() => {});
      if (deferIfActive()) return;
      try {
        await provider.sleep(targetOf(record), newOp());
      } catch (error) {
        throw toHumError(error, `sleep '${record.name}'`);
      }
      record.state = "asleep";
      meter.transition(record.name, "asleep", mem);
      emit({ type: "sleep", at: now(), room: record.name, reason });
    });
  };

  const fitsSpace = (space: ProviderSpace, awakeMem: number, needed: number): boolean => {
    const poolFree = Math.max(0, space.pool_bytes - space.pool_used_bytes);
    return (
      space.memory_free_bytes >= needed
      && awakeMem + needed <= space.memory_bytes
      && poolFree >= awakeMem + needed
    );
  };

  /** Checks server memory and sleep pool headroom before waking/starting/copying a room.
   * Evicts the longest-idle eligible awake room(s) to sleep if needed, or throws `no_space`. */
  const ensureCapacity = async (neededBytes: number, ...protectedNames: string[]): Promise<void> => {
    const keepSet = new Set(protectedNames);
    for (;;) {
      let space: ProviderSpace;
      try {
        space = await provider.space();
      } catch (error) {
        throw toHumError(error, "check capacity");
      }
      const awakeMem = meter.awakeMemoryBytes(protectedNames[0]);
      if (fitsSpace(space, awakeMem, neededBytes)) return;

      const currentTime = now();
      const candidates = [...records.values()]
        .filter((r) =>
          !keepSet.has(r.name)
          && r.state === "awake"
          && r.activeCalls === 0
          && r.keepAwakeUntil <= currentTime
        )
        .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

      const victim = candidates[0];
      if (!victim) {
        throw new HumError(
          "no_space",
          `Not enough server memory or pool space for ${Math.round(neededBytes / GIB)} GiB room.`,
          "Put idle rooms to sleep with room.sleep(), remove unused rooms, or wait for active commands to finish.",
        );
      }
      await sleepRecord(victim, "capacity");
    }
  };

  const wakeRecord = async (record: RoomRecord): Promise<WakeResult> => {
    clearIdleTimer(record);
    return turns.take(record.computerId, async () => {
      let seen: MachineView | null;
      try {
        seen = await provider.observe(record.computerId);
      } catch (error) {
        throw toHumError(error, `wake '${record.name}'`);
      }
      if (!seen) {
        records.delete(record.name);
        meter.remove(record.name);
        throw new HumError("not_found", `Room '${record.name}' does not exist.`, "Create it first with swarm.room(name).");
      }
      record.generation = seen.generation;
      record.size = seen.size;
      const mem = COMPUTER_SIZES[seen.size].memory;
      if (seen.state === "running") {
        record.state = "awake";
        if (seen.boot) record.lastBoot = seen.boot;
        meter.observe(record.name, "awake", mem);
        markActivityEnd(record);
        return { ms: 0, sameBoot: true };
      }
      let previousBoot = record.lastBoot;
      const t0 = performance.now();
      await ensureCapacity(mem, record.name);
      let woken: MachineView;
      try {
        woken = seen.state === "asleep"
          ? await provider.wake(targetOf(record), newOp())
          : await provider.start(targetOf(record), newOp());
      } catch (error) {
        throw toHumError(error, `wake '${record.name}'`);
      }
      const ms = Math.round(performance.now() - t0);
      // Another process put it to sleep, as each command of the command line is one. The room knows.
      previousBoot ??= await provider.files.read(targetOf(record), SLEPT_IN, 0, 256).then((bytes) => Buffer.from(bytes).toString("utf8"), () => null);
      const sameBoot = previousBoot !== null && woken.boot !== null && woken.boot === previousBoot;
      record.state = "awake";
      record.lastBoot = woken.boot;
      meter.transition(record.name, "awake", mem);
      emit({ type: "wake", at: now(), room: record.name, ms, sameBoot });
      markActivityEnd(record);
      return { ms, sameBoot };
    });
  };

  /** Holds `record` active (preventing idle sleep and capacity eviction) and wakes it if needed. */
  const withAwakeRoom = async <T>(record: RoomRecord, act: (rec: RoomRecord) => Promise<T>): Promise<T> => {
    ensureOpen();
    clearIdleTimer(record);
    record.activeCalls += 1;
    try {
      if (record.state !== "awake") {
        await wakeRecord(record);
      } else {
        // Confirm the room did not go to sleep outside our tracking.
        const seen = await provider.observe(record.computerId).catch((error) => { throw toHumError(error, `observe '${record.name}'`); });
        if (!seen) {
          records.delete(record.name);
          meter.remove(record.name);
          throw new HumError("not_found", `Room '${record.name}' no longer exists.`, "Create it again with swarm.room(name).");
        }
        record.generation = seen.generation;
        if (seen.state !== "running") {
          record.state = mapMachineState(seen.state);
          await wakeRecord(record);
        } else if (seen.boot) {
          record.lastBoot = seen.boot;
        }
      }
      clearIdleTimer(record);
      return await act(record);
    } finally {
      record.activeCalls = Math.max(0, record.activeCalls - 1);
      if (record.activeCalls === 0 && record.state === "awake") {
        markActivityEnd(record);
      }
    }
  };

  /** Notes in the room that a command with this id ran, before it starts. So it runs at most once, whoever asks again and when. */
  const claimId = (record: RoomRecord, target: Target, ran: string, id: string): Promise<void> => turns.take(`${record.computerId} ids`, async () => {
    try {
      if (await provider.files.stat(target, ran)) throw new ProviderError("taken", `command id '${id}' has run`);
      await provider.files.write(target, ran, Buffer.from(`${new Date(now()).toISOString()}\n`));
    } catch (error) {
      throw toHumError(error, `run in '${record.name}'`);
    }
  });

  const makeRoomHandle = (record: RoomRecord): Room => ({
    get name(): string {
      return record.name;
    },

    async run(command: string | string[], runOptions: RunOptions = {}): Promise<RunResult> {
      let words: string[];
      if (typeof command === "string") {
        if (command.trim() === "") {
          throw new HumError("refused", "Command string cannot be empty.", "Pass a command such as 'node --test' or ['node', '--test'].");
        }
        words = ["sh", "-c", command];
      } else if (Array.isArray(command) && command.length > 0 && typeof command[0] === "string" && command[0].trim() !== "") {
        words = [...command];
      } else {
        throw new HumError("refused", "Command must be a non-empty string or non-empty string array.", "Pass a command such as 'node --test' or ['node', '--test'].");
      }

      if (runOptions.id !== undefined && (typeof runOptions.id !== "string" || runOptions.id.trim() === "")) {
        throw new HumError("refused", "Command id must be a non-empty string.", "Omit options.id or pass a unique non-empty string id.");
      }

      return withAwakeRoom(record, async () => {
        const target = targetOf(record);
        let cwd = WORKSPACE_ROOT;
        if (runOptions.cwd !== undefined && runOptions.cwd !== "" && runOptions.cwd !== WORKSPACE_ROOT) {
          const relCwd = runOptions.cwd.startsWith(`${WORKSPACE_ROOT}/`)
            ? runOptions.cwd.slice(WORKSPACE_ROOT.length + 1)
            : runOptions.cwd;
          cwd = await resolveExistingWorkspacePath(provider, target, relCwd, { allowEmpty: true });
          const cwdStat = await provider.files.stat(target, cwd);
          if (cwdStat?.type !== "folder") {
            throw new HumError("refused", `Working directory '${runOptions.cwd}' is not a directory.`, "Pass a directory path inside /workspace for options.cwd.");
          }
        }

        const commandId = runOptions.id ?? `cmd_${randomBytes(12).toString("hex")}`;
        const startedAt = performance.now();
        const chunks: Buffer[] = [];
        const decoder = new TextDecoder("utf-8", { fatal: false });
        let bytesRead = 0;
        let timedOut = false;
        let currentStream: CommandStream | null = null;
        let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

        if (runOptions.timeoutMs !== undefined) {
          if (!Number.isFinite(runOptions.timeoutMs) || runOptions.timeoutMs <= 0) {
            throw new HumError("refused", "timeoutMs must be a positive number.", "Pass a positive timeout in milliseconds (for example 30000).");
          }
          timeoutHandle = setTimeout(() => {
            timedOut = true;
            void currentStream?.stop().catch(() => {});
          }, runOptions.timeoutMs);
          timeoutHandle.unref?.();
        }

        try {
          // virtax forgets a command once its end was read, so the room itself keeps which ids have run.
          const ran = runOptions.id === undefined ? null : `${RAN}/${createHash("sha256").update(runOptions.id).digest("hex").slice(0, 32)}`;
          if (ran !== null) await claimId(record, target, ran, commandId);
          try {
            currentStream = await provider.startCommand(target, {
              command_id: commandId,
              words,
              cwd,
              user: "room",
              ...(runOptions.env ? { env: runOptions.env } : {}),
            });
          } catch (error) {
            if (isFault(error, "unclear", "lost") && !timedOut) {
              currentStream = await provider.joinCommand(target, commandId, 0);
            } else {
              // It certainly didn't start, so the same id may be tried again.
              if (ran !== null && !isFault(error, "taken", "unclear", "lost")) await provider.files.remove(target, ran).catch(() => {});
              throw toHumError(error, `run in '${record.name}'`);
            }
          }

          let end: CommandEnd | null = null;
          let reconnects = 0;

          while (end === null) {
            const stream = currentStream!;
            stream.ended.catch(() => {});
            const missed = stream.missed();
            if (missed > 0) bytesRead += missed;
            try {
              for await (const part of stream.output) {
                const buf = Buffer.from(part);
                bytesRead += buf.byteLength;
                chunks.push(buf);
                if (runOptions.onOutput) {
                  const text = decoder.decode(buf, { stream: true });
                  if (text.length > 0) runOptions.onOutput(text);
                }
              }
              end = await stream.ended;
            } catch (error) {
              if (timedOut) break;
              if (isFault(error, "lost", "unclear") && reconnects < RECONNECT_DELAYS_MS.length) {
                const delay = RECONNECT_DELAYS_MS[reconnects++]!;
                await new Promise((resolve) => setTimeout(resolve, delay));
                if (timedOut) break;
                try {
                  currentStream = await provider.joinCommand(target, commandId, bytesRead);
                  continue;
                } catch (joinError) {
                  if (isFault(joinError, "lost", "unclear") && reconnects < RECONNECT_DELAYS_MS.length) {
                    continue;
                  }
                  throw toHumError(joinError, `rejoin command in '${record.name}'`);
                }
              }
              throw toHumError(error, `run in '${record.name}'`);
            }
          }

          if (timedOut) {
            throw new HumError(
              "timeout",
              `Command timed out after ${runOptions.timeoutMs}ms in room '${record.name}'.`,
              "Increase options.timeoutMs or check whether the command is waiting for input or hanging.",
            );
          }

          if (runOptions.onOutput) {
            const tail = decoder.decode();
            if (tail.length > 0) runOptions.onOutput(tail);
          }

          const code = end && "code" in end ? end.code : 128;
          const ms = Math.round(performance.now() - startedAt);
          const output = Buffer.concat(chunks).toString("utf8");
          emit({ type: "run", at: now(), room: record.name, ms, code, command });
          return { code, output, ms };
        } finally {
          if (timeoutHandle !== null) clearTimeout(timeoutHandle);
        }
      });
    },

    async read(path: string): Promise<Uint8Array> {
      return withAwakeRoom(record, async () => {
        const target = targetOf(record);
        try {
          const real = await resolveExistingWorkspacePath(provider, target, path);
          const st = await provider.files.stat(target, real);
          if (!st) throw new HumError("not_found", `File '${path}' not found in /workspace.`, "List files with room.list() or create it with room.write().");
          if (st.type !== "file") {
            throw new HumError("refused", `Path '${path}' is a ${st.type}, not a regular file.`, "Use room.list(path) for directories or specify a regular file path.");
          }
          const parts: Uint8Array[] = [];
          for await (const part of provider.files.stream(target, real)) parts.push(part);
          return new Uint8Array(Buffer.concat(parts));
        } catch (error) {
          throw toHumError(error, `read '${path}' in '${record.name}'`);
        }
      });
    },

    async write(path: string, data: string | Uint8Array): Promise<void> {
      const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
      return withAwakeRoom(record, async () => {
        const target = targetOf(record);
        try {
          const real = await resolveWritableWorkspacePath(provider, target, path);
          const existing = await provider.files.stat(target, real);
          if (existing && existing.type !== "file") {
            throw new HumError("refused", `Cannot write '${path}': a ${existing.type} exists at that path.`, "Choose a file path that is not an existing directory.");
          }
          await provider.files.write(target, real, bytes);
        } catch (error) {
          throw toHumError(error, `write '${path}' in '${record.name}'`);
        }
      });
    },

    async list(path?: string): Promise<FileEntry[]> {
      return withAwakeRoom(record, async () => {
        const target = targetOf(record);
        try {
          const real = await resolveExistingWorkspacePath(provider, target, path ?? "", { allowEmpty: true });
          const st = await provider.files.stat(target, real);
          if (!st) throw new HumError("not_found", `Directory '${path ?? ""}' not found in /workspace.`, "Check the path relative to /workspace.");
          if (st.type !== "folder") {
            throw new HumError("refused", `Path '${path ?? ""}' is a ${st.type}, not a directory.`, "Pass a directory path (or omit path for /workspace) to room.list().");
          }
          const entries = await provider.files.list(target, real);
          return entries.map((entry) => ({ name: entry.name, type: entry.type, bytes: entry.bytes }));
        } catch (error) {
          throw toHumError(error, `list '${path ?? ""}' in '${record.name}'`);
        }
      });
    },

    async delete(path: string): Promise<void> {
      return withAwakeRoom(record, async () => {
        const target = targetOf(record);
        try {
          const real = await resolveExistingWorkspacePath(provider, target, path);
          if (real === WORKSPACE_ROOT) {
            throw new HumError("refused", "Cannot delete /workspace itself.", "Specify a file or subdirectory inside /workspace.");
          }
          await provider.files.remove(target, real);
        } catch (error) {
          throw toHumError(error, `delete '${path}' in '${record.name}'`);
        }
      });
    },

    async sleep(): Promise<void> {
      ensureOpen();
      await sleepRecord(record, "manual");
    },

    async wake(): Promise<WakeResult> {
      ensureOpen();
      return wakeRecord(record);
    },

    async remove(): Promise<void> {
      ensureOpen();
      clearIdleTimer(record);
      await turns.take(record.computerId, async () => {
        try {
          await provider.remove(targetOf(record), newOp());
        } catch (error) {
          throw toHumError(error, `remove '${record.name}'`);
        }
        records.delete(record.name);
        namesByComputerId.delete(record.computerId);
        meter.remove(record.name);
      });
    },
  });

  const findOrObserveRecord = async (name: string): Promise<RoomRecord | null> => {
    const clean = validateRoomName(name);
    const existing = records.get(clean);
    if (existing) return existing;
    const computerId = computerIdFor(swarmName, clean);
    const seen = await provider.observe(computerId).catch((error) => { throw toHumError(error, `observe '${clean}'`); });
    if (!seen) return null;
    const state = mapMachineState(seen.state);
    const record: RoomRecord = {
      name: clean,
      computerId,
      generation: seen.generation,
      size: seen.size,
      image: defaultImage,
      idleMs: defaultIdleMs,
      keepAwakeMs: 0,
      keepAwakeUntil: 0,
      lastUsedAt: now(),
      lastBoot: seen.boot,
      state,
      activeCalls: 0,
      idleTimer: null,
    };
    records.set(clean, record);
    namesByComputerId.set(computerId, clean);
    meter.observe(clean, state, COMPUTER_SIZES[seen.size].memory);
    if (state === "awake") scheduleIdleTimer(record);
    return record;
  };

  const swarm: Hum = {
    async room(name: string, roomOptions: RoomOptions = {}): Promise<Room> {
      ensureOpen();
      const clean = validateRoomName(name);
      const computerId = computerIdFor(swarmName, clean);
      const existing = records.get(clean);
      const size = validateSize(roomOptions.size, existing?.size ?? defaultSize);
      const idleMs = roomOptions.idleMs ?? existing?.idleMs ?? defaultIdleMs;
      const keepAwakeMs = roomOptions.keepAwakeMs ?? existing?.keepAwakeMs ?? 0;
      const imageRef = roomOptions.image ?? existing?.image ?? defaultImage;

      const record = await turns.take(computerId, async () => {
        let seen: MachineView | null;
        try {
          seen = await provider.observe(computerId);
        } catch (error) {
          throw toHumError(error, `observe room '${clean}'`);
        }

        if (seen) {
          const state = mapMachineState(seen.state);
          const rec: RoomRecord = existing ?? {
            name: clean,
            computerId,
            generation: seen.generation,
            size: seen.size,
            image: imageRef,
            idleMs,
            keepAwakeMs,
            keepAwakeUntil: 0,
            lastUsedAt: now(),
            lastBoot: seen.boot,
            state,
            activeCalls: 0,
            idleTimer: null,
          };
          rec.generation = seen.generation;
          rec.size = seen.size;
          rec.idleMs = idleMs;
          rec.keepAwakeMs = keepAwakeMs;
          rec.state = state;
          if (seen.boot) rec.lastBoot = seen.boot;
          if (keepAwakeMs > 0) rec.keepAwakeUntil = Math.max(rec.keepAwakeUntil, now() + keepAwakeMs);
          records.set(clean, rec);
          namesByComputerId.set(computerId, clean);
          meter.observe(clean, state, COMPUTER_SIZES[seen.size].memory);
          if (state === "awake") scheduleIdleTimer(rec);
          return rec;
        }

        if (roomOptions.create === false) {
          throw new HumError(
            "not_found",
            `Room '${clean}' does not exist.`,
            "Run 'hum rooms' to list existing rooms, or create one with swarm.room(name).",
          );
        }

        const pinned = await images.resolve(imageRef);
        const mem = COMPUTER_SIZES[size].memory;
        await ensureCapacity(mem, clean);

        let keepWorkspace = false;
        try {
          keepWorkspace = await provider.hasWorkspace(computerId);
        } catch (error) {
          throw toHumError(error, `check workspace for '${clean}'`);
        }

        const spec: MachineSpec = {
          computer_id: computerId,
          name: clean,
          swarm: swarmName,
          generation: existing ? existing.generation : 1,
          toolset: pinned.toolset,
          image: pinned.reference,
          size,
          boot_disk_bytes: BOOT_DISK_BYTES,
          workspace_bytes: WORKSPACE_BYTES,
          workspace: keepWorkspace ? "keep" : "empty",
        };

        let created: MachineView;
        try {
          created = await provider.ensure(spec, newOp());
        } catch (error) {
          throw toHumError(error, `create room '${clean}'`);
        }

        const currentTime = now();
        const rec: RoomRecord = {
          name: clean,
          computerId,
          generation: created.generation,
          size: created.size,
          image: pinned.reference,
          idleMs,
          keepAwakeMs,
          keepAwakeUntil: keepAwakeMs > 0 ? currentTime + keepAwakeMs : 0,
          lastUsedAt: currentTime,
          lastBoot: created.boot,
          state: "awake",
          activeCalls: 0,
          idleTimer: null,
        };
        records.set(clean, rec);
        namesByComputerId.set(computerId, clean);
        meter.observe(clean, "awake", COMPUTER_SIZES[created.size].memory);
        scheduleIdleTimer(rec);
        return rec;
      });

      return makeRoomHandle(record);
    },

    async rooms(): Promise<RoomSummary[]> {
      ensureOpen();
      let listed: MachineView[];
      try {
        listed = await provider.list();
      } catch (error) {
        throw toHumError(error, "list rooms");
      }
      const seenIds = new Set<string>();
      const out: RoomSummary[] = [];
      for (const view of listed) {
        if (view.swarm !== undefined && view.swarm !== swarmName) continue;
        const name = view.name ?? namesByComputerId.get(view.computer_id);
        if (!name) continue;
        if (view.swarm === undefined && computerIdFor(swarmName, name) !== view.computer_id) continue;
        namesByComputerId.set(view.computer_id, name);
        seenIds.add(view.computer_id);
        const state = mapMachineState(view.state);
        const memory = COMPUTER_SIZES[view.size].memory;
        const rec = records.get(name);
        if (rec) {
          rec.state = state;
          rec.generation = view.generation;
          rec.size = view.size;
          if (view.boot) rec.lastBoot = view.boot;
        }
        meter.observe(name, state, memory);
        out.push({ name, state, memory });
      }
      // Drop tracked records whose machines were removed externally.
      for (const [name, rec] of [...records]) {
        if (!seenIds.has(rec.computerId)) {
          clearIdleTimer(rec);
          records.delete(name);
          meter.remove(name);
        }
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },

    async copy(from: string, to: string): Promise<Room> {
      ensureOpen();
      const fromName = validateRoomName(from);
      const toName = validateRoomName(to);
      if (fromName === toName) {
        throw new HumError("refused", `Cannot copy room '${fromName}' onto itself.`, "Choose a different destination room name.");
      }
      const srcRecord = await findOrObserveRecord(fromName);
      if (!srcRecord) {
        throw new HumError("not_found", `Source room '${fromName}' does not exist.`, "Create the source room with swarm.room(name) before copying it.");
      }

      if (!copyWarned) {
        copyWarned = true;
        warn(COPY_MEMORY_WARNING);
      }

      const dstComputerId = computerIdFor(swarmName, toName);

      const dstRecord = await withAwakeRoom(srcRecord, async () => {
        return turns.take(dstComputerId, async () => {
          let srcView: MachineView | null;
          try {
            srcView = await provider.observe(srcRecord.computerId);
          } catch (error) {
            throw toHumError(error, `observe source room '${fromName}'`);
          }
          if (!srcView) {
            throw new HumError("not_found", `Source room '${fromName}' no longer exists.`, "Create it again with swarm.room(name).");
          }
          const existingDst = await provider.observe(dstComputerId).catch((error) => { throw toHumError(error, `observe '${toName}'`); });
          const nextGeneration = existingDst ? existingDst.generation + 1 : 1;
          const mem = COMPUTER_SIZES[srcView.size].memory;
          await ensureCapacity(mem, toName, fromName);

          const destSpec: MachineSpec = {
            computer_id: dstComputerId,
            name: toName,
            swarm: swarmName,
            generation: nextGeneration,
            toolset: srcView.toolset,
            image: srcRecord.image,
            size: srcView.size,
            boot_disk_bytes: BOOT_DISK_BYTES,
            workspace_bytes: WORKSPACE_BYTES,
            workspace: "empty",
          };

          const t0 = performance.now();
          let forked: MachineView;
          try {
            forked = await provider.fork({ computer_id: srcRecord.computerId, generation: srcView.generation }, destSpec, newOp());
          } catch (error) {
            throw toHumError(error, `copy '${fromName}' to '${toName}'`);
          }
          const ms = Math.round(performance.now() - t0);

          const currentTime = now();
          const prevRec = records.get(toName);
          if (prevRec) clearIdleTimer(prevRec);
          const rec: RoomRecord = {
            name: toName,
            computerId: dstComputerId,
            generation: forked.generation,
            size: forked.size,
            image: srcRecord.image,
            idleMs: prevRec?.idleMs ?? srcRecord.idleMs,
            keepAwakeMs: prevRec?.keepAwakeMs ?? srcRecord.keepAwakeMs,
            keepAwakeUntil: srcRecord.keepAwakeMs > 0 ? currentTime + srcRecord.keepAwakeMs : 0,
            lastUsedAt: currentTime,
            lastBoot: forked.boot,
            state: "awake",
            activeCalls: 0,
            idleTimer: null,
          };
          records.set(toName, rec);
          namesByComputerId.set(dstComputerId, toName);
          meter.observe(toName, "awake", COMPUTER_SIZES[forked.size].memory);
          emit({ type: "copy", at: currentTime, room: fromName, to: toName, ms });
          scheduleIdleTimer(rec);
          return rec;
        });
      });

      return makeRoomHandle(dstRecord);
    },

    async pass(from: string, to: string, paths: string[], note?: string): Promise<void> {
      ensureOpen();
      const fromName = validateRoomName(from);
      const toName = validateRoomName(to);
      if (!Array.isArray(paths) || paths.length === 0) {
        throw new HumError("refused", "pass() requires at least one workspace file path.", "Pass an array of relative file paths inside /workspace, e.g. ['fix.patch'].");
      }
      const cleanPaths = paths.map((p) => normalizeWorkspacePath(p, { allowEmpty: false }));

      const srcRecord = await findOrObserveRecord(fromName);
      if (!srcRecord) {
        throw new HumError("not_found", `Source room '${fromName}' does not exist.`, "Create it with swarm.room(name) before passing files.");
      }
      const dstRecord = await findOrObserveRecord(toName);
      if (!dstRecord) {
        throw new HumError("not_found", `Destination room '${toName}' does not exist.`, "Create it with swarm.room(name) or swarm.copy() before passing files.");
      }

      // Read all files from source first so pass works even when capacity fits only one room at a time.
      const payloads: { path: string; bytes: Uint8Array }[] = [];
      await withAwakeRoom(srcRecord, async () => {
        const target = targetOf(srcRecord);
        for (const relPath of cleanPaths) {
          try {
            const real = await resolveExistingWorkspacePath(provider, target, relPath);
            const st = await provider.files.stat(target, real);
            if (!st) throw new HumError("not_found", `File '${relPath}' not found in room '${fromName}'.`, "Check the path with room.list().");
            if (st.type !== "file") {
              throw new HumError("refused", `Cannot pass '${relPath}': it is a ${st.type}, not a regular file.`, "Pass paths to regular files inside /workspace.");
            }
            const parts: Uint8Array[] = [];
            for await (const part of provider.files.stream(target, real)) parts.push(part);
            payloads.push({ path: relPath, bytes: new Uint8Array(Buffer.concat(parts)) });
          } catch (error) {
            throw toHumError(error, `pass read '${relPath}' from '${fromName}'`);
          }
        }
      });

      await withAwakeRoom(dstRecord, async () => {
        const target = targetOf(dstRecord);
        for (const item of payloads) {
          try {
            const real = await resolveWritableWorkspacePath(provider, target, item.path);
            const existing = await provider.files.stat(target, real);
            if (existing && existing.type !== "file") {
              throw new HumError("refused", `Cannot write '${item.path}' in '${toName}': a ${existing.type} exists there.`, "Choose a destination path that is not a directory.");
            }
            await provider.files.write(target, real, item.bytes);
          } catch (error) {
            throw toHumError(error, `pass write '${item.path}' to '${toName}'`);
          }
        }
      });

      emit({
        type: "pass",
        at: now(),
        room: fromName,
        to: toName,
        paths: cleanPaths,
        ...(note !== undefined ? { note } : {}),
      });
    },

    meter(): Meter {
      return meter.snapshot();
    },

    on(event: HumEventType, listener: (e: HumEvent) => void): () => void {
      let subs = listeners.get(event);
      if (!subs) {
        subs = new Set();
        listeners.set(event, subs);
      }
      subs.add(listener);
      return () => {
        subs?.delete(listener);
      };
    },

    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      for (const rec of records.values()) clearIdleTimer(rec);
      await provider.close();
    },
  };

  return swarm;
}

/** Connects to a virtax server (or starts simulated local mode with `{ local: true }`) and returns a HUM swarm controller. */
export async function hum(options: HumOptions = {}): Promise<Hum> {
  checkNodeVersion();

  if (options.local) {
    const { provider } = await openLocalProvider({ ...(options.silent !== undefined ? { silent: options.silent } : {}) });
    return createHumWithProvider(provider, { ...options, simulated: true });
  }

  const endpoint = options.endpoint ?? process.env["HUM_ENDPOINT"];
  const apiKey = options.apiKey ?? process.env["HUM_API_KEY"];
  if (!endpoint || !apiKey) {
    throw new HumError(
      "unreachable",
      "Missing virtax endpoint or API key.",
      "Pass { endpoint, apiKey } to hum(), set HUM_ENDPOINT and HUM_API_KEY, or pass { local: true } for simulated local mode.",
    );
  }

  try {
    const { connect } = await import("virtax");
    const client = await connect({ endpoint, apiKey });
    const provider = new VirtaxProvider(client);
    return createHumWithProvider(provider, { ...options, client, simulated: false });
  } catch (error) {
    throw toHumError(error, "connect to virtax");
  }
}
