import { ComputerRefusal } from "../../services/computer-host/src/contract.ts";
import { ProviderError } from "../../services/computer-host/src/provider.ts";
import type { HumErrorCode } from "./types.ts";

/** Structured error thrown by HUM. Every error includes an actionable `hint`. */
export class HumError extends Error {
  readonly code: HumErrorCode;
  readonly hint: string;

  constructor(code: HumErrorCode, message: string, hint: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "HumError";
    this.code = code;
    this.hint = hint;
  }
}

/** Translates provider, protocol, and transport errors into a `HumError` with an actionable hint. */
export function toHumError(error: unknown, context?: string): HumError {
  if (error instanceof HumError) return error;
  const prefix = context ? `${context}: ` : "";
  if (error instanceof ProviderError) {
    switch (error.fault) {
      case "missing":
      case "gone":
        return new HumError(
          "not_found",
          `${prefix}${error.message}`,
          "Check that the room exists with swarm.rooms(), create it with swarm.room(name), or check the file path under /workspace.",
          { cause: error },
        );
      case "no_space":
        return new HumError(
          "no_space",
          `${prefix}${error.message}`,
          "Put idle rooms to sleep with room.sleep(), remove unused rooms with room.remove(), or free memory and storage pool space on the server.",
          { cause: error },
        );
      case "disk_full":
        return new HumError(
          "no_space",
          `${prefix}${error.message}`,
          "The room's disk is full. Delete temporary or large files inside /workspace and retry.",
          { cause: error },
        );
      case "taken":
        return new HumError(
          "already_ran",
          `${prefix}${error.message}`,
          "A command with this id already ran on this room. Omit options.id or choose a fresh command id.",
          { cause: error },
        );
      case "unreachable":
        return new HumError(
          "unreachable",
          `${prefix}${error.message}`,
          "Verify HUM_ENDPOINT and HUM_API_KEY (or use { local: true } for simulated local mode) and check that the virtax server is reachable.",
          { cause: error },
        );
      case "unclear":
      case "lost":
        return new HumError(
          "timeout",
          `${prefix}${error.message}`,
          "The call timed out or its connection dropped before an answer arrived. Retry the call; idempotent operations reuse existing state.",
          { cause: error },
        );
      case "stale":
        return new HumError(
          "refused",
          `${prefix}${error.message}`,
          "The room was replaced or restarted. Fetch it again with swarm.room(name) and retry.",
          { cause: error },
        );
      case "wrong_state":
        return new HumError(
          "refused",
          `${prefix}${error.message}`,
          "The room is not in the required state for this operation. Wake it with room.wake() or inspect swarm.rooms().",
          { cause: error },
        );
      case "called_off":
        return new HumError(
          "refused",
          `${prefix}${error.message}`,
          "The server called off the state change. Check server health and free space, then retry.",
          { cause: error },
        );
      case "refused":
      default:
        return new HumError(
          "refused",
          `${prefix}${error.message}`,
          "Check the arguments, path, image reference, and permissions, then retry.",
          { cause: error },
        );
    }
  }
  if (error instanceof ComputerRefusal) {
    if (error.code === "COMPUTER_FILE_UNKNOWN" || error.code === "COMPUTER_REMOVED") {
      return new HumError("not_found", `${prefix}${error.message}`, "Check the room or file path under /workspace.", { cause: error });
    }
    if (error.code === "COMPUTER_NO_SPACE" || error.code === "COMPUTER_DISK_FULL") {
      return new HumError("no_space", `${prefix}${error.message}`, "Sleep or remove unused rooms, or free disk space inside /workspace.", { cause: error });
    }
    if (error.code === "COMPUTER_UNREACHABLE") {
      return new HumError("unreachable", `${prefix}${error.message}`, "Verify HUM_ENDPOINT and HUM_API_KEY and check server connectivity.", { cause: error });
    }
    return new HumError(
      "refused",
      `${prefix}${error.message}`,
      "Use valid room options and relative paths inside /workspace without '..', leading '/', or symlinks leading outside /workspace.",
      { cause: error },
    );
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new HumError(
      "timeout",
      `${prefix}${error.message}`,
      "Increase timeoutMs or check whether the command or server is hung.",
      { cause: error },
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return new HumError(
    "unreachable",
    `${prefix}${message}`,
    "Verify your configuration (HUM_ENDPOINT / HUM_API_KEY, or { local: true }) and retry.",
    { cause: error },
  );
}
