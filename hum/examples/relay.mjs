import assert from "node:assert/strict";
import { hum } from "@spawn-backrooms/hum";

console.log("[simulated] Running 4-room relay with hum({ local: true }) — simulated local mode, no VM isolation.");

const decoder = new TextDecoder();

const TASK = {
  id: "relay-slugify-01",
  module: "slugify.mjs",
  cases: [
    { input: "Hello, World!", expected: "hello-world" },
    { input: "  HUM   Swarm 0.1.0  ", expected: "hum-swarm-0-1-0" },
    { input: "Rooms--Sleep & Wake", expected: "rooms-sleep-wake" },
  ],
};

const INTAKE_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("task.json defines valid acceptance cases", () => {
  const task = JSON.parse(readFileSync("./task.json", "utf8"));
  assert.equal(task.id, "relay-slugify-01");
  assert.ok(Array.isArray(task.cases) && task.cases.length === 3);
});
`;

const SLUGIFY_JS = `export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
`;

const BUILDER_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugify } from "./slugify.mjs";

test("slugify satisfies all task cases", () => {
  const task = JSON.parse(readFileSync("./task.json", "utf8"));
  for (const item of task.cases) {
    assert.equal(slugify(item.input), item.expected);
  }
});
`;

const REVIEWER_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { slugify } from "./slugify.mjs";

test("slugify handles empty and punctuation-only strings", () => {
  assert.equal(slugify(""), "");
  assert.equal(slugify("---!!!---"), "");
  assert.equal(slugify("Already-Clean"), "already-clean");
});
`;

const PACKAGER_SCRIPT = `import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const source = readFileSync("./slugify.mjs");
const review = JSON.parse(readFileSync("./review.json", "utf8"));
if (!review.approved) {
  console.error("Refusing to package unapproved artifact");
  process.exit(1);
}

const manifest = {
  taskId: review.taskId,
  file: "slugify.mjs",
  bytes: source.byteLength,
  sha256: createHash("sha256").update(source).digest("hex"),
  approved: true,
};

writeFileSync("./manifest.json", JSON.stringify(manifest, null, 2) + "\\n");
console.log("Packaged slugify.mjs sha256=" + manifest.sha256);
`;

function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${bytes} B`;
}

const swarm = await hum({ local: true });

try {
  // Stage 1: intake creates and validates the job spec.
  const intake = await swarm.room("intake", { size: "small" });
  await intake.write("task.json", JSON.stringify(TASK, null, 2) + "\n");
  await intake.write("intake.test.mjs", INTAKE_TEST);
  const intakeRun = await intake.run("node --test");
  console.log(`1) intake: validated task.json (exit=${intakeRun.code}, ${intakeRun.ms} ms)`);
  assert.equal(intakeRun.code, 0, "intake check should pass");

  // Stage 2: hand off to builder and sleep intake.
  const builder = await swarm.room("builder", { size: "small" });
  await swarm.pass("intake", "builder", ["task.json"], "Task specification");
  await intake.sleep();
  console.log("   handoff: intake -> builder [task.json] (intake asleep)");

  const receivedTask = JSON.parse(decoder.decode(await builder.read("task.json")));
  assert.equal(receivedTask.id, TASK.id, "builder should receive task.json intact");

  await builder.write("slugify.mjs", SLUGIFY_JS);
  await builder.write("slugify.test.mjs", BUILDER_TEST);
  const buildRun = await builder.run("node --test");
  console.log(`2) builder: implemented slugify.mjs and ran tests (exit=${buildRun.code}, ${buildRun.ms} ms)`);
  assert.equal(buildRun.code, 0, "builder tests should pass");

  // Stage 3: hand off to reviewer and sleep builder.
  const reviewer = await swarm.room("reviewer", { size: "small" });
  await swarm.pass("builder", "reviewer", ["task.json", "slugify.mjs", "slugify.test.mjs"], "Candidate module");
  await builder.sleep();
  console.log("   handoff: builder -> reviewer [task.json, slugify.mjs, slugify.test.mjs] (builder asleep)");

  await reviewer.write("review.test.mjs", REVIEWER_TEST);
  const reviewRun = await reviewer.run("node --test");
  console.log(`3) reviewer: ran unit + edge-case tests (exit=${reviewRun.code}, ${reviewRun.ms} ms)`);
  assert.equal(reviewRun.code, 0, "reviewer tests should pass");

  const reviewReport = { taskId: TASK.id, approved: true, reviewMs: reviewRun.ms };
  await reviewer.write("review.json", JSON.stringify(reviewReport, null, 2) + "\n");

  // Stage 4: hand off to packager and sleep reviewer.
  const packager = await swarm.room("packager", { size: "small" });
  await swarm.pass("reviewer", "packager", ["slugify.mjs", "slugify.test.mjs", "review.json"], "Approved artifact");
  await reviewer.sleep();
  console.log("   handoff: reviewer -> packager [slugify.mjs, slugify.test.mjs, review.json] (reviewer asleep)");

  await packager.write("package.mjs", PACKAGER_SCRIPT);
  const packageRun = await packager.run("node package.mjs");
  console.log(`4) packager: ${packageRun.output.trim()} (exit=${packageRun.code}, ${packageRun.ms} ms)`);
  assert.equal(packageRun.code, 0, "packager should succeed");

  const manifest = JSON.parse(decoder.decode(await packager.read("manifest.json")));
  assert.equal(manifest.approved, true);
  assert.match(manifest.sha256, /^[0-9a-f]{64}$/, "manifest should contain a valid SHA-256 digest");

  await packager.sleep();
  console.log("   packager asleep — all four rooms hibernated.");

  const listed = await swarm.rooms();
  const meter = swarm.meter();
  console.log("\nFinal room states:");
  for (const room of listed) {
    console.log(`  - ${room.name}: ${room.state} (${formatBytes(room.memory)})`);
  }
  console.log("\nSwarm meter:");
  console.log(
    `  rooms=${meter.rooms} awake=${meter.awake} memoryAwake=${formatBytes(meter.memoryAwake)} memoryAlwaysOn=${formatBytes(meter.memoryAlwaysOn)}`,
  );
  console.log(
    `  gbMinutes=${meter.gbMinutes.toFixed(6)} alwaysOn=${meter.gbMinutesAlwaysOn.toFixed(6)} wakes=${meter.wakes} sleeps=${meter.sleeps}`,
  );

  assert.equal(meter.rooms, 4, "relay should create four rooms");
  assert.equal(meter.awake, 0, "all relay rooms should be asleep at the end");
  assert.equal(meter.memoryAwake, 0, "sleeping rooms should hold zero live RAM");
  assert.ok(meter.memoryAlwaysOn > 0, "always-on memory should reflect all four rooms");
  assert.ok(meter.sleeps >= 4, "all four rooms should have slept");
  assert.ok(meter.gbMinutes <= meter.gbMinutesAlwaysOn + 1e-9, "awake GB-minutes should not exceed always-on");
} finally {
  await swarm.close();
}
