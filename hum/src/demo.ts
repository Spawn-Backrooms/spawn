import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import {
  computeMeterSavings,
  formatDuration,
  formatMeter,
  LOCAL_MODE_NOTICE,
  type Style,
} from "./cli-format.ts";
import { hum, type Meter, type WakeResult } from "./runtime.ts";

const BUGGY_MATH_JS = `export function sum(values) {
  let total = 0;
  // Intentional off-by-one bug for the HUM swarm demo:
  for (let i = 1; i < values.length; i += 1) {
    total += values[i];
  }
  return total;
}
`;

const FIXED_MATH_JS = `export function sum(values) {
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    total += values[i];
  }
  return total;
}
`;

const MATH_TEST_JS = `import test from "node:test";
import assert from "node:assert/strict";
import { sum } from "./math.js";

test("sum adds all elements including index 0", () => {
  assert.equal(sum([10, 20, 30]), 60);
  assert.equal(sum([7]), 7);
  assert.equal(sum([]), 0);
});
`;

const FIX_PATCH = `--- a/math.js
+++ b/math.js
@@ -1,8 +1,7 @@
 export function sum(values) {
   let total = 0;
-  // Intentional off-by-one bug for the HUM swarm demo:
-  for (let i = 1; i < values.length; i += 1) {
+  for (let i = 0; i < values.length; i += 1) {
     total += values[i];
   }
   return total;
 }
`;

const APPLY_PATCH_SCRIPT = `
import fs from "node:fs";
const patch = fs.readFileSync("fix.patch", "utf8").split("\\n");
const lines = fs.readFileSync("math.js", "utf8").split("\\n");
const out = [];
let idx = 0;
let inHunk = false;
for (const raw of patch) {
  if (raw.startsWith("@@")) { inHunk = true; continue; }
  if (!inHunk) continue;
  if (raw.startsWith(" ")) {
    const expected = raw.slice(1);
    if (lines[idx] !== expected) throw new Error("Context mismatch at line " + (idx + 1));
    out.push(lines[idx]);
    idx += 1;
  } else if (raw.startsWith("-")) {
    const removed = raw.slice(1);
    if (lines[idx] !== removed) throw new Error("Removal mismatch at line " + (idx + 1));
    idx += 1;
  } else if (raw.startsWith("+")) {
    out.push(raw.slice(1));
  }
}
while (idx < lines.length) {
  out.push(lines[idx]);
  idx += 1;
}
fs.writeFileSync("math.js", out.join("\\n"), "utf8");
`.trim();

export interface DemoReport {
  simulated: true;
  notice: string;
  firstRun: { room: string; code: number; ms: number };
  wake: { room: string; ms: number; sameBoot: boolean };
  reviewerRun: { room: string; code: number; ms: number };
  passed: { from: string; to: string; paths: string[]; note: string };
  finalRun: { room: string; code: number; ms: number };
  meter: Meter & { savedPercent: number; memorySavedPercent: number };
  totalMs: number;
}

