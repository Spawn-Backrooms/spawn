import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import {
  computeMeterSavings,
  createStyle,
  formatBytes,
  formatDuration,
  formatError,
  formatMeter,
  formatRoomsTable,
  LOCAL_MODE_NOTICE,
  type Style,
} from "./cli-format.ts";
import { runDemo } from "./demo.ts";
import { runDoctor } from "./doctor.ts";
import { sleepIdleMcpRooms, startHumMcpStdio } from "./mcp.ts";
import {
  hum,
  HumError,
  type Hum,
  type HumOptions,
  type Room,
  type RoomOptions,
  type RoomSize,
} from "./runtime.ts";

const PACKAGE_NAME = "@spawn-backrooms/hum";
const PACKAGE_VERSION = "0.1.0";

const COMMANDS = [
  "demo",
  "rooms",
  "run",
  "put",
  "get",
  "sleep",
  "wake",
  "copy",
  "pass",
  "meter",
  "rm",
  "doctor",
  "mcp",
] as const;

type CommandName = (typeof COMMANDS)[number];

export interface GlobalFlags {
  json: boolean;
  help: boolean;
  version: boolean;
  local: boolean;
  keepAwake: boolean;
  endpoint?: string;
  apiKey?: string;
  swarm?: string;
  image?: string;
  size?: RoomSize;
}

interface ParsedArgs {
  command?: string;
  flags: GlobalFlags;
  positionals: string[];
  passthrough: string[];
  hasPassthrough: boolean;
  cwd?: string;
  timeoutMs?: number;
  id?: string;
  note?: string;
  yes: boolean;
}

class UsageError extends Error {
  readonly hint: string;
  constructor(message: string, hint: string) {
    super(message);
    this.name = "UsageError";
    this.hint = hint;
  }
}

const GLOBAL_OPTIONS_HELP = `Global options:
  --json                 Machine-readable JSON output (no ANSI colors)
  --local                Simulated local mode (no server or VM isolation)
  --keep-awake           Leave room awake after command finishes (default sleeps it)
  --endpoint <url>       Virtax server endpoint (or HUM_ENDPOINT)
  --api-key <key>        Virtax API key (or HUM_API_KEY)
  --swarm <name>         Swarm name (or HUM_SWARM, default "default")
  --image <ref>          OCI image reference (or HUM_IMAGE)
  --size <small|large>   Room size: small (2 GiB) or large (4 GiB)
  -h, --help             Show help`;

const TOP_LEVEL_HELP = `hum — Autonomous computers for agent swarms, built on virtax.

Usage:
  hum <command> [options]

Commands:
  demo       Run the full swarm walkthrough in simulated local mode
  rooms      List rooms with state, memory, and last used time
  run        Run a command in a room, streaming output and exit code
  put        Upload a local file into a room's /workspace
  get        Download a file from a room's /workspace
  sleep      Put a room to sleep while keeping its memory and files
  wake       Wake a sleeping room and print real wake latency
  copy       Copy a whole running room into another room
  pass       Pass files from one room's /workspace to another
  meter      Show awake vs always-on memory and GB-minutes saved
  rm         Remove a room and its workspace (asks first, or --yes)
  doctor     Check Node.js, endpoint, API key, virtax version, memory, and disk
  mcp        Start the official MCP server over stdio

${GLOBAL_OPTIONS_HELP}
  -V, --version          Print version

Example:
  hum demo`;

