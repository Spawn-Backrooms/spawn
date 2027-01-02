/** Checks that the current Node.js runtime is v24 or newer. */
export function checkNodeVersion(options: { exit?: boolean } = {}): void {
  const raw = process.versions.node ?? "0.0.0";
  const major = Number(raw.split(".")[0]);
  if (!Number.isFinite(major) || major < 24) {
    const message = `hum requires Node.js 24 or newer (found v${raw}). Install Node 24+ and try again.`;
    if (options.exit) {
      process.stderr.write(`${message}\n`);
      process.exit(1);
    }
    throw new Error(message);
  }
}
