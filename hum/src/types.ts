export type RoomSize = "small" | "large";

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
  /** Default OCI image reference for rooms created without an explicit `image`. */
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
  /** Set to false to look up an existing room directly by name without creating it. */
  create?: boolean;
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