const COMMAND_HELP: Record<CommandName, string> = {
  demo: `hum demo — Run the complete swarm walkthrough in simulated local mode.

Usage:
  hum demo [--json]

${GLOBAL_OPTIONS_HELP}

Example:
  hum demo`,

  rooms: `hum rooms — List rooms in the swarm (name, state, memory, last used).

Usage:
  hum rooms [global options]

${GLOBAL_OPTIONS_HELP}

Example:
  hum rooms --json`,

  run: `hum run — Run a command inside a room's /workspace and return its exit code.

Usage:
  hum run <room> [--cwd <dir>] [--timeout <ms>] [--id <id>] -- <command...>

Options:
  --cwd <dir>            Working directory inside /workspace
  --timeout <ms>         Timeout in milliseconds
  --id <id>              Idempotency ID so the same command never runs twice

${GLOBAL_OPTIONS_HELP}

Example:
  hum run coder --local -- node -e "console.log('ready')"`,

  put: `hum put — Copy a local file into a room's /workspace.

Usage:
  hum put <room> <local-path> [remote-path]

${GLOBAL_OPTIONS_HELP}

Example:
  hum put coder ./app.js src/app.js`,

  get: `hum get — Read a file from a room's /workspace to a local file or stdout.

Usage:
  hum get <room> <remote-path> [local-path]

Notes:
  Writes to stdout when local-path is "-" or when stdout is piped.
  Writes to ./<basename> when local-path is omitted on an interactive terminal.

${GLOBAL_OPTIONS_HELP}

Example:
  hum get coder fix.patch ./fix.patch`,

  sleep: `hum sleep — Put a room to sleep to free RAM while keeping memory and files.

Usage:
  hum sleep <room>

${GLOBAL_OPTIONS_HELP}

Example:
  hum sleep coder`,

  wake: `hum wake — Wake a sleeping room and print the real measured wake latency.

Usage:
  hum wake <room>

${GLOBAL_OPTIONS_HELP}

Example:
  hum wake coder`,

  copy: `hum copy — Copy a whole running room (memory, files, programs) into another room.

Usage:
  hum copy <from> <to>

${GLOBAL_OPTIONS_HELP}

Example:
  hum copy coder reviewer`,

  pass: `hum pass — Pass one or more files from one room's /workspace to another.

Usage:
  hum pass <from> <to> <path...> [--note <text>]

Options:
  --note <text>          Optional handoff note

${GLOBAL_OPTIONS_HELP}

Example:
  hum pass reviewer coder fix.patch --note "Fix off-by-one bug"`,

  meter: `hum meter — Show current awake memory and GB-minutes against always-on.

Usage:
  hum meter [global options]

${GLOBAL_OPTIONS_HELP}

Example:
  hum meter --local --json`,

  rm: `hum rm — Remove a room and its workspace.

Usage:
  hum rm <room> [--yes]

Options:
  -y, --yes              Confirm removal without an interactive prompt

${GLOBAL_OPTIONS_HELP}

Example:
  hum rm coder --yes`,

  doctor: `hum doctor — Check Node.js, endpoint, API key, virtax version, and free memory/disk.

Usage:
  hum doctor [--local] [--json]

${GLOBAL_OPTIONS_HELP}

Example:
  hum doctor --json`,

  mcp: `hum mcp — Start the official Model Context Protocol (MCP) server over stdio.

Usage:
  hum mcp [--local] [--endpoint <url>] [--api-key <key>]

${GLOBAL_OPTIONS_HELP}

Example:
  hum mcp --local`,
};

function isCommandName(name: string | undefined): name is CommandName {
  return name !== undefined && (COMMANDS as readonly string[]).includes(name);
}

function parsePositiveInt(raw: string, flagName: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new UsageError(
      `Invalid value "${raw}" for ${flagName}.`,
      `Pass a positive integer in milliseconds, for example ${flagName} 30000.`,
    );
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new UsageError(
      `Invalid value "${raw}" for ${flagName}.`,
      `Pass a positive integer greater than 0 for ${flagName}.`,
    );
  }
  return n;
}