export async function runDemo(options: {
  json: boolean;
  style: Style;
  out?: (line: string) => void;
}): Promise<DemoReport> {
  const { json, style } = options;
  const write = options.out ?? ((line: string) => process.stdout.write(`${line}\n`));

  const tStart = performance.now();
  if (!json) {
    // Rule 7: first line of output declares simulated local mode.
    write(LOCAL_MODE_NOTICE);
    write("");
  }

  const swarm = await hum({ local: true, swarm: "demo", silent: true });
  try {
    const step = (num: string, msg: string) => {
      if (!json) write(`${style.cyan(`[${num}]`)} ${msg}`);
    };

    step("1/9", 'Creating room "coder" (small, 2 GiB) and writing math.js + math.test.js...');
    const coder = await swarm.room("coder", { size: "small" });
    await coder.write("package.json", '{"type":"module"}\n');
    await coder.write("math.js", BUGGY_MATH_JS);
    await coder.write("math.test.js", MATH_TEST_JS);

    step("2/9", 'Running "node --test math.test.js" in "coder"...');
    const firstRun = await coder.run(["node", "--test", "math.test.js"]);
    if (firstRun.code === 0) {
      throw new Error("Expected initial demo test to fail before applying the fix.");
    }
    if (!json) {
      write(
        `      ${style.red(`failed (exit ${firstRun.code})`)} in ${formatDuration(firstRun.ms)}`,
      );
    }

    step("3/9", 'Putting "coder" to sleep to free RAM while idle...');
    await coder.sleep();
    // Brief real pause while sleeping so the meter observes genuine idle savings.
    await delay(100);

    step("4/9", 'Waking "coder"...');
    const wake: WakeResult = await coder.wake();
    if (!json) {
      write(
        `      ${style.green("awake")} in ${formatDuration(wake.ms)} (sameBoot=${String(wake.sameBoot)})`,
      );
    }

    step("5/9", 'Copying running room "coder" -> "reviewer"...');
    const reviewer = await swarm.copy("coder", "reviewer");

    step("6/9", 'Fixing math.js in "reviewer", writing fix.patch, and re-running tests...');
    await reviewer.write("math.js", FIXED_MATH_JS);
    await reviewer.write("fix.patch", FIX_PATCH);
    const reviewerRun = await reviewer.run(["node", "--test", "math.test.js"]);
    if (reviewerRun.code !== 0) {
      throw new Error(`Expected reviewer tests to pass, got exit ${reviewerRun.code}: ${reviewerRun.output}`);
    }
    if (!json) {
      write(
        `      ${style.green(`passed (exit ${reviewerRun.code})`)} in ${formatDuration(reviewerRun.ms)}`,
      );
    }

    const note = "Fix off-by-one loop start in sum()";
    step("7/9", 'Passing "fix.patch" from "reviewer" -> "coder" and sleeping "reviewer"...');
    await swarm.pass("reviewer", "coder", ["fix.patch"], note);
    await reviewer.sleep();
    await delay(60);

    step("8/9", 'Applying "fix.patch" in "coder" and re-running "node --test math.test.js"...');
    const patchRes = await coder.run(["node", "--input-type=module", "-e", APPLY_PATCH_SCRIPT]);
    if (patchRes.code !== 0) {
      throw new Error(`Failed to apply fix.patch in coder: ${patchRes.output}`);
    }
    const finalRun = await coder.run(["node", "--test", "math.test.js"]);
    if (finalRun.code !== 0) {
      throw new Error(`Expected coder tests to pass after patch, got exit ${finalRun.code}: ${finalRun.output}`);
    }
    if (!json) {
      write(
        `      ${style.green(`passed (exit ${finalRun.code})`)} in ${formatDuration(finalRun.ms)}`,
      );
    }

    step("9/9", "Swarm meter (real measurements from this run):");
    const meter = swarm.meter();
    const savings = computeMeterSavings(meter);
    const totalMs = Math.max(0, Math.round(performance.now() - tStart));

    const report: DemoReport = {
      simulated: true,
      notice: LOCAL_MODE_NOTICE,
      firstRun: { room: "coder", code: firstRun.code, ms: firstRun.ms },
      wake: { room: "coder", ms: wake.ms, sameBoot: wake.sameBoot },
      reviewerRun: { room: "reviewer", code: reviewerRun.code, ms: reviewerRun.ms },
      passed: { from: "reviewer", to: "coder", paths: ["fix.patch"], note },
      finalRun: { room: "coder", code: finalRun.code, ms: finalRun.ms },
      meter: { ...meter, ...savings },
      totalMs,
    };

    if (json) {
      write(JSON.stringify(report, null, 2));
    } else {
      write("");
      write(formatMeter(meter, style));
      write("");
      write(style.dim(`Completed walkthrough in ${formatDuration(totalMs)}.`));
    }

    return report;
  } finally {
    await swarm.close();
  }
}
