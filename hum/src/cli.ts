const nodeVersion = process.versions.node || "0.0.0";
const major = Number.parseInt(nodeVersion.split(".")[0] || "0", 10);

if (!Number.isFinite(major) || major < 24) {
  process.stderr.write(`hum requires Node.js 24 or newer (found v${nodeVersion}).\n`);
  process.exit(1);
}

const entry = import.meta.url.endsWith(".ts") ? "./cli-main.ts" : "./cli-main.js";
const mod = (await import(entry)) as { main: (argv: string[]) => Promise<void> };
await mod.main(process.argv.slice(2));
