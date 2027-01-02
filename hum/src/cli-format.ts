import { HumError, type Meter, type RoomInfo } from "./runtime.ts";

export const LOCAL_MODE_NOTICE =
  "Simulated local mode (no server or VM isolation; runs locally without a remote virtax server).";

export interface Style {
  enabled: boolean;
  bold(text: string): string;
  dim(text: string): string;
  green(text: string): string;
  yellow(text: string): string;
  red(text: string): string;
  cyan(text: string): string;
}

export function createStyle(json: boolean, stream: NodeJS.WriteStream = process.stdout): Style {
  const enabled = Boolean(stream.isTTY && !process.env.NO_COLOR && !json);
  const wrap = (code: string) => (text: string) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : text);
  return {
    enabled,
    bold: wrap("1"),
    dim: wrap("2"),
    green: wrap("32"),
    yellow: wrap("33"),
    red: wrap("31"),
    cyan: wrap("36"),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const gib = 1024 ** 3;
  const mib = 1024 ** 2;
  const kib = 1024;
  if (bytes >= gib) return `${(bytes / gib).toFixed(bytes % gib === 0 ? 1 : 2)} GiB`;
  if (bytes >= mib) return `${(bytes / mib).toFixed(1)} MiB`;
  if (bytes >= kib) return `${(bytes / kib).toFixed(1)} KiB`;
  return `${Math.round(bytes)} B`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatLastUsed(lastUsed?: number): string {
  if (lastUsed === undefined || !Number.isFinite(lastUsed) || lastUsed <= 0) {
    return "-";
  }
  const diffMs = Math.max(0, Date.now() - lastUsed);
  if (diffMs < 5_000) return "just now";
  const secs = Math.floor(diffMs / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(lastUsed).toISOString();
}

export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const padRow = (cols: string[]) =>
    cols.map((c, i) => c.padEnd(widths[i] ?? c.length)).join("  ");
  return [padRow(headers), ...rows.map(padRow)].join("\n");
}

export function formatRoomsTable(rooms: RoomInfo[], style: Style): string {
  if (rooms.length === 0) {
    return style.dim("No rooms yet. Create one with: hum run coder -- echo hello");
  }
  const rows = rooms.map((r) => [
    r.name,
    r.state,
    formatBytes(r.memory),
    formatLastUsed(r.lastUsed),
  ]);
  const table = formatTable(["NAME", "STATE", "MEMORY", "LAST USED"], rows);
  if (!style.enabled) return table;
  const lines = table.split("\n");
  lines[0] = style.bold(lines[0]!);
  return lines.join("\n");
}

export function computeMeterSavings(meter: Meter): {
  savedPercent: number;
  memorySavedPercent: number;
} {
  const savedPercent =
    meter.gbMinutesAlwaysOn > 0
      ? ((meter.gbMinutesAlwaysOn - meter.gbMinutes) / meter.gbMinutesAlwaysOn) * 100
      : 0;
  const memorySavedPercent =
    meter.memoryAlwaysOn > 0
      ? ((meter.memoryAlwaysOn - meter.memoryAwake) / meter.memoryAlwaysOn) * 100
      : 0;
  return {
    savedPercent: Number(savedPercent.toFixed(2)),
    memorySavedPercent: Number(memorySavedPercent.toFixed(2)),
  };
}

export function formatGbMinutes(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "0.0000";
  if (value < 0.01) return value.toFixed(6);
  return value.toFixed(4);
}

export function formatMeter(
  meter: Meter,
  style: Style,
  options: { snapshotOnly?: boolean } = {},
): string {
  const { savedPercent, memorySavedPercent } = computeMeterSavings(meter);
  const lines = [
    `${style.bold("Rooms:")}      ${meter.awake} awake / ${meter.rooms} total`,
    `${style.bold("Memory now:")} ${formatBytes(meter.memoryAwake)} awake vs ${formatBytes(meter.memoryAlwaysOn)} always-on (${memorySavedPercent.toFixed(1)}% saved)`,
  ];
  if (options.snapshotOnly) {
    lines.push(
      `${style.dim("Note:       GB-minutes and wake/sleep counts start with each process and are omitted in one-shot CLI snapshots.")}`,
    );
  } else {
    lines.push(
      `${style.bold("GB-minutes:")} ${formatGbMinutes(meter.gbMinutes)} awake vs ${formatGbMinutes(meter.gbMinutesAlwaysOn)} always-on (${savedPercent.toFixed(1)}% saved)`,
      `${style.bold("Lifecycle:")}  ${meter.wakes} wakes, ${meter.sleeps} sleeps`,
    );
  }
  return lines.join("\n");
}

export function formatError(err: unknown, json: boolean, style: Style): string {
  if (err instanceof HumError) {
    if (json) {
      return JSON.stringify({
        error: {
          code: err.code,
          message: err.message,
          hint: err.hint,
        },
      });
    }
    return `${style.red(`error [${err.code}]:`)} ${err.message}\n${style.yellow("hint:")} ${err.hint}`;
  }
  const message = err instanceof Error ? err.message : String(err);
  if (json) {
    return JSON.stringify({
      error: {
        code: "error",
        message,
        hint: "Run 'hum doctor' to check your environment and connection settings.",
      },
    });
  }
  return `${style.red("error:")} ${message}`;
}
