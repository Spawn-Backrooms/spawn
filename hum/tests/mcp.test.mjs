import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(here, "..", "dist", "cli.js");

const EXPECTED_TOOLS = [
  "hum_copy",
  "hum_list",
  "hum_meter",
  "hum_pass",
  "hum_read",
  "hum_rooms",
  "hum_run",
  "hum_sleep",
  "hum_wake",
  "hum_write",
];

const READ_ONLY_TOOLS = new Set(["hum_rooms", "hum_read", "hum_list", "hum_meter"]);

function parseToolJson(result) {
  assert.ok(Array.isArray(result.content), "tool result must have content array");
  assert.equal(result.content.length, 1);
  assert.equal(result.content[0].type, "text");
  return JSON.parse(result.content[0].text);
}

async function withMcpClient(fn) {
  const childEnv = { ...process.env, NO_COLOR: "1" };
  delete childEnv.NODE_TEST_CONTEXT;
  delete childEnv.NODE_TEST_WORKER_ID;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cliPath, "mcp", "--local"],
    env: childEnv,
    stderr: "pipe",
  });

  let stderrText = "";
  transport.stderr?.on("data", (chunk) => {
    stderrText += chunk.toString("utf8");
  });

  const client = new Client({
    name: "hum-mcp-test-client",
    version: "0.1.0",
  });

  await client.connect(transport);
  try {
    await fn(client, () => stderrText);
  } finally {
    await client.close();
  }
}

test("hum mcp exposes exact 10 tools with annotations and no remove tool", async () => {
  await withMcpClient(async (client, getStderr) => {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    assert.deepEqual(names, EXPECTED_TOOLS);

    for (const tool of listed.tools) {
      assert.ok(
        typeof tool.description === "string" && tool.description.trim().length > 20,
        `tool ${tool.name} needs a clear description`,
      );
      assert.ok(tool.annotations, `tool ${tool.name} must define annotations`);
      if (READ_ONLY_TOOLS.has(tool.name)) {
        assert.equal(tool.annotations.readOnlyHint, true, `${tool.name} must be readOnlyHint: true`);
      } else {
        assert.equal(tool.annotations.readOnlyHint, false, `${tool.name} must be readOnlyHint: false`);
      }
      assert.doesNotMatch(tool.name, /rm|remove|delete/, "must not expose a room removal tool");
    }

    const runTool = listed.tools.find((t) => t.name === "hum_run");
    assert.equal(runTool.annotations.destructiveHint, false);
    assert.equal(runTool.annotations.openWorldHint, false);

    for (const idempotentName of ["hum_write", "hum_sleep", "hum_wake"]) {
      const tool = listed.tools.find((t) => t.name === idempotentName);
      assert.equal(tool.annotations.idempotentHint, true, `${idempotentName} must be idempotent`);
    }

    assert.match(
      getStderr(),
      /Simulated local mode/,
      "simulated local mode banner must go to stderr, never stdout",
    );
  });
});

test("hum mcp runs a full two-room workflow over stdio with copy, pass, sleep/wake, and meter", async () => {
  await withMcpClient(async (client) => {
    const initialRooms = parseToolJson(await client.callTool({ name: "hum_rooms", arguments: {} }));
    assert.deepEqual(initialRooms.rooms, []);

    const writeApp = await client.callTool({
      name: "hum_write",
      arguments: {
        room: "coder",
        path: "add.js",
        content: "export const add = (a, b) => a + b + 1;\n",
      },
    });
    assert.notEqual(writeApp.isError, true);

    const writeTest = await client.callTool({
      name: "hum_write",
      arguments: {
        room: "coder",
        path: "add.test.js",
        content:
          'import test from "node:test"; import assert from "node:assert/strict"; import { add } from "./add.js"; test("add", () => assert.equal(add(2, 3), 5));\n',
      },
    });
    assert.notEqual(writeTest.isError, true);

    const listed = parseToolJson(
      await client.callTool({ name: "hum_list", arguments: { room: "coder" } }),
    );
    assert.deepEqual(
      listed.entries.map((e) => e.name),
      ["add.js", "add.test.js"],
    );

    const failRun = parseToolJson(
      await client.callTool({
        name: "hum_run",
        arguments: { room: "coder", command: ["node", "--test", "add.test.js"] },
      }),
    );
    assert.notEqual(failRun.code, 0);

    const slept = parseToolJson(
      await client.callTool({ name: "hum_sleep", arguments: { room: "coder" } }),
    );
    assert.equal(slept.state, "asleep");

    const roomsWhileAsleep = parseToolJson(
      await client.callTool({ name: "hum_rooms", arguments: {} }),
    );
    assert.equal(roomsWhileAsleep.rooms.length, 1);
    assert.equal(roomsWhileAsleep.rooms[0].state, "asleep");

    const woke = parseToolJson(
      await client.callTool({ name: "hum_wake", arguments: { room: "coder" } }),
    );
    assert.equal(woke.state, "awake");
    assert.equal(woke.sameBoot, true);
    assert.equal(typeof woke.ms, "number");
    assert.ok(woke.ms >= 0);

    const copied = parseToolJson(
      await client.callTool({
        name: "hum_copy",
        arguments: { from: "coder", to: "reviewer" },
      }),
    );
    assert.equal(copied.from, "coder");
    assert.equal(copied.to, "reviewer");
    assert.equal(copied.state, "awake");

    // Fix inside reviewer and generate a patch file without touching coder yet.
    await client.callTool({
      name: "hum_write",
      arguments: {
        room: "reviewer",
        path: "add.js",
        content: "export const add = (a, b) => a + b;\n",
      },
    });
    await client.callTool({
      name: "hum_write",
      arguments: {
        room: "reviewer",
        path: "fix.patch",
        content: "export const add = (a, b) => a + b;\n",
      },
    });

    const reviewerPass = parseToolJson(
      await client.callTool({
        name: "hum_run",
        arguments: { room: "reviewer", command: ["node", "--test", "add.test.js"] },
      }),
    );
    assert.equal(reviewerPass.code, 0);

    // Coder must still have the original buggy file (copied rooms are independent).
    const coderOriginal = parseToolJson(
      await client.callTool({ name: "hum_read", arguments: { room: "coder", path: "add.js" } }),
    );
    assert.match(coderOriginal.content, /a \+ b \+ 1/);

    // Pass fix.patch back from reviewer to coder.
    const passed = parseToolJson(
      await client.callTool({
        name: "hum_pass",
        arguments: {
          from: "reviewer",
          to: "coder",
          paths: ["fix.patch"],
          note: "Verified fix in reviewer",
        },
      }),
    );
    assert.deepEqual(passed.paths, ["fix.patch"]);
    assert.equal(passed.note, "Verified fix in reviewer");

    const received = parseToolJson(
      await client.callTool({ name: "hum_read", arguments: { room: "coder", path: "fix.patch" } }),
    );
    assert.equal(received.content, "export const add = (a, b) => a + b;\n");

    await client.callTool({ name: "hum_sleep", arguments: { room: "reviewer" } });

    const meter = parseToolJson(await client.callTool({ name: "hum_meter", arguments: {} }));
    assert.equal(meter.rooms, 2);
    assert.equal(meter.awake, 1);
    assert.ok(meter.memoryAwake > 0 && meter.memoryAwake < meter.memoryAlwaysOn);
    assert.ok(meter.wakes >= 1);
    assert.ok(meter.sleeps >= 2);
    assert.ok(meter.gbMinutesAlwaysOn >= meter.gbMinutes);
  });
});

