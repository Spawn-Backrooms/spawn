import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HumError, type Hum, type HumErrorCode, type RoomOptions } from "./runtime.ts";

export const HUM_MCP_SERVER_NAME = "hum";
export const HUM_MCP_SERVER_VERSION = "0.1.0";
export const MAX_OUTPUT_CHARS = 16_384;

export const HUM_MCP_TOOL_NAMES = [
  "hum_rooms",
  "hum_run",
  "hum_read",
  "hum_write",
  "hum_list",
  "hum_sleep",
  "hum_wake",
  "hum_copy",
  "hum_pass",
  "hum_meter",
] as const;

export interface HumMcpOptions {
  defaultRoomOptions?: RoomOptions;
  maxOutputChars?: number;
}

function okResult(payload: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function errorResult(err: unknown): CallToolResult {
  if (err instanceof HumError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            code: err.code,
            message: err.message,
            hint: err.hint,
          }),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  const code: HumErrorCode = "refused";
  const hint = "Inspect room state with hum_rooms and verify tool arguments before retrying.";
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ code, message, hint }),
      },
    ],
  };
}

async function runTool(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return okResult(await fn());
  } catch (err) {
    return errorResult(err);
  }
}

function requireNonEmpty(value: string, field: string, hint: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new HumError("refused", `Missing required "${field}" value.`, hint);
  }
  return trimmed;
}

async function getExistingRoom(swarm: Hum, roomName: string) {
  const cleanName = requireNonEmpty(
    roomName,
    "room",
    "Pass a room name such as 'coder' (call hum_rooms to list existing rooms).",
  );
  return swarm.room(cleanName, { create: false });
}

function truncateRunOutput(output: string, maxChars: number): {
  output: string;
  truncated: boolean;
  omittedBytes: number;
  totalBytes: number;
} {
  const totalBytes = Buffer.byteLength(output, "utf8");
  if (output.length <= maxChars) {
    return { output, truncated: false, omittedBytes: 0, totalBytes };
  }
  const head = output.slice(0, maxChars);
  const omittedBytes = Buffer.byteLength(output.slice(maxChars), "utf8");
  const note =
    `\n\n[output truncated: ${omittedBytes} bytes omitted (${totalBytes} bytes total). ` +
    `To read the full output, redirect the command to a file in /workspace (for example: "<cmd> > output.log 2>&1") ` +
    `and read slices with hum_read using offset and limit.]`;
  return {
    output: head + note,
    truncated: true,
    omittedBytes,
    totalBytes,
  };
}

const idleSleepHandlers = new WeakMap<McpServer, () => Promise<string[]>>();

/** Puts idle awake rooms in this MCP server's swarm to sleep on shutdown. */
export async function sleepIdleMcpRooms(server: McpServer): Promise<string[]> {
  const handler = idleSleepHandlers.get(server);
  return handler ? handler() : [];
}

