import { posix } from "node:path";
import { workspacePath } from "../../services/computer-host/src/contract.ts";
import { isFault, type ComputerProvider, type FileEntry, type Target } from "../../services/computer-host/src/provider.ts";
import { HumError } from "./errors.ts";

export const WORKSPACE_ROOT = "/workspace";

export function withinWorkspace(absPath: string): boolean {
  return absPath === WORKSPACE_ROOT || absPath.startsWith(`${WORKSPACE_ROOT}/`);
}

/** Validates a path relative to `/workspace`. Refuses leading `/`, `..`, `.`, backslashes, and control chars. */
export function normalizeWorkspacePath(input: string, options: { allowEmpty?: boolean } = {}): string {
  if (typeof input !== "string") {
    throw new HumError("refused", "Path must be a string.", "Pass a relative path inside /workspace, such as 'app.test.js' or 'src/index.ts'.");
  }
  if (input === "") {
    if (options.allowEmpty) return "";
    throw new HumError("refused", "Path cannot be empty.", "Specify a file path relative to /workspace, such as 'notes.txt'.");
  }
  try {
    return workspacePath(input, "path");
  } catch (error) {
    throw new HumError(
      "refused",
      `Path '${input}' is outside or invalid for /workspace.`,
      "Use a clean relative path under /workspace with no leading '/', '..', '.', backslashes, or control characters.",
      { cause: error },
    );
  }
}

export function toAbsoluteWorkspacePath(relPath: string): string {
  return relPath === "" ? WORKSPACE_ROOT : `${WORKSPACE_ROOT}/${relPath}`;
}

async function followInsideWorkspace(provider: ComputerProvider, target: Target, absPath: string): Promise<string | null> {
  let real: string | null;
  try {
    real = await provider.files.realpath(target, absPath);
  } catch (error) {
    if (isFault(error, "refused")) {
      throw new HumError(
        "refused",
        `Path '${absPath}' contains a symlink loop.`,
        "Remove the circular symlink inside /workspace and retry.",
        { cause: error },
      );
    }
    throw error;
  }
  if (real !== null && !withinWorkspace(real)) {
    throw new HumError(
      "refused",
      `Path '${absPath}' resolves outside /workspace.`,
      "Symlinks pointing outside /workspace are refused. Target a path that stays inside /workspace.",
    );
  }
  return real;
}

const ignoreMissing = (error: unknown): null => {
  if (isFault(error, "missing")) return null;
  throw error;
};

/** Resolves an existing path under `/workspace`, refusing missing targets and symlinks escaping `/workspace`. */
export async function resolveExistingWorkspacePath(
  provider: ComputerProvider,
  target: Target,
  relPath: string,
  options: { allowEmpty?: boolean } = {},
): Promise<string> {
  const clean = normalizeWorkspacePath(relPath, options);
  const full = toAbsoluteWorkspacePath(clean);
  const real = await followInsideWorkspace(provider, target, full);
  if (real === null) {
    // Check ancestors first so symlinks escaping /workspace are refused even when the child does not exist.
    for (let folder = posix.dirname(full); folder !== WORKSPACE_ROOT && folder !== "/"; folder = posix.dirname(folder)) {
      const ancestor = await followInsideWorkspace(provider, target, folder);
      if (ancestor !== null) break;
      const ancestorStat = await provider.files.stat(target, folder).catch(ignoreMissing);
      if (ancestorStat?.type === "link") {
        throw new HumError(
          "refused",
          `Parent of '${clean}' is a broken symlink.`,
          "Remove the broken symlink or point it inside /workspace.",
        );
      }
    }
    // Check if there is a dangling symlink at this path so we refuse escapes rather than say not_found.
    const stat = await provider.files.stat(target, full).catch(ignoreMissing);
    if (stat?.type === "link") {
      throw new HumError(
        "refused",
        `Path '${clean}' is a broken symlink.`,
        "Remove the broken symlink or point it to a file inside /workspace.",
      );
    }
    throw new HumError(
      "not_found",
      `Path '${clean || "."}' does not exist in /workspace.`,
      "List available files with room.list() or write the file first with room.write().",
    );
  }
  return real;
}

/** Resolves a target path for writing under `/workspace`, verifying all existing ancestors stay inside `/workspace`. */
export async function resolveWritableWorkspacePath(
  provider: ComputerProvider,
  target: Target,
  relPath: string,
): Promise<string> {
  const clean = normalizeWorkspacePath(relPath, { allowEmpty: false });
  const full = toAbsoluteWorkspacePath(clean);
  const there = await followInsideWorkspace(provider, target, full);
  if (there !== null) return there;
  if (await provider.files.stat(target, full).catch(ignoreMissing)) {
    throw new HumError(
      "refused",
      `Path '${clean}' is a broken symlink.`,
      "Remove the broken symlink before writing to this path.",
    );
  }
  const rest = [posix.basename(full)];
  for (let folder = posix.dirname(full); ; folder = posix.dirname(folder)) {
    const real = await followInsideWorkspace(provider, target, folder);
    if (real !== null) {
      const entry: FileEntry | null = await provider.files.stat(target, real);
      if (entry?.type !== "folder") {
        throw new HumError(
          "refused",
          `Cannot create '${clean}': '${folder}' is not a directory.`,
          "Choose a path whose parent directories are folders, not files.",
        );
      }
      return posix.join(real, ...rest);
    }
    if (await provider.files.stat(target, folder).catch(ignoreMissing)) {
      throw new HumError(
        "refused",
        `Parent directory of '${clean}' is a broken symlink.`,
        "Remove the broken symlink before writing to this path.",
      );
    }
    if (folder === WORKSPACE_ROOT || folder === "/") {
      throw new HumError(
        "unreachable",
        "Workspace directory /workspace is missing.",
        "Ensure the room is running and its workspace disk is attached.",
      );
    }
    rest.unshift(posix.basename(folder));
  }
}