function parseSize(raw: string): RoomSize {
  if (raw === "small" || raw === "large") return raw;
  throw new UsageError(
    `Invalid room size "${raw}".`,
    'Choose "--size small" (2 GiB) or "--size large" (4 GiB).',
  );
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags: GlobalFlags = {
    json: false,
    help: false,
    version: false,
    local: false,
    keepAwake: false,
  };
  const positionals: string[] = [];
  const passthrough: string[] = [];
  let hasPassthrough = false;
  let command: string | undefined;
  let cwd: string | undefined;
  let timeoutMs: number | undefined;
  let id: string | undefined;
  let note: string | undefined;
  let yes = false;

  const takeValue = (flag: string, inlineValue: string | undefined, idx: number): [string, number] => {
    if (inlineValue !== undefined) return [inlineValue, idx];
    const next = argv[idx + 1];
    if (next === undefined) {
      throw new UsageError(
        `Missing value for ${flag}.`,
        `Provide a value right after ${flag}.`,
      );
    }
    return [next, idx + 1];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;

    if (token === "--") {
      hasPassthrough = true;
      passthrough.push(...argv.slice(i + 1));
      break;
    }

    // For `hum run <room> <cmd...>` without `--`, once `<room>` and the first command token
    // are seen, treat remaining tokens verbatim as part of the command.
    if (command === "run" && positionals.length >= 2) {
      positionals.push(token);
      continue;
    }

    if (token === "-h" || token === "--help") {
      flags.help = true;
      continue;
    }
    if (token === "-V" || token === "--version") {
      flags.version = true;
      continue;
    }
    if (token === "--json") {
      flags.json = true;
      continue;
    }
    if (token === "--local") {
      flags.local = true;
      continue;
    }
    if (token === "--keep-awake") {
      flags.keepAwake = true;
      continue;
    }
    if (token === "-y" || token === "--yes") {
      yes = true;
      continue;
    }

    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      const flagName = eq === -1 ? token : token.slice(0, eq);
      const inlineValue = eq === -1 ? undefined : token.slice(eq + 1);

      switch (flagName) {
        case "--endpoint": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          flags.endpoint = val;
          i = nextIdx;
          continue;
        }
        case "--api-key": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          flags.apiKey = val;
          i = nextIdx;
          continue;
        }
        case "--swarm": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          flags.swarm = val;
          i = nextIdx;
          continue;
        }
        case "--image": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          flags.image = val;
          i = nextIdx;
          continue;
        }
        case "--size": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          flags.size = parseSize(val);
          i = nextIdx;
          continue;
        }
        case "--cwd": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          cwd = val;
          i = nextIdx;
          continue;
        }
        case "--timeout":
        case "--timeout-ms": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          timeoutMs = parsePositiveInt(val, flagName);
          i = nextIdx;
          continue;
        }
        case "--id": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          id = val;
          i = nextIdx;
          continue;
        }
        case "--note": {
          const [val, nextIdx] = takeValue(flagName, inlineValue, i);
          note = val;
          i = nextIdx;
          continue;
        }
        default:
          throw new UsageError(
            `Unknown option "${flagName}".`,
            command && isCommandName(command)
              ? `Run 'hum ${command} --help' to see supported options.`
              : "Run 'hum --help' to see supported commands and options.",
          );
      }
    }

    if (token.startsWith("-") && token !== "-") {
      throw new UsageError(
        `Unknown option "${token}".`,
        command && isCommandName(command)
          ? `Run 'hum ${command} --help' to see supported options.`
          : "Run 'hum --help' to see supported commands and options.",
      );
    }

    if (!command) {
      command = token;
    } else {
      positionals.push(token);
    }
  }

  return {
    command,
    flags,
    positionals,
    passthrough,
    hasPassthrough,
    cwd,
    timeoutMs,
    id,
    note,
    yes,
  };
}

function buildHumOptions(flags: GlobalFlags): HumOptions {
  return {
    local: flags.local,
    endpoint: flags.endpoint ?? process.env.HUM_ENDPOINT,
    apiKey: flags.apiKey ?? process.env.HUM_API_KEY,
    swarm: flags.swarm ?? process.env.HUM_SWARM ?? "default",
    image: flags.image ?? process.env.HUM_IMAGE,
    size: flags.size,
    silent: true,
  };
}

function buildRoomOptions(flags: GlobalFlags): RoomOptions {
  const opts: RoomOptions = {};
  const image = flags.image ?? process.env.HUM_IMAGE;
  if (image) opts.image = image;
  if (flags.size) opts.size = flags.size;
  return opts;
}