export function createHumMcpServer(swarm: Hum, options: HumMcpOptions = {}): McpServer {
  const maxOutputChars = options.maxOutputChars ?? MAX_OUTPUT_CHARS;
  const defaultRoomOptions = options.defaultRoomOptions ?? {};
  const activeRooms = new Map<string, number>();

  const trackActive = async <T>(roomNames: string[], fn: () => Promise<T>): Promise<T> => {
    for (const name of roomNames) {
      activeRooms.set(name, (activeRooms.get(name) ?? 0) + 1);
    }
    try {
      return await fn();
    } finally {
      for (const name of roomNames) {
        const next = (activeRooms.get(name) ?? 1) - 1;
        if (next <= 0) activeRooms.delete(name);
        else activeRooms.set(name, next);
      }
    }
  };

  const server = new McpServer({
    name: HUM_MCP_SERVER_NAME,
    version: HUM_MCP_SERVER_VERSION,
  });

  idleSleepHandlers.set(server, async () => {
    const slept: string[] = [];
    let current;
    try {
      current = await swarm.rooms();
    } catch {
      return slept;
    }
    for (const item of current) {
      if (item.state !== "awake") continue;
      if ((activeRooms.get(item.name) ?? 0) > 0) continue;
      try {
        const room = await swarm.room(item.name, { create: false });
        await room.sleep();
        slept.push(item.name);
      } catch {
        // Best-effort sleep on MCP shutdown.
      }
    }
    return slept;
  });

  // 1. hum_rooms (read-only)
  server.registerTool(
    "hum_rooms",
    {
      description:
        "Use this to list every room in the swarm with its awake/asleep state and memory size. Call this first when checking what rooms already exist before creating or targeting one.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () =>
      runTool(async () => {
        const rooms = await swarm.rooms();
        return { rooms };
      }),
  );

  // 2. hum_run
  server.registerTool(
    "hum_run",
    {
      description:
        "Use this to execute a command inside a room's /workspace (creates the room if needed and wakes it if asleep). Long output is truncated; redirect noisy commands to a file in /workspace and inspect slices with hum_read.",
      inputSchema: {
        room: z.string().describe("Target room name (created if it does not exist yet)."),
        command: z
          .union([z.string(), z.array(z.string())])
          .describe("Shell command string or argv array to run inside /workspace."),
        cwd: z.string().optional().describe("Optional working directory inside /workspace."),
        env: z
          .record(z.string(), z.string())
          .optional()
          .describe("Optional environment variables for the command."),
        timeoutMs: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional timeout in milliseconds."),
        id: z
          .string()
          .optional()
          .describe("Optional idempotency ID so the same command is never executed twice."),
        size: z
          .enum(["small", "large"])
          .optional()
          .describe("Optional room size when creating a new room ('small' = 2 GiB, 'large' = 4 GiB)."),
        image: z
          .string()
          .optional()
          .describe("Optional OCI image reference when creating a new room."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ room, command, cwd, env, timeoutMs, id, size, image }) =>
      runTool(async () => {
        const roomName = requireNonEmpty(
          room,
          "room",
          "Provide a room name such as 'coder'.",
        );
        if (typeof command === "string" && command.trim() === "") {
          throw new HumError(
            "refused",
            "Command cannot be empty.",
            "Pass a non-empty command string or argv array.",
          );
        }
        if (Array.isArray(command) && command.length === 0) {
          throw new HumError(
            "refused",
            "Command array cannot be empty.",
            "Pass at least one executable token in command.",
          );
        }
        const roomOpts: RoomOptions = {
          ...defaultRoomOptions,
          ...(size !== undefined ? { size } : {}),
          ...(image !== undefined ? { image } : {}),
        };
        return trackActive([roomName], async () => {
          const handle = await swarm.room(roomName, roomOpts);
          const result = await handle.run(command, {
            ...(cwd !== undefined ? { cwd } : {}),
            ...(env !== undefined ? { env } : {}),
            ...(timeoutMs !== undefined ? { timeoutMs } : {}),
            ...(id !== undefined ? { id } : {}),
          });
          const formatted = truncateRunOutput(result.output, maxOutputChars);
          return {
            room: roomName,
            code: result.code,
            ms: result.ms,
            output: formatted.output,
            truncated: formatted.truncated,
            omittedBytes: formatted.omittedBytes,
            totalBytes: formatted.totalBytes,
          };
        });
      }),
  );

  // 3. hum_read (read-only)
  server.registerTool(
    "hum_read",
    {
      description:
        "Use this to read a file inside a room's /workspace (wakes the room if asleep). Pass offset and limit (in bytes) to read further slices when a file is truncated.",
      inputSchema: {
        room: z.string().describe("Existing room name."),
        path: z.string().describe("Relative file path inside /workspace."),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Optional byte offset to start reading from (default 0)."),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(`Optional max bytes to read in one call (capped at ${MAX_OUTPUT_CHARS}).`),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ room, path: filePath, offset, limit }) =>
      runTool(async () => {
        const cleanPath = requireNonEmpty(
          filePath,
          "path",
          "Provide a relative path inside /workspace such as 'app.js'.",
        );
        const handle = await getExistingRoom(swarm, room);
        const data = await handle.read(cleanPath);
        const totalBytes = data.byteLength;
        const start = offset ?? 0;
        if (start > totalBytes) {
          throw new HumError(
            "refused",
            `Byte offset ${start} is past the end of "${cleanPath}" (${totalBytes} bytes).`,
            `Pass offset between 0 and ${totalBytes}, or omit offset to read from the start.`,
          );
        }
        const effectiveLimit = Math.min(limit ?? maxOutputChars, maxOutputChars);
        const end = Math.min(totalBytes, start + effectiveLimit);
        const slice = data.subarray(start, end);
        let content = Buffer.from(slice).toString("utf8");
        const remainingBytes = totalBytes - end;
        const truncated = remainingBytes > 0;
        if (truncated) {
          content +=
            `\n\n[output truncated: ${remainingBytes} bytes remaining (${totalBytes} bytes total). ` +
            `Call hum_read with room="${handle.name}", path="${cleanPath}", offset=${end}, limit=${effectiveLimit} to read on.]`;
        }
        return {
          room: handle.name,
          path: cleanPath,
          offset: start,
          nextOffset: end,
          bytesRead: slice.byteLength,
          totalBytes,
          truncated,
          remainingBytes,
          content,
        };
      }),
  );

  // 4. hum_write
  server.registerTool(
    "hum_write",
    {
      description:
        "Use this to write or overwrite a file inside a room's /workspace (creates the room if needed and wakes it if asleep). Use base64 encoding for binary payloads.",
      inputSchema: {
        room: z.string().describe("Target room name (created if it does not exist yet)."),
        path: z.string().describe("Relative file path inside /workspace."),
        content: z.string().describe("File content to write."),
        encoding: z
          .enum(["utf8", "base64"])
          .optional()
          .describe("Content encoding: 'utf8' (default) or 'base64'."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ room, path: filePath, content, encoding }) =>
      runTool(async () => {
        const roomName = requireNonEmpty(
          room,
          "room",
          "Provide a room name such as 'coder'.",
        );
        const cleanPath = requireNonEmpty(
          filePath,
          "path",
          "Provide a relative path inside /workspace such as 'app.js'.",
        );
        const handle = await swarm.room(roomName, defaultRoomOptions);
        const payload =
          encoding === "base64" ? new Uint8Array(Buffer.from(content, "base64")) : content;
        const bytes =
          typeof payload === "string" ? Buffer.byteLength(payload, "utf8") : payload.byteLength;
        await handle.write(cleanPath, payload);
        return {
          room: roomName,
          path: cleanPath,
          bytes,
        };
      }),
  );

  // 5. hum_list (read-only)
  server.registerTool(
    "hum_list",
    {
      description:
        "Use this to list files and subdirectories inside a room's /workspace before reading, editing, or running commands.",
      inputSchema: {
        room: z.string().describe("Existing room name."),
        path: z
          .string()
          .optional()
          .describe("Optional subdirectory inside /workspace (defaults to /workspace root)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ room, path: dirPath }) =>
      runTool(async () => {
        const handle = await getExistingRoom(swarm, room);
        const entries = await handle.list(dirPath);
        return {
          room: handle.name,
          path: dirPath ?? "",
          entries,
        };
      }),
  );

  // 6. hum_sleep
  server.registerTool(
    "hum_sleep",
    {
      description:
        "Use this when a room is idle between steps to keep its memory and files while freeing RAM for other rooms.",
      inputSchema: {
        room: z.string().describe("Existing room name to put to sleep."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ room }) =>
      runTool(async () => {
        const handle = await getExistingRoom(swarm, room);
        await handle.sleep();
        return {
          room: handle.name,
          state: "asleep",
        };
      }),
  );

  // 7. hum_wake
  server.registerTool(
    "hum_wake",
    {
      description:
        "Use this to wake a sleeping room back into RAM and observe the real wake duration and whether its previous memory survived (sameBoot).",
      inputSchema: {
        room: z.string().describe("Existing room name to wake."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ room }) =>
      runTool(async () => {
        const handle = await getExistingRoom(swarm, room);
        const result = await handle.wake();
        return {
          room: handle.name,
          state: "awake",
          ms: result.ms,
          sameBoot: result.sameBoot,
        };
      }),
  );

  // 8. hum_copy
  server.registerTool(
    "hum_copy",
    {
      description:
        "Use this to clone an entire running room—memory, files, and programs—into a new room within the same swarm for parallel review or speculative fixes.",
      inputSchema: {
        from: z.string().describe("Existing source room name."),
        to: z.string().describe("New destination room name."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ from, to }) =>
      runTool(async () => {
        const fromName = requireNonEmpty(
          from,
          "from",
          "Provide the name of an existing room to copy from.",
        );
        const toName = requireNonEmpty(
          to,
          "to",
          "Provide a new destination room name to copy into.",
        );
        const created = await swarm.copy(fromName, toName);
        return {
          from: fromName,
          to: created.name,
          state: "awake",
          warning: "Memory and files were copied inside the same swarm, including any keys in memory.",
        };
      }),
  );

  // 9. hum_pass
  server.registerTool(
    "hum_pass",
    {
      description:
        "Use this to hand specific files from one room's /workspace to another room—for example, sending a verified patch or artifact back to an agent room.",
      inputSchema: {
        from: z.string().describe("Existing source room name."),
        to: z.string().describe("Existing destination room name."),
        paths: z
          .array(z.string())
          .describe("Relative file paths inside /workspace to copy from source to destination."),
        note: z.string().optional().describe("Optional handoff note describing what is being passed."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ from, to, paths, note }) =>
      runTool(async () => {
        const fromName = requireNonEmpty(from, "from", "Provide the source room name.");
        const toName = requireNonEmpty(to, "to", "Provide the destination room name.");
        if (paths.length === 0) {
          throw new HumError(
            "refused",
            "No paths provided to pass.",
            "Pass at least one relative file path in paths (for example ['fix.patch']).",
          );
        }
        await swarm.pass(fromName, toName, paths, note);
        return {
          from: fromName,
          to: toName,
          paths,
          note: note ?? null,
        };
      }),
  );

  // 10. hum_meter (read-only)
  server.registerTool(
    "hum_meter",
    {
      description:
        "Use this to check how much memory is currently awake versus always-on, cumulative GB-minutes saved, and sleep/wake counts.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () =>
      runTool(async () => {
        await swarm.rooms();
        const meter = swarm.meter();
        const savedPercent =
          meter.gbMinutesAlwaysOn > 0
            ? Number(
                (
                  ((meter.gbMinutesAlwaysOn - meter.gbMinutes) / meter.gbMinutesAlwaysOn) *
                  100
                ).toFixed(2),
              )
            : 0;
        const memorySavedPercent =
          meter.memoryAlwaysOn > 0
            ? Number(
                (((meter.memoryAlwaysOn - meter.memoryAwake) / meter.memoryAlwaysOn) * 100).toFixed(
                  2,
                ),
              )
            : 0;
        return {
          ...meter,
          savedPercent,
          memorySavedPercent,
        };
      }),
  );

  return server;
}

export async function startHumMcpStdio(
  swarm: Hum,
  options: HumMcpOptions = {},
): Promise<McpServer> {
  const server = createHumMcpServer(swarm, options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}
