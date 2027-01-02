// HUM on a real virtax server, through its library: what the README promises, in one process.
// Run it in a folder where the packed package is installed. HUM_ENDPOINT and HUM_API_KEY say where.
// Each line it writes is one JSON object, and none holds an address or a key.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { hum } from "@spawn-backrooms/hum";

const say = (what, more = {}) => console.log(JSON.stringify({ what, ...more }));
const timed = async (act) => { const from = performance.now(), value = await act(); return [Math.round((performance.now() - from) * 10) / 10, value]; };
const swarm = await hum({ swarm: `library-${randomBytes(4).toString("hex")}` }), made = [];

// A program that holds a number only in its memory, and tells it to whoever asks inside the same computer.
const number = randomBytes(8).toString("hex");
const HOLD = `setsid node -e 'require("http").createServer((_, r) => r.end(process.argv[1])).listen(7777, "127.0.0.1")' ${number} >/dev/null 2>&1 </dev/null &\nsleep 1`;
const ASK = ["node", "-e", 'fetch("http://127.0.0.1:7777").then((r) => r.text()).then((t) => process.stdout.write(t))'];
const SUM = 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { sum } from "./sum.mjs";\ntest("it adds", () => assert.equal(sum(2, 2), 4));\n';

try {
  const [first, coder] = await timed(() => swarm.room("coder"));
  made.push(coder);
  say("first room, with its image", { ms: first });
  await coder.write("sum.mjs", "export const sum = (a, b) => a - b;\n");
  await coder.write("sum.test.mjs", SUM);
  const red = await coder.run("node --test");
  assert.notEqual(red.code, 0, "the bug wasn't found");
  say("run", { code: red.code, ms: red.ms });
  await coder.run(HOLD);
  assert.equal((await coder.run(ASK)).output, number, "the program doesn't answer");

  const [slept] = await timed(() => coder.sleep());
  assert.equal((await swarm.rooms()).find((one) => one.name === "coder")?.state, "asleep");
  const woke = await coder.wake();
  assert.equal(woke.sameBoot, true, "it started again");
  assert.equal((await coder.run(ASK)).output, number, "the program didn't survive its sleep");
  say("sleep and wake", { sleep_ms: slept, wake_ms: woke.ms, same_boot: woke.sameBoot, same_program: true });

  const [copied, reviewer] = await timed(() => swarm.copy("coder", "reviewer"));
  made.push(reviewer);
  assert.equal((await reviewer.run(ASK)).output, number, "the copy lacks the running program");
  const ids = await Promise.all([coder, reviewer].map((one) => one.run("cat /etc/machine-id")));
  assert.notEqual(ids[0].output, ids[1].output, "both have one machine ID");
  await reviewer.write("sum.mjs", "export const sum = (a, b) => a + b;\n");
  assert.equal((await reviewer.run("node --test")).code, 0, "the fix doesn't work");
  assert.notEqual((await coder.run("node --test")).code, 0, "the copy's fix reached the source by itself");
  await swarm.pass("reviewer", "coder", ["sum.mjs"]);
  assert.equal((await coder.run("node --test")).code, 0, "the fix didn't arrive");
  say("copy and pass", { copy_ms: copied, same_program: true, own_machine_id: true, tests: "red, then green in both" });

  const once = { id: "job-1" }, again = (room) => assert.rejects(room.run("echo ran >> count", once), (error) => error.code === "already_ran");
  await coder.run("echo ran >> count", once);
  await again(coder); // Its end was read, so virtax has forgotten this command by now.
  await coder.sleep();
  await again(coder);
  assert.equal(Buffer.from(await coder.read("count")).toString(), "ran\n");
  say("one id, one run", { asked: 3, ran: 1 });

  const out = await coder.run(["node", "-e", 'const s=require("net").connect({host:"1.1.1.1",port:443,timeout:3000});s.on("connect",()=>{console.log("REACHED");process.exit()});for(const w of ["timeout","error"])s.on(w,()=>{console.log("closed");process.exit()})']);
  assert.equal(out.output.trim(), "closed", "the room reaches the internet");
  say("closed network", { internet: "closed" });
  await reviewer.sleep();
  const meter = swarm.meter();
  assert.equal(meter.rooms, 2);
  assert.equal(meter.awake, 1);
  say("meter", meter);
} finally {
  for (const one of made) await one.remove().catch((error) => { say("left behind", { room: one.name, error: String(error) }); process.exitCode = 1; });
  await swarm.close();
}
say("all good");
