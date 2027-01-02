import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { hum } from "@spawn-backrooms/hum";

const decoder = new TextDecoder();

/**
 * Plain tool definitions for any model that supports function/tool calling.
 * Pass your own `model(messages, tools)` adapter (OpenAI, Anthropic, Gemini,
 * local Ollama, etc.) to `runAgentLoop` — no vendor SDK or API key required.
 */
export const ROOM_TOOLS = [
  {
    name: "list",
    description: "List files and folders inside the room's /workspace.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Optional relative folder path." } },
    },
  },
  {
    name: "read",
    description: "Read a UTF-8 file from the room's /workspace.",
    parameters: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "write",
    description: "Write UTF-8 text to a file in the room's /workspace.",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    },
  },
  {
    name: "run",
    description: "Run a command inside the room and return its exit code, output, and elapsed ms.",
    parameters: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
    },
  },
];

async function executeTool(room, name, args = {}) {
  switch (name) {
    case "list":
      return await room.list(args.path);
    case "read":
      return decoder.decode(await room.read(args.path));
    case "write":
      await room.write(args.path, args.content);
      return { ok: true, path: args.path, bytes: Buffer.byteLength(args.content) };
    case "run":
      return await room.run(args.command);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

/**
 * Model-agnostic agent loop operating inside a single HUM room.
 *
 * `model(messages, tools)` must return:
 *   { toolCalls?: Array<{ id?: string, name: string, args?: object }>, text?: string, done?: boolean }
 */
export async function runAgentLoop({ swarm, roomName, goal, model, maxSteps = 10, onStep }) {
  const room = await swarm.room(roomName, { size: "small" });
  const messages = [{ role: "user", content: goal }];
  const history = [];

  for (let step = 1; step <= maxSteps; step++) {
    const reply = await model(messages, ROOM_TOOLS);
    const calls = reply.toolCalls ?? [];

    if (calls.length === 0 || reply.done) {
      const finalText = reply.text ?? "";
      messages.push({ role: "assistant", content: finalText });
      return { steps: step, finalText, history, messages };
    }

    messages.push({ role: "assistant", content: reply.text ?? "", toolCalls: calls });

    for (const call of calls) {
      const result = await executeTool(room, call.name, call.args);
      const record = { step, tool: call.name, args: call.args ?? {}, result };
      history.push(record);
      messages.push({ role: "tool", name: call.name, toolCallId: call.id ?? `${step}-${call.name}`, result });
      onStep?.(record);
    }
  }

  throw new Error(`Agent loop reached maxSteps (${maxSteps}) without finishing`);
}

// --- Local deterministic demo model (zero API keys, zero external SDKs) ---

const BUGGY_PARSE_ENV = `export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\\r?\\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [key, value] = line.split("=");
    out[key.trim()] = value.trim();
  }
  return out;
}
`;

const PARSE_ENV_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { parseEnv } from "./parse-env.mjs";

test("parses simple key-value lines", () => {
  assert.deepEqual(parseEnv("HOST=localhost\\nPORT=8080\\n"), { HOST: "localhost", PORT: "8080" });
});

test("preserves equals signs inside values", () => {
  assert.deepEqual(parseEnv("TOKEN=abc=def=\\n"), { TOKEN: "abc=def=" });
});
`;

/**
 * Deterministic stand-in for any tool-calling LLM.
 * Inspects real tool results from `messages` to list files, run failing tests,
 * read the buggy module, write a patch, and re-run tests until green.
 */
async function localMockModel(messages) {
  const toolMessages = messages.filter((m) => m.role === "tool");
  const lastTool = toolMessages.at(-1);

  if (!lastTool) {
    return { toolCalls: [{ name: "list", args: {} }] };
  }

  if (lastTool.name === "list") {
    return { toolCalls: [{ name: "run", args: { command: "node --test" } }] };
  }

  if (lastTool.name === "run" && lastTool.result.code !== 0) {
    const listMsg = toolMessages.find((m) => m.name === "list");
    const target = listMsg.result.find((entry) => entry.name.endsWith(".mjs") && !entry.name.includes(".test."));
    assert.ok(target, "mock model expected a source .mjs file in workspace");
    return { toolCalls: [{ name: "read", args: { path: target.name } }] };
  }

  if (lastTool.name === "read") {
    const source = lastTool.result;
    assert.ok(source.includes('line.split("=")'), "expected buggy line.split(\"=\") in parse-env.mjs");
    const fixed = source.replace(
      'const [key, value] = line.split("=");\n    out[key.trim()] = value.trim();',
      'const eq = line.indexOf("=");\n    if (eq === -1) continue;\n    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();',
    );
    return { toolCalls: [{ name: "write", args: { path: "parse-env.mjs", content: fixed } }] };
  }

  if (lastTool.name === "write") {
    return { toolCalls: [{ name: "run", args: { command: "node --test" } }] };
  }

  if (lastTool.name === "run" && lastTool.result.code === 0) {
    return {
      done: true,
      text: `Fixed parse-env.mjs to split on the first '=' only; node --test passed in ${lastTool.result.ms} ms.`,
    };
  }

  throw new Error(`Unexpected tool state: ${lastTool.name}`);
}

async function main() {
  console.log("[simulated] Running agent-loop with hum({ local: true }) — simulated local mode, no VM isolation.");

  const swarm = await hum({ local: true });
  try {
    const room = await swarm.room("debugger", { size: "small" });
    await room.write("parse-env.mjs", BUGGY_PARSE_ENV);
    await room.write("parse-env.test.mjs", PARSE_ENV_TEST);

    const outcome = await runAgentLoop({
      swarm,
      roomName: "debugger",
      goal: "Inspect the workspace, diagnose why node --test fails, fix the bug, and verify tests pass.",
      model: localMockModel,
      onStep: ({ step, tool, args, result }) => {
        const detail =
          tool === "run"
            ? `exit=${result.code} (${result.ms} ms)`
            : tool === "list"
              ? `${result.length} entries`
              : tool === "write"
                ? `${result.path} (${result.bytes} bytes)`
                : `${args.path} (${result.length} chars)`;
        console.log(`  step ${step}: ${tool} -> ${detail}`);
      },
    });

    console.log(`\nAgent finished in ${outcome.steps} steps: ${outcome.finalText}`);

    const toolsUsed = new Set(outcome.history.map((item) => item.tool));
    for (const required of ["list", "read", "write", "run"]) {
      assert.ok(toolsUsed.has(required), `agent loop should exercise ${required} tool`);
    }

    const runs = outcome.history.filter((item) => item.tool === "run");
    assert.ok(runs.length >= 2, "agent loop should run tests before and after fixing");
    assert.notEqual(runs[0].result.code, 0, "initial test run must fail");
    assert.equal(runs.at(-1).result.code, 0, "final test run must pass");

    const verify = await room.run("node --test");
    assert.equal(verify.code, 0, "independent verification run must pass");

    await room.sleep();
    const meter = swarm.meter();
    console.log(
      `Meter: rooms=${meter.rooms} awake=${meter.awake} wakes=${meter.wakes} sleeps=${meter.sleeps} gbMinutes=${meter.gbMinutes.toFixed(6)}`,
    );
  } finally {
    await swarm.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
