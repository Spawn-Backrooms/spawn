import test from "node:test";
import assert from "node:assert/strict";
import { cp, copyFile, mkdtemp, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { prepareRegistered } from "./prepare-registered.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = resolve(HERE, "spawn");
const BARE = `asdk_app_${"a".repeat(32)}`;

test("rejects a dangling symlink targeting inside the template before touching the filesystem", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-dangling-"));
  try {
    const dangling = join(dir, "dangling-inside");
    await symlink(join(TEMPLATE, "nonexistent-inside"), dangling);

    await assert.rejects(
      prepareRegistered(BARE, dangling),
      /Output must be outside the template/,
    );
    await assert.rejects(
      prepareRegistered(BARE, join(dangling, "pkg")),
      /Output must be outside the template/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a relative dangling symlink targeting inside the template", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-rel-dangling-"));
  try {
    const dangling = join(dir, "rel-dangling");
    const relTarget = relative(dir, join(TEMPLATE, "nonexistent-rel"));
    await symlink(relTarget, dangling);

    await assert.rejects(
      prepareRegistered(BARE, join(dangling, "nested", "pkg")),
      /Output must be outside the template/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a chained dangling symlink that ultimately targets inside the template", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-chain-"));
  try {
    const hop1 = join(dir, "hop1");
    const hop2 = join(dir, "hop2");
    await symlink(join(TEMPLATE, "nonexistent-chain"), hop1);
    await symlink(hop1, hop2);

    await assert.rejects(
      prepareRegistered(BARE, join(hop2, "pkg")),
      /Output must be outside the template/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a dangling symlink using symlink/.. traversal into the template before mkdir", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-dotdot-link-"));
  try {
    const linkToSub = join(dir, "link-to-skills");
    const danglingViaDotDot = join(dir, "dangling-via-dotdot");
    await symlink(join(TEMPLATE, "skills"), linkToSub);
    await symlink("link-to-skills/../nonexistent-inside", danglingViaDotDot);

    await assert.rejects(
      prepareRegistered(BARE, danglingViaDotDot),
      /Output must be outside the template/,
    );
    await assert.rejects(
      prepareRegistered(BARE, join(danglingViaDotDot, "pkg")),
      /Output must be outside the template/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a raw output path using symlink/.. to enter the template", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-raw-dotdot-"));
  try {
    const linkToSub = join(dir, "link-to-skills");
    await symlink(join(TEMPLATE, "skills"), linkToSub);

    await assert.rejects(
      prepareRegistered(BARE, `${linkToSub}/../nonexistent-inside`),
      /Output must be outside the template/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects cyclic dangling symlinks with ELOOP", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-eloop-"));
  try {
    const a = join(dir, "a");
    const b = join(dir, "b");
    await symlink(join(b, "x"), a);
    await symlink(join(a, "y"), b);

    await assert.rejects(prepareRegistered(BARE, a), { code: "ELOOP" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a POSIX path segment containing a backslash that symlinks into the template", async (t) => {
  // On POSIX a backslash is an ordinary filename character, not a separator:
  // a symlink literally named `a\\b` pointing at the template must be
  // resolved as one segment. Splitting on backslashes too made the guard
  // canonicalize a different path (a/b/pkg), pass the outside-template
  // check, and create the output directory inside the template.
  // Run against a disposable copy of the template (the module resolves its
  // template relative to itself) so cleanup only ever removes test-owned
  // paths under the temp dir, never a fixed path in the repository tree.
  if (process.platform === "win32") return t.skip("backslash is a separator on Windows");
  const dir = await mkdtemp(join(tmpdir(), "spawn-prepare-backslash-"));
  try {
    const templateCopy = join(dir, "spawn");
    await cp(TEMPLATE, templateCopy, { recursive: true });
    await copyFile(join(HERE, "prepare-registered.mjs"), join(dir, "prepare-registered.mjs"));
    const { prepareRegistered: prepareFromCopy } = await import(
      pathToFileURL(join(dir, "prepare-registered.mjs")).href
    );
    const inside = join(templateCopy, "pkg-backslash-probe");
    await symlink(templateCopy, join(dir, "a\\b"));
    await assert.rejects(
      prepareFromCopy(BARE, join(dir, "a\\b", "pkg-backslash-probe")),
      /Output must be outside the template/,
    );
    await assert.rejects(stat(inside), { code: "ENOENT" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
