import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(here, "..", "dist", "cli.js");

const ALL_SUBCOMMANDS = [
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
];

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/;

function runCli(args, options = {}) {
  const nodeBin = options.nodeBin ?? process.execPath;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  if (options.clearHumEnv) {
    delete env.HUM_ENDPOINT;
    delete env.HUM_API_KEY;
    delete env.HUM_SWARM;
    delete env.HUM_IMAGE;
  }
  Object.assign(env, options.env);
  return new Promise((resolve, reject) => {
    const child = spawn(nodeBin, [cliPath, ...args], {
      cwd: options.cwd ?? here,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (buf) => {
      stdout += buf.toString("utf8");
    });
    child.stderr.on("data", (buf) => {
      stderr += buf.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

test("hum demo runs end-to-end in under 30s and declares simulated local mode on line 1", async () => {
  const t0 = performance.now();
  const res = await runCli(["demo"], { clearHumEnv: true });
  const elapsedMs = performance.now() - t0;

  assert.equal(res.code, 0, `demo failed: ${res.stderr}`);
  assert.ok(elapsedMs < 30_000, `demo took too long: ${Math.round(elapsedMs)}ms`);
  assert.equal(ANSI_RE.test(res.stdout), false, "non-TTY stdout must not emit ANSI color codes");

  const firstLine = res.stdout.split("\n")[0] ?? "";
  assert.match(firstLine, /^Simulated local mode/i);
  assert.match(res.stdout, /sameBoot=true/);
  assert.match(res.stdout, /Memory now:/);
  assert.match(res.stdout, /GB-minutes:/);
  assert.match(res.stdout, /Lifecycle:\s+\d+ wakes, \d+ sleeps/);
});

test("hum demo --json outputs valid structured report with real test and meter results", async () => {
  const res = await runCli(["demo", "--json"], { clearHumEnv: true });
  assert.equal(res.code, 0, `demo --json failed: ${res.stderr}`);
  assert.equal(ANSI_RE.test(res.stdout), false);

  const report = JSON.parse(res.stdout);
  assert.equal(report.simulated, true);
  assert.match(report.notice, /^Simulated local mode/i);
  assert.notEqual(report.firstRun.code, 0);
  assert.equal(report.wake.sameBoot, true);
  assert.equal(report.reviewerRun.code, 0);
  assert.equal(report.finalRun.code, 0);
  assert.equal(report.meter.rooms, 2);
  assert.equal(report.meter.awake, 1);
  assert.ok(report.meter.wakes >= 1);
  assert.ok(report.meter.sleeps >= 2);
  assert.ok(report.meter.gbMinutesAlwaysOn >= report.meter.gbMinutes);
});

test("--help works on top-level and every subcommand with a concrete runnable example", async () => {
  const top = await runCli(["--help"]);
  assert.equal(top.code, 0);
  assert.match(top.stdout, /Example:\n\s+hum demo/);

  for (const sub of ALL_SUBCOMMANDS) {
    const res = await runCli([sub, "--help"]);
    assert.equal(res.code, 0, `${sub} --help exited with ${res.code}`);
    assert.match(res.stdout, /Example:\n\s+hum /, `${sub} --help must include an Example`);
  }
});

test("hum run streams output and preserves exact command exit code in text and --json modes", async () => {
  const okRun = await runCli([
    "run",
    "coder",
    "--local",
    "--",
    "node",
    "-e",
    "process.stdout.write('hello-hum\\n'); process.exit(3);",
  ]);
  assert.equal(okRun.code, 3);
  assert.equal(okRun.stdout, "hello-hum\n");
  assert.match(okRun.stderr, /Simulated local mode/);

  const jsonRun = await runCli([
    "run",
    "coder",
    "--local",
    "--json",
    "--",
    "node",
    "-e",
    "process.stdout.write('json-out'); process.exit(7);",
  ]);
  assert.equal(jsonRun.code, 7);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.room, "coder");
  assert.equal(parsed.code, 7);
  assert.equal(parsed.output, "json-out");
  assert.equal(typeof parsed.ms, "number");
});

test("hum rooms, meter, and put produce valid JSON under --local --json", async () => {
  const roomsRes = await runCli(["rooms", "--local", "--json"]);
  assert.equal(roomsRes.code, 0);
  const roomsJson = JSON.parse(roomsRes.stdout);
  assert.equal(roomsJson.simulated, true);
  assert.deepEqual(roomsJson.rooms, []);

  const meterRes = await runCli(["meter", "--local", "--json"]);
  assert.equal(meterRes.code, 0);
  const meterJson = JSON.parse(meterRes.stdout);
  assert.equal(meterJson.simulated, true);
  assert.equal(meterJson.rooms, 0);

  const tmp = mkdtempSync(path.join(tmpdir(), "hum-cli-test-"));
  try {
    const file = path.join(tmp, "sample.txt");
    writeFileSync(file, "hello workspace\n", "utf8");
    const putRes = await runCli(["put", "coder", file, "nested/sample.txt", "--local", "--json"]);
    assert.equal(putRes.code, 0, putRes.stderr);
    const putJson = JSON.parse(putRes.stdout);
    assert.equal(putJson.room, "coder");
    assert.equal(putJson.remotePath, "nested/sample.txt");
    assert.equal(putJson.bytes, 16);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("hum doctor --json reports all 5 checks with actionable fixes and redacts API key", async () => {
  const secretKey = "test-redaction-sentinel-never-print";
  const res = await runCli(["doctor", "--json"], {
    clearHumEnv: true,
    env: { HUM_API_KEY: secretKey },
  });

  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout.includes(secretKey), false, "doctor stdout must never print API key");
  assert.equal(res.stderr.includes(secretKey), false, "doctor stderr must never print API key");

  const report = JSON.parse(res.stdout);
  const byName = Object.fromEntries(report.checks.map((c) => [c.name, c]));
  assert.deepEqual(
    report.checks.map((c) => c.name),
    ["node", "endpoint", "api_key", "virtax", "resources"],
  );
  assert.equal(byName.node.status, "ok");
  assert.equal(byName.endpoint.status, "warn");
  assert.ok(typeof byName.endpoint.fix === "string" && byName.endpoint.fix.length > 0);
  assert.equal(byName.api_key.status, "ok");
  assert.match(byName.api_key.detail, /redacted/i);
  assert.equal(byName.virtax.status, "ok");
  assert.match(byName.virtax.detail, /0\.1\.28/);
  assert.equal(byName.resources.status, "ok");
  assert.match(byName.resources.detail, /Local host/i);
});

test("hum rm refuses non-interactively without --yes (exit 2) and validates usage", async () => {
  const refused = await runCli(["rm", "coder", "--local"], { clearHumEnv: true });
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, /--yes/);

  const missingWithYes = await runCli(["rm", "coder", "--local", "--yes"], { clearHumEnv: true });
  assert.equal(missingWithYes.code, 1);
  assert.match(missingWithYes.stderr, /error \[not_found\]/);
  assert.match(missingWithYes.stderr, /hint:/);

  const badCmd = await runCli(["not-a-command"]);
  assert.equal(badCmd.code, 2);

  const badSize = await runCli(["rooms", "--local", "--size", "giant"]);
  assert.equal(badSize.code, 2);
});

test("Node < 24 exits non-zero with one clear line before importing runtime modules", async (t) => {
  const candidates = [
    process.env.HUM_NODE22_BIN,
    "/opt/nvm/current/bin/node",
    "/usr/bin/node",
  ].filter(Boolean);
  const node22 = candidates.find((p) => existsSync(p));
  if (!node22) {
    t.skip("No Node < 24 binary found on host to verify version guard.");
    return;
  }

  const res = await runCli(["--help"], { nodeBin: node22 });
  assert.equal(res.code, 1);
  assert.equal(res.stdout, "");
  const lines = res.stderr.trim().split("\n");
  assert.equal(lines.length, 1, `expected single line on stderr, got: ${res.stderr}`);
  assert.match(lines[0], /^hum requires Node\.js 24 or newer \(found v\d+\./);
});

test("hum --version, run --timeout, and error contracts for get/sleep/wake/copy/pass/mcp", async () => {
  const ver = await runCli(["--version", "--json"]);
  assert.equal(ver.code, 0);
  const verJson = JSON.parse(ver.stdout);
  assert.equal(verJson.name, "@spawn-backrooms/hum");
  assert.equal(verJson.version, "0.1.0");

  const timedOut = await runCli([
    "run",
    "coder",
    "--local",
    "--timeout",
    "100",
    "--",
    "node",
    "-e",
    "setTimeout(() => {}, 5000)",
  ]);
  assert.equal(timedOut.code, 1);
  assert.match(timedOut.stderr, /error \[timeout\]/);
  assert.match(timedOut.stderr, /hint:/);

  for (const args of [
    ["get", "missing", "app.js", "--local", "--json"],
    ["sleep", "missing", "--local", "--json"],
    ["wake", "missing", "--local", "--json"],
    ["copy", "missing", "other", "--local", "--json"],
    ["pass", "missing", "other", "app.js", "--local", "--json"],
  ]) {
    const res = await runCli(args, { clearHumEnv: true });
    assert.equal(res.code, 1, `${args.join(" ")} should exit 1`);
    assert.equal(res.stdout, "", `${args.join(" ")} --json error must keep stdout empty`);
    const errObj = JSON.parse(res.stderr);
    assert.equal(errObj.error.code, "not_found");
    assert.ok(typeof errObj.error.hint === "string" && errObj.error.hint.length > 0);
  }

  const mcpNoConfig = await runCli(["mcp"], { clearHumEnv: true });
  assert.equal(mcpNoConfig.code, 1);
  assert.equal(mcpNoConfig.stdout, "", "hum mcp must never write non-JSON-RPC text to stdout");
  assert.match(mcpNoConfig.stderr, /error \[unreachable\]/);

  const mcpMod = await import(path.resolve(here, "..", "dist", "mcp.js"));
  assert.equal(typeof mcpMod.createHumMcpServer, "function");
  assert.equal(mcpMod.HUM_MCP_TOOL_NAMES.length, 10);
});

test("after hum run, a second controller sees the room asleep (and --keep-awake leaves it awake); MCP closes idle rooms to sleep", async () => {
  const { runCli: runCliInProc } = await import("../src/cli-main.ts");
  const { createHumWithProvider } = await import("../src/hum.ts");
  const { createHumMcpServer, sleepIdleMcpRooms } = await import("../src/mcp.ts");
  const { wireBench } = await import("../../services/computer-host/src/testing/virtax-wire.ts");

  const bench = await wireBench();
  const sharedProvider = (provider) =>
    new Proxy(provider, {
      get(target, prop) {
        if (prop === "close") return async () => {};
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  const makeController = async (swarmName = "cli-sleep") =>
    createHumWithProvider(sharedProvider(await bench.again()), {
      swarm: swarmName,
      simulated: true,
      silent: true,
      warn: () => {},
    });

  try {
    // 1. Default `hum run` sleeps the room and announces it in one line on stderr.
    const stderr1 = [];
    const code1 = await runCliInProc(
      ["run", "coder", "--swarm", "cli-sleep", "--", "echo", "hello-sleep"],
      {
        openSwarm: () => makeController("cli-sleep"),
        stderr: (line) => stderr1.push(line),
      },
    );
    assert.equal(code1, 0);
    assert.match(stderr1.join(""), /put "coder" to sleep.*--keep-awake/);

    const observer1 = await makeController("cli-sleep");
    const afterDefault = await observer1.rooms();
    assert.deepEqual(
      afterDefault.map((r) => ({ name: r.name, state: r.state })),
      [{ name: "coder", state: "asleep" }],
    );
    await observer1.close();

    // 2. `--keep-awake` leaves the room awake when `hum run` finishes.
    const stderr2 = [];
    const code2 = await runCliInProc(
      ["run", "coder", "--swarm", "cli-sleep", "--keep-awake", "--", "echo", "stay-awake"],
      {
        openSwarm: () => makeController("cli-sleep"),
        stderr: (line) => stderr2.push(line),
      },
    );
    assert.equal(code2, 0);
    assert.equal(stderr2.join(""), "");

    const observer2 = await makeController("cli-sleep");
    const afterKeepAwake = await observer2.rooms();
    assert.deepEqual(
      afterKeepAwake.map((r) => ({ name: r.name, state: r.state })),
      [{ name: "coder", state: "awake" }],
    );
    await observer2.close();

    // 3. `hum mcp` puts idle rooms to sleep when it closes.
    const mcpSwarm = await makeController("cli-sleep");
    const mcpServer = createHumMcpServer(mcpSwarm);
    const slept = await sleepIdleMcpRooms(mcpServer);
    assert.deepEqual(slept, ["coder"]);
    await mcpServer.close();
    await mcpSwarm.close();

    const observer3 = await makeController("cli-sleep");
    const afterMcpClose = await observer3.rooms();
    assert.deepEqual(
      afterMcpClose.map((r) => ({ name: r.name, state: r.state })),
      [{ name: "coder", state: "asleep" }],
    );
    await observer3.close();
  } finally {
    await bench.close();
  }
});

test("hum meter in a new process reports live awake vs always-on rooms without bogus zero GB-minutes", async () => {
  const { runCli: runCliInProc } = await import("../src/cli-main.ts");
  const { createHumWithProvider } = await import("../src/hum.ts");
  const { wireBench } = await import("../../services/computer-host/src/testing/virtax-wire.ts");

  const bench = await wireBench();
  const sharedProvider = (provider) =>
    new Proxy(provider, {
      get(target, prop) {
        if (prop === "close") return async () => {};
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  const makeController = async () =>
    createHumWithProvider(sharedProvider(await bench.again()), {
      swarm: "meter-test",
      simulated: true,
      silent: true,
      warn: () => {},
    });

  try {
    // First process creates 2 rooms (1 awake, 1 asleep) and closes.
    const swarm1 = await makeController();
    await swarm1.room("coder", { size: "small" });
    const reviewer = await swarm1.room("reviewer", { size: "small" });
    await reviewer.sleep();
    await swarm1.close();

    // Fresh process runs `hum meter` (text mode) and sees 1 awake / 2 total without zero GB-minutes.
    const textOut = [];
    const codeText = await runCliInProc(["meter", "--swarm", "meter-test"], {
      openSwarm: makeController,
      stdout: (chunk) => textOut.push(chunk),
    });
    assert.equal(codeText, 0);
    const rendered = textOut.join("");
    assert.match(rendered, /Rooms:\s+1 awake \/ 2 total/);
    assert.match(rendered, /Memory now:\s+2\.0 GiB awake vs 4\.0 GiB always-on \(50\.0% saved\)/);
    assert.doesNotMatch(rendered, /GB-minutes:\s+0\.0000/);
    assert.doesNotMatch(rendered, /Lifecycle:\s+0 wakes, 0 sleeps/);

    // Fresh process runs `hum meter --json` and gets real live memory snapshot without fake zero totals.
    const jsonOut = [];
    const codeJson = await runCliInProc(["meter", "--swarm", "meter-test", "--json"], {
      openSwarm: makeController,
      stdout: (chunk) => jsonOut.push(chunk),
    });
    assert.equal(codeJson, 0);
    const parsed = JSON.parse(jsonOut.join(""));
    assert.equal(parsed.rooms, 2);
    assert.equal(parsed.awake, 1);
    assert.equal(parsed.memoryAwake, 2 * 1024 ** 3);
    assert.equal(parsed.memoryAlwaysOn, 4 * 1024 ** 3);
    assert.equal(parsed.memorySavedPercent, 50);
    assert.equal("gbMinutes" in parsed, false, "one-shot CLI meter JSON must not emit bogus 0 gbMinutes");
    assert.equal("wakes" in parsed, false, "one-shot CLI meter JSON must not emit bogus 0 wakes");
    assert.equal("sleeps" in parsed, false, "one-shot CLI meter JSON must not emit bogus 0 sleeps");
  } finally {
    await bench.close();
  }
});

