export { hum, HumError } from "./index.ts";
export type {
  FileEntry,
  Hum,
  HumErrorCode,
  HumEvent,
  HumEventType as HumEventName,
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

export type RoomInfo = import("./types.ts").RoomSummary & { lastUsed?: number };
