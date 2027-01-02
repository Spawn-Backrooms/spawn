// HUM's MCP server on a real virtax server, as an agent uses it: over stdio, with the official client and its
// usual limit of 60 seconds a call. Run it after commands.sh, where the packed package is installed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const say = (what, more = {}) => console.log(JSON.stringify({ what, ...more }));
const env = { ...process.env, HUM_SWARM: `agent-${Date.now()}` }, hum = (...words) => execFileSync("./node_modules/.bin/hum", words, { env, encoding: "utf8" });
const client = new Client({ name: "hum-real-check", version: "0.1.0" });
const call = async (name, given = {}) => {
  const from = performance.now(), { content, isError } = await client.callTool({ name, arguments: given });
  assert.ok(!isError, `${name}: ${content[0].text}`);
  const answer = JSON.parse(content[0].text);
  say(name, { ms: Math.round(performance.now() - from) });
  return answer;
};
await client.connect(new StdioClientTransport({ command: "./node_modules/.bin/hum", args: ["mcp"], env, stderr: "inherit" }));
try {
  assert.equal((await client.listTools()).tools.length, 10);
  await call("hum_write", { room: "coder", path: "sum.mjs", content: "console.log(2 + 2)\n" });
  assert.match(JSON.stringify(await call("hum_run", { room: "coder", command: ["node", "sum.mjs"] })), /"4\\n"/);
  await call("hum_sleep", { room: "coder" });
  await call("hum_wake", { room: "coder" });
  await call("hum_copy", { from: "coder", to: "reviewer" });
  await call("hum_write", { room: "reviewer", path: "review.txt", content: "checked\n" });
  await call("hum_pass", { from: "reviewer", to: "coder", paths: ["review.txt"] });
  assert.match(JSON.stringify(await call("hum_read", { room: "coder", path: "review.txt" })), /checked/);
  await call("hum_meter");
} finally {
  await client.close();
}
// Its rooms have to be asleep once the agent is gone.
let rooms;
for (let tries = 0; tries < 20; tries++) {
  rooms = hum("rooms", "--json");
  if (!/"awake"/.test(rooms)) break;
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
try { assert.doesNotMatch(rooms, /"awake"/, "a room stayed awake after the agent left"); } finally { hum("rm", "coder", "--yes"); hum("rm", "reviewer", "--yes"); }
say("all good");
