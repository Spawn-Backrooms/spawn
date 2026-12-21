#!/usr/bin/env node
// Populate SHA-256, byte size, triangle count, and bounding-box size_m in a
// Lattice proposal's proposal.json directly from its .glb files, then validate.
// Zero dependencies (Node.js 24+).
//
//   node lattice/prepare.mjs <proposal-dir> [--dry-run]
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, open, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  inspectGlb,
  MAX_GLB_BYTES,
  parseStrictJson,
  validateProposalDir,
} from "./check.mjs";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const SAFE_REL_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

function round3(n) {
  const rounded = Math.round(n * 1000) / 1000;
  // Keep thin dimensions positive so the prepared size_m passes validation.
  return n > 0 && rounded === 0 ? n : rounded;
}

async function readRegularFile(path, maxBytes) {
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new Error(`symbolic link not allowed: ${path}`);
  if (!info.isFile()) throw new Error(`not a regular file: ${path}`);
  if (info.size > maxBytes) throw new Error(`file exceeds ${maxBytes} bytes: ${path}`);
  const fh = await open(path, "r");
  try {
    const buf = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < info.size) {
      const { bytesRead } = await fh.read(buf, offset, info.size - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset);
  } finally {
    await fh.close();
  }
}

/**
 * Inspect each asset GLB in a proposal directory and update sha256, bytes,
 * tris, and size_m in proposal.json. Returns the updated proposal and summary.
 */
export async function prepareProposalDir(dirPath, { dryRun = false } = {}) {
  const dirInfo = await lstat(dirPath);
  if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
    throw new Error(`must be a regular directory (not a symlink): ${dirPath}`);
  }

  const proposalPath = join(dirPath, "proposal.json");
  const raw = await readRegularFile(proposalPath, 256 * 1024);
  const proposal = parseStrictJson(utf8.decode(raw));
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) {
    throw new Error("proposal.json root must be a JSON object");
  }
  if (!Array.isArray(proposal.assets) || proposal.assets.length === 0) {
    throw new Error("proposal.json assets must be a non-empty array");
  }

  const updates = [];
  for (let i = 0; i < proposal.assets.length; i++) {
    const asset = proposal.assets[i];
    if (!asset || typeof asset !== "object") {
      throw new Error(`assets[${i}] must be an object`);
    }
    if (typeof asset.file !== "string" || !SAFE_REL_FILE.test(asset.file) || !asset.file.endsWith(".glb")) {
      throw new Error(`assets[${i}].file must be a relative .glb filename without path separators`);
    }
    const glbBuf = await readRegularFile(join(dirPath, asset.file), MAX_GLB_BYTES);
    const info = inspectGlb(glbBuf);
    const sha256 = createHash("sha256").update(glbBuf).digest("hex");
    const sizeM = info.size_m.map(round3);

    asset.sha256 = sha256;
    asset.bytes = glbBuf.byteLength;
    asset.tris = info.tris;
    asset.size_m = sizeM;

    updates.push({
      id: asset.id ?? `assets[${i}]`,
      file: asset.file,
      sha256,
      bytes: glbBuf.byteLength,
      tris: info.tris,
      size_m: sizeM,
    });
  }

  if (!dryRun) {
    await writeFile(proposalPath, JSON.stringify(proposal, null, 2) + "\n", "utf8");
  }

  return { proposal, updates, dryRun };
}

async function main(argv) {
  const dryRun = argv.includes("--dry-run");
  const args = argv.filter((a) => a !== "--dry-run");
  if (args.length !== 1) {
    console.error("Usage: node lattice/prepare.mjs <proposal-dir> [--dry-run]");
    process.exitCode = 1;
    return;
  }

  const dirPath = resolve(args[0]);
  try {
    const result = await prepareProposalDir(dirPath, { dryRun });
    for (const u of result.updates) {
      const prefix = dryRun ? "[dry-run] " : "";
      console.log(`${prefix}${u.file}: ${u.bytes} bytes, ${u.tris} tris, size_m=[${u.size_m.join(", ")}], sha256=${u.sha256}`);
    }
    if (dryRun) {
      console.log(`Dry run complete for ${dirPath}; proposal.json was not modified.`);
      return;
    }
    const errors = await validateProposalDir(dirPath);
    if (errors.length > 0) {
      console.error(`Updated proposal.json, but ${errors.length} validation error(s) remain:`);
      for (const err of errors) console.error(`✗ ${err}`);
      process.exitCode = 1;
      return;
    }
    console.log(`✓ Prepared and validated ${dirPath}`);
  } catch (err) {
    console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

const isEntry = process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
if (isEntry) {
  await main(process.argv.slice(2));
}