export interface CliDeps {
  openSwarm?: (flags: GlobalFlags) => Promise<Hum>;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

async function defaultOpenSwarm(flags: GlobalFlags): Promise<Hum> {
  return hum(buildHumOptions(flags));
}

async function findExistingRoom(swarm: Hum, roomName: string) {
  return swarm.room(roomName, { create: false });
}

async function sleepAfterCommand(
  rooms: Room[],
  flags: GlobalFlags,
  options: { silentNotice?: boolean; writeStderr?: (text: string) => void } = {},
): Promise<boolean> {
  if (flags.keepAwake || rooms.length === 0) return false;
  const slept: string[] = [];
  for (const room of rooms) {
    try {
      await room.sleep();
      slept.push(room.name);
    } catch {
      // Best-effort sleep so command exit status / error is never masked.
    }
  }
  if (slept.length > 0 && !options.silentNotice) {
    const label = slept.length === 1 ? `"${slept[0]}"` : slept.map((n) => `"${n}"`).join(", ");
    const writeErr = options.writeStderr ?? ((text: string) => { process.stderr.write(text); });
    writeErr(`hum: put ${label} to sleep (pass --keep-awake to leave it awake)\n`);
  }
  return slept.length > 0;
}

function emitLocalNotice(flags: GlobalFlags, toStderr: boolean): void {
  if (!flags.local) return;
  if (flags.json) return;
  const target = toStderr ? process.stderr : process.stdout;
  target.write(`${LOCAL_MODE_NOTICE}\n`);
}

async function runCommand(parsed: ParsedArgs, style: Style, deps: CliDeps = {}): Promise<number> {
  const { command, flags } = parsed;
  const openSwarm = deps.openSwarm ?? defaultOpenSwarm;

  if (flags.version && !command) {
    if (flags.json) {
      process.stdout.write(
        `${JSON.stringify({ name: PACKAGE_NAME, version: PACKAGE_VERSION })}\n`,
      );
    } else {
      process.stdout.write(`${PACKAGE_NAME} ${PACKAGE_VERSION}\n`);
    }
    return 0;
  }

  if (!command) {
    process.stdout.write(`${TOP_LEVEL_HELP}\n`);
    return flags.help ? 0 : 2;
  }

  if (!isCommandName(command)) {
    throw new UsageError(
      `Unknown command "${command}".`,
      "Run 'hum --help' to list all available commands.",
    );
  }

  if (flags.help) {
    process.stdout.write(`${COMMAND_HELP[command]}\n`);
    return 0;
  }

  switch (command) {
    case "demo": {
      await runDemo({ json: flags.json, style });
      return 0;
    }

    case "doctor": {
      const report = await runDoctor({
        local: flags.local,
        endpoint: flags.endpoint,
        apiKey: flags.apiKey,
        json: flags.json,
        style,
      });
      return report.ok ? 0 : 1;
    }

    case "mcp": {
      if (flags.local) {
        // Stdio MCP must never write non-JSON-RPC text to stdout.
        process.stderr.write(`${LOCAL_MODE_NOTICE}\n`);
      }
      const swarm = await openSwarm(flags);
      const server = await startHumMcpStdio(swarm, {
        defaultRoomOptions: buildRoomOptions(flags),
      });

      let closing = false;
      const shutdown = async () => {
        if (closing) return;
        closing = true;
        await sleepIdleMcpRooms(server).catch(() => {});
        await server.close().catch(() => {});
        await swarm.close().catch(() => {});
      };

      await new Promise<void>((resolve) => {
        const done = () => {
          void shutdown().finally(resolve);
        };
        process.once("SIGINT", done);
        process.once("SIGTERM", done);
        process.stdin.once("end", done);
        process.stdin.once("close", done);
      });
      return 0;
    }

    case "rooms": {
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      try {
        const rooms = await swarm.rooms();
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                swarm: flags.swarm ?? process.env.HUM_SWARM ?? "default",
                simulated: flags.local,
                rooms,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          process.stdout.write(`${formatRoomsTable(rooms, style)}\n`);
        }
        return 0;
      } finally {
        await swarm.close();
      }
    }

    case "run": {
      const roomName = parsed.positionals[0];
      const cmdTokens = parsed.hasPassthrough
        ? parsed.passthrough
        : parsed.positionals.slice(1);
      if (!roomName || cmdTokens.length === 0) {
        throw new UsageError(
          "hum run requires a room name and a command.",
          'Example: hum run coder --local -- node -e "console.log(1 + 1)"',
        );
      }
      emitLocalNotice(flags, true);
      const swarm = await openSwarm(flags);
      let room: Room | null = null;
      let threw = false;
      try {
        room = await swarm.room(roomName, buildRoomOptions(flags));
        let streamed = false;
        const result = await room.run(cmdTokens, {
          ...(parsed.cwd !== undefined ? { cwd: parsed.cwd } : {}),
          ...(parsed.timeoutMs !== undefined ? { timeoutMs: parsed.timeoutMs } : {}),
          ...(parsed.id !== undefined ? { id: parsed.id } : {}),
          onOutput: flags.json
            ? undefined
            : (text: string) => {
                streamed = true;
                process.stdout.write(text);
              },
        });
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                room: roomName,
                code: result.code,
                output: result.output,
                ms: result.ms,
              },
              null,
              2,
            )}\n`,
          );
        } else if (!streamed && result.output.length > 0) {
          process.stdout.write(result.output);
        }
        return result.code;
      } catch (err) {
        threw = true;
        throw err;
      } finally {
        if (room) {
          await sleepAfterCommand([room], flags, {
            silentNotice: threw && flags.json,
            ...(deps.stderr ? { writeStderr: deps.stderr } : {}),
          });
        }
        await swarm.close();
      }
    }

    case "put": {
      const [roomName, localPath, remoteArg] = parsed.positionals;
      if (!roomName || !localPath) {
        throw new UsageError(
          "hum put requires <room> and <local-path>.",
          "Example: hum put coder ./app.js",
        );
      }
      let data: Uint8Array;
      try {
        const st = statSync(localPath);
        if (st.isDirectory()) {
          throw new HumError(
            "refused",
            `"${localPath}" is a directory, not a file.`,
            "Pass a single file path to 'hum put'.",
          );
        }
        data = new Uint8Array(readFileSync(localPath));
      } catch (err) {
        if (err instanceof HumError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        throw new HumError(
          "not_found",
          `Could not read local file "${localPath}": ${msg}`,
          "Verify the local path exists and is readable.",
        );
      }
      const remotePath = remoteArg ?? path.basename(localPath);
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      let room: Room | null = null;
      let threw = false;
      try {
        room = await swarm.room(roomName, buildRoomOptions(flags));
        await room.write(remotePath, data);
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                room: roomName,
                localPath,
                remotePath,
                bytes: data.byteLength,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          process.stdout.write(
            `put ${localPath} -> ${roomName}:/workspace/${remotePath} (${formatBytes(data.byteLength)})\n`,
          );
        }
        return 0;
      } catch (err) {
        threw = true;
        throw err;
      } finally {
        if (room) {
          await sleepAfterCommand([room], flags, {
            silentNotice: threw && flags.json,
            ...(deps.stderr ? { writeStderr: deps.stderr } : {}),
          });
        }
        await swarm.close();
      }
    }

    case "get": {
      const [roomName, remotePath, localArg] = parsed.positionals;
      if (!roomName || !remotePath) {
        throw new UsageError(
          "hum get requires <room> and <remote-path>.",
          "Example: hum get coder app.js ./app.js",
        );
      }
      const toStdout =
        !flags.json && (localArg === "-" || (localArg === undefined && !process.stdout.isTTY));
      emitLocalNotice(flags, toStdout);
      const swarm = await openSwarm(flags);
      let room: Room | null = null;
      let threw = false;
      try {
        room = await findExistingRoom(swarm, roomName);
        const data = await room.read(remotePath);
        if (flags.json) {
          let writtenTo: string | null = null;
          if (localArg && localArg !== "-") {
            writeFileSync(localArg, data);
            writtenTo = localArg;
          }
          process.stdout.write(
            `${JSON.stringify(
              {
                room: roomName,
                remotePath,
                localPath: writtenTo,
                bytes: data.byteLength,
                contentBase64: Buffer.from(data).toString("base64"),
              },
              null,
              2,
            )}\n`,
          );
        } else if (toStdout) {
          process.stdout.write(data);
        } else {
          const dest = localArg ?? path.posix.basename(remotePath);
          writeFileSync(dest, data);
          process.stdout.write(
            `get ${roomName}:/workspace/${remotePath} -> ${dest} (${formatBytes(data.byteLength)})\n`,
          );
        }
        return 0;
      } catch (err) {
        threw = true;
        throw err;
      } finally {
        if (room) {
          await sleepAfterCommand([room], flags, {
            silentNotice: threw && flags.json,
            ...(deps.stderr ? { writeStderr: deps.stderr } : {}),
          });
        }
        await swarm.close();
      }
    }

    case "sleep": {
      const [roomName] = parsed.positionals;
      if (!roomName) {
        throw new UsageError("hum sleep requires <room>.", "Example: hum sleep coder");
      }
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      try {
        const room = await findExistingRoom(swarm, roomName);
        await room.sleep();
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify({ room: roomName, state: "asleep" }, null, 2)}\n`,
          );
        } else {
          process.stdout.write(`${roomName}: asleep\n`);
        }
        return 0;
      } finally {
        await swarm.close();
      }
    }

    case "wake": {
      const [roomName] = parsed.positionals;
      if (!roomName) {
        throw new UsageError("hum wake requires <room>.", "Example: hum wake coder");
      }
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      try {
        const room = await findExistingRoom(swarm, roomName);
        const woke = await room.wake();
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                room: roomName,
                state: "awake",
                ms: woke.ms,
                sameBoot: woke.sameBoot,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          process.stdout.write(
            `${roomName}: awake in ${formatDuration(woke.ms)} (sameBoot=${String(woke.sameBoot)})\n`,
          );
        }
        return 0;
      } finally {
        await swarm.close();
      }
    }

    case "copy": {
      const [from, to] = parsed.positionals;
      if (!from || !to) {
        throw new UsageError(
          "hum copy requires <from> and <to> room names.",
          "Example: hum copy coder reviewer",
        );
      }
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      let created: Room | null = null;
      let threw = false;
      try {
        created = await swarm.copy(from, to);
        const stateAfter = flags.keepAwake ? "awake" : "asleep";
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                from,
                to: created.name,
                state: stateAfter,
                warning: "Running memory was copied inside the same swarm, including keys in memory.",
              },
              null,
              2,
            )}\n`,
          );
        } else {
          process.stdout.write(`copied ${from} -> ${created.name} (${stateAfter})\n`);
          process.stderr.write(
            "note: copy transfers running memory (including any keys in memory) inside the same swarm.\n",
          );
        }
        return 0;
      } catch (err) {
        threw = true;
        throw err;
      } finally {
        if (created) {
          const toSleep: Room[] = [created];
          try {
            toSleep.unshift(await findExistingRoom(swarm, from));
          } catch {
            // Source already handled or absent.
          }
          await sleepAfterCommand(toSleep, flags, {
            silentNotice: threw && flags.json,
            ...(deps.stderr ? { writeStderr: deps.stderr } : {}),
          });
        }
        await swarm.close();
      }
    }

    case "pass": {
      const [from, to, ...paths] = parsed.positionals;
      if (!from || !to || paths.length === 0) {
        throw new UsageError(
          "hum pass requires <from>, <to>, and at least one <path>.",
          'Example: hum pass reviewer coder fix.patch --note "Apply fix"',
        );
      }
      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      let succeeded = false;
      let threw = false;
      try {
        await swarm.pass(from, to, paths, parsed.note);
        succeeded = true;
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify(
              {
                from,
                to,
                paths,
                note: parsed.note ?? null,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          const noteSuffix = parsed.note ? ` (${parsed.note})` : "";
          process.stdout.write(`passed ${paths.join(", ")} from ${from} -> ${to}${noteSuffix}\n`);
        }
        return 0;
      } catch (err) {
        threw = true;
        throw err;
      } finally {
        if (succeeded) {
          const toSleep: Room[] = [];
          for (const roomName of from === to ? [from] : [from, to]) {
            try {
              toSleep.push(await findExistingRoom(swarm, roomName));
            } catch {
              // Best-effort lookup.
            }
          }
          await sleepAfterCommand(toSleep, flags, {
            silentNotice: threw && flags.json,
            ...(deps.stderr ? { writeStderr: deps.stderr } : {}),
          });
        }
        await swarm.close();
      }
    }

    case "meter": {
      emitLocalNotice(flags, false);
      const writeOut = deps.stdout ?? ((text: string) => { process.stdout.write(text); });
      const swarm = await openSwarm(flags);
      try {
        await swarm.rooms();
        const meter = swarm.meter();
        const { memorySavedPercent } = computeMeterSavings(meter);
        if (flags.json) {
          writeOut(
            `${JSON.stringify(
              {
                simulated: flags.local,
                rooms: meter.rooms,
                awake: meter.awake,
                memoryAwake: meter.memoryAwake,
                memoryAlwaysOn: meter.memoryAlwaysOn,
                memorySavedPercent,
                note: "GB-minutes and wake/sleep counts start with each process and are omitted in one-shot CLI snapshots.",
              },
              null,
              2,
            )}\n`,
          );
        } else {
          writeOut(`${formatMeter(meter, style, { snapshotOnly: true })}\n`);
        }
        return 0;
      } finally {
        await swarm.close();
      }
    }

    case "rm": {
      const [roomName] = parsed.positionals;
      if (!roomName) {
        throw new UsageError("hum rm requires <room>.", "Example: hum rm coder --yes");
      }
      if (!parsed.yes) {
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
          throw new UsageError(
            `Refused to remove room "${roomName}" without confirmation in a non-interactive shell.`,
            `Re-run with '--yes' to confirm: hum rm ${roomName} --yes`,
          );
        }
        const rl = createInterface({ input: process.stdin, output: process.stderr });
        try {
          const answer = (
            await rl.question(`Remove room "${roomName}" and its workspace? [y/N] `)
          )
            .trim()
            .toLowerCase();
          if (answer !== "y" && answer !== "yes") {
            if (flags.json) {
              process.stdout.write(
                `${JSON.stringify({ room: roomName, removed: false, cancelled: true }, null, 2)}\n`,
              );
            } else {
              process.stderr.write(`Cancelled: room "${roomName}" was not removed.\n`);
            }
            return 1;
          }
        } finally {
          rl.close();
        }
      }

      emitLocalNotice(flags, false);
      const swarm = await openSwarm(flags);
      try {
        const room = await findExistingRoom(swarm, roomName);
        await room.remove();
        if (flags.json) {
          process.stdout.write(
            `${JSON.stringify({ room: roomName, removed: true }, null, 2)}\n`,
          );
        } else {
          process.stdout.write(`removed room "${roomName}"\n`);
        }
        return 0;
      } finally {
        await swarm.close();
      }
    }
  }
}

function hasJsonBeforePassthrough(argv: string[]): boolean {
  for (const token of argv) {
    if (token === "--") return false;
    if (token === "--json") return true;
  }
  return false;
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  let json = hasJsonBeforePassthrough(argv);
  const errStyle = createStyle(json, process.stderr);
  const writeErr = deps.stderr ?? ((text: string) => { process.stderr.write(text); });

  try {
    const parsed = parseArgs(argv);
    json = parsed.flags.json;
    const style = createStyle(json, process.stdout);
    return await runCommand(parsed, style, deps);
  } catch (err) {
    if (err instanceof UsageError) {
      if (json) {
        writeErr(
          `${JSON.stringify({ error: { code: "usage", message: err.message, hint: err.hint } })}\n`,
        );
      } else {
        writeErr(
          `${errStyle.red("usage error:")} ${err.message}\n${errStyle.yellow("hint:")} ${err.hint}\n`,
        );
      }
      return 2;
    }
    writeErr(`${formatError(err, json, errStyle)}\n`);
    return 1;
  }
}

export async function main(argv: string[]): Promise<void> {
  process.exitCode = await runCli(argv);
}
