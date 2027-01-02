import assert from "node:assert/strict";
import { hum } from "@spawn-backrooms/hum";

console.log("[simulated] Running first-room with hum({ local: true }) — simulated local mode, no VM isolation.");

const MATH_JS = `export function add(a, b) {
  return a + b;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
`;

const MATH_TEST_JS = `import test from "node:test";
import assert from "node:assert/strict";
import { add, clamp } from "./math.js";

test("add sums two numbers", () => {
  assert.equal(add(2, 3), 5);
});

test("clamp bounds values", () => {
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-2, 0, 10), 0);
});
`;

const EXTRA_TEST_JS = `import test from "node:test";
import assert from "node:assert/strict";
import { add } from "./math.js";

test("add handles negative values after wake", () => {
  assert.equal(add(-4, 9), 5);
});
`;

function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${bytes} B`;
}

const swarm = await hum({ local: true });

try {
  const coder = await swarm.room("coder", { size: "small" });

  await coder.write("math.js", MATH_JS);
  await coder.write("math.test.js", MATH_TEST_JS);

  const firstRun = await coder.run("node --test");
  console.log(`\n1) First test run: exit=${firstRun.code} (${firstRun.ms} ms)`);
  console.log(firstRun.output.trim());
  assert.equal(firstRun.code, 0, "first node --test run should pass");

  await coder.sleep();
  console.log("\n2) Put coder to sleep.");

  const woke = await coder.wake();
  console.log(`3) Woke coder in ${woke.ms} ms (sameBoot=${woke.sameBoot})`);
  assert.equal(typeof woke.ms, "number");
  assert.equal(woke.sameBoot, true, "waking a hibernated room should keep the same boot ID");

  const entries = await coder.list();
  assert.ok(entries.some((entry) => entry.name === "math.js"), "math.js should persist across sleep/wake");

  await coder.write("extra.test.js", EXTRA_TEST_JS);
  const secondRun = await coder.run("node --test");
  console.log(`\n4) Follow-up test run after wake: exit=${secondRun.code} (${secondRun.ms} ms)`);
  console.log(secondRun.output.trim());
  assert.equal(secondRun.code, 0, "follow-up node --test run should pass");

  const meter = swarm.meter();
  console.log("\n5) Swarm meter:");
  console.log(
    `   rooms=${meter.rooms} awake=${meter.awake} memoryAwake=${formatBytes(meter.memoryAwake)} memoryAlwaysOn=${formatBytes(meter.memoryAlwaysOn)}`,
  );
  console.log(
    `   gbMinutes=${meter.gbMinutes.toFixed(6)} alwaysOn=${meter.gbMinutesAlwaysOn.toFixed(6)} wakes=${meter.wakes} sleeps=${meter.sleeps}`,
  );
  assert.ok(meter.rooms >= 1, "meter should report at least one room");
  assert.ok(meter.sleeps >= 1, "meter should record at least one sleep");
  assert.ok(meter.wakes >= 1, "meter should record at least one wake");
  assert.ok(meter.memoryAlwaysOn > 0, "meter should report non-zero always-on memory");
  assert.ok(meter.gbMinutes <= meter.gbMinutesAlwaysOn + 1e-9, "awake GB-minutes should never exceed always-on");
} finally {
  await swarm.close();
}
