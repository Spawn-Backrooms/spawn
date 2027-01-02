import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
mkdirSync(dist, { recursive: true });

const EXTERNAL = [
  "virtax",
  "virtax/testing",
  "@modelcontextprotocol/sdk",
  "@modelcontextprotocol/sdk/*",
  "zod",
];

const shared = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: false,
  external: EXTERNAL,
};

await build({
  ...shared,
  entryPoints: [resolve(root, "src/index.ts")],
  outfile: resolve(dist, "index.js"),
});

// Thin CLI launcher with zero static imports so the Node >= 24 guard runs
// immediately even on older Node versions (such as Node 22).
await build({
  entryPoints: [resolve(root, "src/cli.ts")],
  outfile: resolve(dist, "cli.js"),
  bundle: false,
  platform: "node",
  format: "esm",
  target: "node18",
  banner: { js: "#!/usr/bin/env node" },
});
chmodSync(resolve(dist, "cli.js"), 0o755);

await build({
  ...shared,
  entryPoints: [resolve(root, "src/cli-main.ts")],
  outfile: resolve(dist, "cli-main.js"),
});

await build({
  ...shared,
  entryPoints: [resolve(root, "src/mcp.ts")],
  outfile: resolve(dist, "mcp.js"),
});

const dts = `export type RoomSize = "small" | "large";

export type RoomState = "awake" | "asleep" | "off";

export type HumErrorCode =
  | "not_found"
  | "no_space"
  | "already_ran"
  | "timeout"
  | "unreachable"
  | "refused";

export interface HumOptions {
  /** Virtax API endpoint. Falls back to HUM_ENDPOINT when omitted. */
  endpoint?: string;
  /** Virtax API key. Falls back to HUM_API_KEY when omitted. */
  apiKey?: string;
  /** Simulated local mode backed by virtax's test control plane (no VM isolation). */
  local?: boolean;
  /** Swarm identifier scoping room computer IDs (defaults to "default"). */
  swarm?: string;
  /** Default OCI image reference for rooms created without an explicit \`image\`. */
  image?: string;
  /** Default room size ("small" | "large", defaults to "small"). */
  size?: RoomSize;
  /** Default idle sleep timeout in ms (defaults to 600000). */
  idleMs?: number;
  /** Suppress the one-line simulated mode notice on stderr (for structured callers). */
  silent?: boolean;
}

export interface RoomOptions {
  image?: string;
  size?: RoomSize;
  /** Idle sleep timeout in ms (defaults to 600000). */
  idleMs?: number;
  /** Keep this room awake for at least this duration after each activity. */
  keepAwakeMs?: number;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  id?: string;
  onOutput?: (text: string) => void;
}

export interface RunResult {
  code: number;
  output: string;
  ms: number;
}

export interface FileEntry {
  name: string;
  type: string;
  bytes: number;
}

export interface RoomSummary {
  name: string;
  state: RoomState;
  memory: number;
}

export interface WakeResult {
  ms: number;
  sameBoot: boolean;
}

export interface Room {
  readonly name: string;
  run(command: string | string[], options?: RunOptions): Promise<RunResult>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: string | Uint8Array): Promise<void>;
  list(path?: string): Promise<FileEntry[]>;
  delete(path: string): Promise<void>;
  sleep(): Promise<void>;
  wake(): Promise<WakeResult>;
  remove(): Promise<void>;
}

export interface Meter {
  rooms: number;
  awake: number;
  memoryAwake: number;
  memoryAlwaysOn: number;
  gbMinutes: number;
  gbMinutesAlwaysOn: number;
  wakes: number;
  sleeps: number;
}

export type HumEventType = "wake" | "sleep" | "run" | "copy" | "pass";

export interface HumEvent {
  type: HumEventType;
  at: number;
  room: string;
  to?: string;
  ms?: number;
  sameBoot?: boolean;
  code?: number;
  command?: string | string[];
  paths?: string[];
  note?: string;
  reason?: "idle" | "capacity" | "manual";
}

export interface Hum {
  room(name: string, options?: RoomOptions): Promise<Room>;
  rooms(): Promise<RoomSummary[]>;
  copy(from: string, to: string): Promise<Room>;
  pass(from: string, to: string, paths: string[], note?: string): Promise<void>;
  meter(): Meter;
  on(event: HumEventType, listener: (e: HumEvent) => void): () => void;
  close(): Promise<void>;
}

export declare class HumError extends Error {
  readonly code: HumErrorCode;
  readonly hint: string;
  constructor(code: HumErrorCode, message: string, hint: string, options?: ErrorOptions);
}

export declare function hum(options?: HumOptions): Promise<Hum>;
`;

writeFileSync(resolve(dist, "index.d.ts"), dts, "utf8");