test("hum mcp truncates long run and file outputs with clear read-on hints", async () => {
  await withMcpClient(async (client) => {
    const bigRun = parseToolJson(
      await client.callTool({
        name: "hum_run",
        arguments: {
          room: "logs",
          command: ["node", "-e", "process.stdout.write('A'.repeat(24000))"],
        },
      }),
    );
    assert.equal(bigRun.code, 0);
    assert.equal(bigRun.truncated, true);
    assert.ok(bigRun.omittedBytes > 0);
    assert.match(bigRun.output, /output truncated:/);
    assert.match(bigRun.output, /hum_read/);

    const payload = `${"0123456789".repeat(2200)}END_MARKER`;
    await client.callTool({
      name: "hum_write",
      arguments: { room: "logs", path: "big.log", content: payload },
    });

    const firstSlice = parseToolJson(
      await client.callTool({
        name: "hum_read",
        arguments: { room: "logs", path: "big.log" },
      }),
    );
    assert.equal(firstSlice.truncated, true);
    assert.ok(firstSlice.remainingBytes > 0);
    assert.match(firstSlice.content, /offset=/);

    const secondSlice = parseToolJson(
      await client.callTool({
        name: "hum_read",
        arguments: {
          room: "logs",
          path: "big.log",
          offset: firstSlice.nextOffset,
        },
      }),
    );
    assert.equal(secondSlice.truncated, false);
    assert.equal(secondSlice.remainingBytes, 0);
    assert.ok(secondSlice.content.endsWith("END_MARKER"));
  });
});

test("hum mcp returns structured isError with hint and never crashes on bad calls", async () => {
  await withMcpClient(async (client) => {
    const missingRoom = await client.callTool({
      name: "hum_read",
      arguments: { room: "does-not-exist", path: "file.txt" },
    });
    assert.equal(missingRoom.isError, true);
    const missingBody = parseToolJson(missingRoom);
    assert.equal(missingBody.code, "not_found");
    assert.ok(typeof missingBody.hint === "string" && missingBody.hint.length > 0);

    await client.callTool({
      name: "hum_write",
      arguments: { room: "safe", path: "ok.txt", content: "ok" },
    });

    const escapeAttempt = await client.callTool({
      name: "hum_read",
      arguments: { room: "safe", path: "../etc/passwd" },
    });
    assert.equal(escapeAttempt.isError, true);
    const escapeBody = parseToolJson(escapeAttempt);
    assert.equal(escapeBody.code, "refused");
    assert.ok(typeof escapeBody.hint === "string" && escapeBody.hint.length > 0);

    const firstIdRun = await client.callTool({
      name: "hum_run",
      arguments: { room: "safe", command: ["node", "-e", "console.log('once')"], id: "op-1" },
    });
    assert.notEqual(firstIdRun.isError, true);

    const dupIdRun = await client.callTool({
      name: "hum_run",
      arguments: { room: "safe", command: ["node", "-e", "console.log('twice')"], id: "op-1" },
    });
    assert.equal(dupIdRun.isError, true);
    const dupBody = parseToolJson(dupIdRun);
    assert.equal(dupBody.code, "already_ran");
    assert.ok(typeof dupBody.hint === "string" && dupBody.hint.length > 0);

    // Server remains healthy after multiple errors.
    const rooms = parseToolJson(await client.callTool({ name: "hum_rooms", arguments: {} }));
    assert.equal(rooms.rooms.length, 1);
    assert.equal(rooms.rooms[0].name, "safe");
  });
});
