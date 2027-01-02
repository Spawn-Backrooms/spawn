import { existsSync, readFileSync, statfsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { formatBytes, LOCAL_MODE_NOTICE, type Style } from "./cli-format.ts";

export type CheckStatus = "ok" | "warn" | "fail";

export interface DoctorCheck {
  name: string;
  status: CheckStatus;
  detail: string;
  fix: string | null;
}

export interface DoctorReport {
  ok: boolean;
  local: boolean;
  checks: DoctorCheck[];
}

const TESTED_VIRTAX_SDK = "0.1.28";
const TESTED_CLUSTER_BUILDS = new Set(["517bf4dd52412aa4", "c4473dc9b62ba4b2"]);
const SMALL_ROOM_BYTES = 2 * 1024 ** 3;
const PROBE_TIMEOUT_MS = 5_000;

function readVirtaxSdkVersion(): string | null {
  try {
    const req = createRequire(import.meta.url);
    let dir = path.dirname(req.resolve("virtax"));
    for (let i = 0; i < 8; i += 1) {
      const candidate = path.join(dir, "package.json");
      if (existsSync(candidate)) {
        const pkg = JSON.parse(readFileSync(candidate, "utf8")) as {
          name?: string;
          version?: string;
        };
        if (pkg.name === "virtax" && typeof pkg.version === "string") {
          return pkg.version;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return null;
  } catch {
    return null;
  }
}

function summarizeEndpoint(raw: string): string {
  try {
    const parsed = new URL(raw);
    return `${parsed.protocol}//[configured]`;
  } catch {
    return "configured (non-URL string)";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function readHostResources(): {
  freeMemBytes: number;
  totalMemBytes: number;
  freeDiskBytes: number | null;
  totalDiskBytes: number | null;
} {
  const freeMemBytes = os.freemem();
  const totalMemBytes = os.totalmem();
  try {
    const stats = statfsSync(os.tmpdir());
    const freeDiskBytes = Number(stats.bavail) * Number(stats.bsize);
    const totalDiskBytes = Number(stats.blocks) * Number(stats.bsize);
    return { freeMemBytes, totalMemBytes, freeDiskBytes, totalDiskBytes };
  } catch {
    return { freeMemBytes, totalMemBytes, freeDiskBytes: null, totalDiskBytes: null };
  }
}

export async function runDoctor(options: {
  local: boolean;
  endpoint?: string;
  apiKey?: string;
  json: boolean;
  style: Style;
  out?: (line: string) => void;
}): Promise<DoctorReport> {
  const { local, json, style } = options;
  const write = options.out ?? ((line: string) => process.stdout.write(`${line}\n`));

  const endpoint = options.endpoint ?? process.env.HUM_ENDPOINT;
  const apiKey = options.apiKey ?? process.env.HUM_API_KEY;
  const checks: DoctorCheck[] = [];

  // 1. Node.js version (>= 24)
  const nodeVersion = process.versions.node;
  const major = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
  if (major >= 24) {
    checks.push({
      name: "node",
      status: "ok",
      detail: `Node.js v${nodeVersion} (>= 24 required)`,
      fix: null,
    });
  } else {
    checks.push({
      name: "node",
      status: "fail",
      detail: `Node.js v${nodeVersion} is older than required v24`,
      fix: "Install Node.js 24 or newer (https://nodejs.org) and place it first on PATH.",
    });
  }

  // 2. HUM_ENDPOINT (or --endpoint)
  if (endpoint) {
    checks.push({
      name: "endpoint",
      status: "ok",
      detail: `HUM_ENDPOINT is set (${summarizeEndpoint(endpoint)})`,
      fix: null,
    });
  } else {
    checks.push({
      name: "endpoint",
      status: local ? "ok" : "warn",
      detail: local
        ? "Not set (optional in --local simulated mode)"
        : "HUM_ENDPOINT is not set",
      fix: local
        ? null
        : "Export HUM_ENDPOINT=https://<your-virtax-endpoint> or pass --endpoint <url> (or use --local for simulated mode).",
    });
  }

  // 3. HUM_API_KEY (or --api-key) — never print the key value!
  if (apiKey) {
    checks.push({
      name: "api_key",
      status: "ok",
      detail: "HUM_API_KEY is set (value redacted)",
      fix: null,
    });
  } else {
    const missingWithEndpoint = Boolean(endpoint) && !local;
    checks.push({
      name: "api_key",
      status: local ? "ok" : missingWithEndpoint ? "fail" : "warn",
      detail: local
        ? "Not set (optional in --local simulated mode)"
        : "HUM_API_KEY is not set",
      fix: local
        ? null
        : "Export HUM_API_KEY=<your-api-key> or pass --api-key <key>.",
    });
  }

  // 4. virtax SDK version & optional cluster version probe
  const sdkVersion = readVirtaxSdkVersion();
  let clusterSpace: {
    memoryBytes: number;
    memoryFreeBytes: number;
    poolBytes: number;
    poolUsedBytes: number;
  } | null = null;

  if (!sdkVersion) {
    checks.push({
      name: "virtax",
      status: "fail",
      detail: "virtax SDK package is not installed",
      fix: `Install virtax@${TESTED_VIRTAX_SDK} (npm install virtax@${TESTED_VIRTAX_SDK}).`,
    });
  } else if (!local && endpoint && apiKey) {
    try {
      const { connect } = await import("virtax");
      const client = await withTimeout(
        connect({ endpoint, apiKey }),
        PROBE_TIMEOUT_MS,
        "virtax connect",
      );
      try {
        const ver = await withTimeout(
          client.cluster.version(),
          PROBE_TIMEOUT_MS,
          "virtax cluster.version",
        );
        const supported =
          TESTED_CLUSTER_BUILDS.has(ver.build) && (ver.differing?.length ?? 0) === 0;
        checks.push({
          name: "virtax",
          status: supported && sdkVersion === TESTED_VIRTAX_SDK ? "ok" : "warn",
          detail: `SDK v${sdkVersion}; cluster build ${ver.build}${supported ? " (tested)" : " (untested build or rolling upgrade)"}`,
          fix:
            supported && sdkVersion === TESTED_VIRTAX_SDK
              ? null
              : `Tested against virtax SDK ${TESTED_VIRTAX_SDK} and matching cluster release.`,
        });

        try {
          const [nodes, pool] = await withTimeout(
            Promise.all([client.node.list({ kind: "worker" }), client.cluster.pool()]),
            PROBE_TIMEOUT_MS,
            "virtax space check",
          );
          const sum = (values: (number | undefined)[]) =>
            values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
          const memoryBytes = sum(nodes.map((n) => n.memoryTotal));
          const usedMem = sum(nodes.map((n) => n.memoryInUse));
          const poolBytes = Math.max(0, sum(pool.volumes.map((v) => v.size)) - pool.reserve);
          const poolUsedBytes = Math.min(sum(pool.volumes.map((v) => v.used)), poolBytes);
          clusterSpace = {
            memoryBytes,
            memoryFreeBytes: Math.max(0, memoryBytes - usedMem),
            poolBytes,
            poolUsedBytes,
          };
        } catch {
          // Fall back to local host reporting below if space query fails.
        }
      } finally {
        await client.close().catch(() => {});
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      checks.push({
        name: "virtax",
        status: "fail",
        detail: `SDK v${sdkVersion}; cluster probe failed (${reason})`,
        fix: "Verify HUM_ENDPOINT is reachable over the network and HUM_API_KEY is valid, or run with --local.",
      });
    }
  } else {
    const versionMatches = sdkVersion === TESTED_VIRTAX_SDK;
    checks.push({
      name: "virtax",
      status: versionMatches ? "ok" : "warn",
      detail: `SDK v${sdkVersion} installed (cluster not probed: ${local ? "--local mode" : "no endpoint/key configured"})`,
      fix: versionMatches
        ? null
        : `Install tested virtax SDK version ${TESTED_VIRTAX_SDK}.`,
    });
  }

  // 5. Free memory & disk space
  if (clusterSpace) {
    const poolFreeBytes = Math.max(0, clusterSpace.poolBytes - clusterSpace.poolUsedBytes);
    const lowMem = clusterSpace.memoryFreeBytes < SMALL_ROOM_BYTES;
    const lowDisk = poolFreeBytes < SMALL_ROOM_BYTES;
    checks.push({
      name: "resources",
      status: lowMem || lowDisk ? "warn" : "ok",
      detail:
        `Cluster free memory ${formatBytes(clusterSpace.memoryFreeBytes)} / ${formatBytes(clusterSpace.memoryBytes)}; ` +
        `pool free disk ${formatBytes(poolFreeBytes)} / ${formatBytes(clusterSpace.poolBytes)}`,
      fix:
        lowMem || lowDisk
          ? "Sleep idle rooms with 'hum sleep <room>' or add worker memory/storage to fit a 2 GiB room."
          : null,
    });
  } else {
    const host = readHostResources();
    const diskText =
      host.freeDiskBytes !== null && host.totalDiskBytes !== null
        ? `${formatBytes(host.freeDiskBytes)} / ${formatBytes(host.totalDiskBytes)}`
        : "unavailable";
    const lowDisk = host.freeDiskBytes !== null && host.freeDiskBytes < 256 * 1024 ** 2;
    checks.push({
      name: "resources",
      status: lowDisk ? "warn" : "ok",
      detail:
        `Local host (offline/local): free memory ${formatBytes(host.freeMemBytes)} / ${formatBytes(host.totalMemBytes)}; ` +
        `free disk ${diskText}`,
      fix: lowDisk ? "Free disk space on the local filesystem." : null,
    });
  }

  const ok = !checks.some((c) => c.status === "fail");
  const report: DoctorReport = { ok, local, checks };

  if (json) {
    write(JSON.stringify(report, null, 2));
  } else {
    if (local) {
      write(LOCAL_MODE_NOTICE);
      write("");
    }
    for (const check of checks) {
      const tag =
        check.status === "ok"
          ? style.green("OK  ")
          : check.status === "warn"
            ? style.yellow("WARN")
            : style.red("FAIL");
      write(`${tag}  ${style.bold(check.name.padEnd(10))} ${check.detail}`);
      if (check.fix) {
        write(`      ${style.dim("fix:")} ${check.fix}`);
      }
    }
  }

  return report;
}
