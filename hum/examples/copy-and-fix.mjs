import assert from "node:assert/strict";
import { hum } from "@spawn-backrooms/hum";

console.log("[simulated] Running copy-and-fix with hum({ local: true }) — simulated local mode, no VM isolation.");

const decoder = new TextDecoder();

const BUGGY_PRICING = `export function discountedTotal(prices, discountPct = 0) {
  const subtotal = prices.reduce((sum, price) => sum + price, 0);
  return subtotal - discountPct;
}
`;

const FIXED_PRICING = `export function discountedTotal(prices, discountPct = 0) {
  const subtotal = prices.reduce((sum, price) => sum + price, 0);
  return Number((subtotal * (1 - discountPct / 100)).toFixed(2));
}
`;

const PRICING_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { discountedTotal } from "./pricing.mjs";

test("applies percentage discount to subtotal", () => {
  assert.equal(discountedTotal([100, 50], 20), 120);
});

test("keeps subtotal unchanged at zero discount", () => {
  assert.equal(discountedTotal([40, 25], 0), 65);
});
`;

const FIX_PATCH = `--- a/pricing.mjs
+++ b/pricing.mjs
@@ -1,4 +1,4 @@
 export function discountedTotal(prices, discountPct = 0) {
   const subtotal = prices.reduce((sum, price) => sum + price, 0);
-  return subtotal - discountPct;
+  return Number((subtotal * (1 - discountPct / 100)).toFixed(2));
 }
`;

const APPLY_PATCH_MJS = `import { readFileSync, writeFileSync } from "node:fs";

const patchPath = process.argv[2];
if (!patchPath) {
  console.error("usage: node apply-patch.mjs <patch-file>");
  process.exit(2);
}

const patchLines = readFileSync(patchPath, "utf8").split(/\\r?\\n/);
let targetFile = null;
const hunks = [];
let current = null;

for (const line of patchLines) {
  if (line.startsWith("+++ ")) {
    targetFile = line.slice(4).trim().replace(/^b\\//, "");
  } else if (line.startsWith("@@ ")) {
    const match = /^@@ -(\\d+)(?:,\\d+)? \\+(\\d+)(?:,\\d+)? @@/.exec(line);
    if (!match) throw new Error("Invalid hunk header: " + line);
    current = { oldStart: Number(match[1]), lines: [] };
    hunks.push(current);
  } else if (current && (line.startsWith(" ") || line.startsWith("-") || line.startsWith("+"))) {
    current.lines.push(line);
  }
}

if (!targetFile || hunks.length === 0) {
  throw new Error("Patch file contains no valid unified diff hunks");
}

const original = readFileSync(targetFile, "utf8");
const hadTrailingNewline = original.endsWith("\\n");
const fileLines = (hadTrailingNewline ? original.slice(0, -1) : original).split(/\\r?\\n/);

let offset = 0;
for (const hunk of hunks) {
  let idx = hunk.oldStart - 1 + offset;
  const replacement = [];
  let consumed = 0;

  for (const entry of hunk.lines) {
    const tag = entry[0];
    const body = entry.slice(1);
    if (tag === " ") {
      if (fileLines[idx + consumed] !== body) {
        throw new Error("Context mismatch at line " + (idx + consumed + 1));
      }
      replacement.push(body);
      consumed++;
    } else if (tag === "-") {
      if (fileLines[idx + consumed] !== body) {
        throw new Error("Delete mismatch at line " + (idx + consumed + 1));
      }
      consumed++;
    } else if (tag === "+") {
      replacement.push(body);
    }
  }

  fileLines.splice(idx, consumed, ...replacement);
  offset += replacement.length - consumed;
}

writeFileSync(targetFile, fileLines.join("\\n") + (hadTrailingNewline ? "\\n" : ""));
console.log("Applied " + patchPath + " to " + targetFile);
`;

const swarm = await hum({ local: true });

try {
  // 1. Create coder with a buggy implementation and failing test.
  const coder = await swarm.room("coder", { size: "small" });
  await coder.write("pricing.mjs", BUGGY_PRICING);
  await coder.write("pricing.test.mjs", PRICING_TEST);

  const initialRun = await coder.run("node --test");
  console.log(`1) coder initial test run: exit=${initialRun.code} (${initialRun.ms} ms) — expected failure`);
  assert.notEqual(initialRun.code, 0, "buggy code should fail node --test");

  // 2. Copy the entire running computer into fixer.
  const fixer = await swarm.copy("coder", "fixer");
  console.log("2) Copied running room coder -> fixer (memory, files, programs).");

  const fixerBefore = await fixer.run("node --test");
  assert.notEqual(fixerBefore.code, 0, "copied fixer room should reproduce the same failure before fixing");

  // 3. Fix the bug inside fixer and verify tests pass there.
  await fixer.write("pricing.mjs", FIXED_PRICING);
  const fixerAfter = await fixer.run("node --test");
  console.log(`3) fixer test run after edit: exit=${fixerAfter.code} (${fixerAfter.ms} ms)`);
  assert.equal(fixerAfter.code, 0, "fixer tests should pass after fixing pricing.mjs");

  // Confirm coder stayed isolated and untouched.
  const coderSource = decoder.decode(await coder.read("pricing.mjs"));
  assert.ok(coderSource.includes("subtotal - discountPct"), "editing fixer must not modify coder");

  // 4. Write fix.patch in fixer and pass only the patch file back to coder.
  await fixer.write("fix.patch", FIX_PATCH);
  await swarm.pass("fixer", "coder", ["fix.patch"], "Fix percentage discount calculation");
  await fixer.sleep();
  console.log("4) Passed fix.patch from fixer -> coder and put fixer to sleep.");

  // 5. Apply fix.patch inside coder and re-run node --test.
  await coder.write("apply-patch.mjs", APPLY_PATCH_MJS);
  const applied = await coder.run("node apply-patch.mjs fix.patch");
  console.log(`5) coder patch step: ${applied.output.trim()} (exit=${applied.code})`);
  assert.equal(applied.code, 0, "apply-patch.mjs should apply fix.patch cleanly");

  const coderAfter = await coder.run("node --test");
  console.log(`6) coder test run after patch: exit=${coderAfter.code} (${coderAfter.ms} ms)`);
  console.log(coderAfter.output.trim());
  assert.equal(coderAfter.code, 0, "coder tests should pass after applying fix.patch");

  await coder.sleep();
  const meter = swarm.meter();
  console.log(
    `\nMeter: rooms=${meter.rooms} awake=${meter.awake} wakes=${meter.wakes} sleeps=${meter.sleeps} gbMinutes=${meter.gbMinutes.toFixed(6)} alwaysOn=${meter.gbMinutesAlwaysOn.toFixed(6)}`,
  );
  assert.equal(meter.rooms, 2, "copy-and-fix should have two rooms (coder and fixer)");
} finally {
  await swarm.close();
}
