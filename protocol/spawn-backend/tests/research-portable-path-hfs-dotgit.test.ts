import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- untyped ESM helper module
import { ResearchGitHandoff } from "../src/core/research-git-handoff.mjs";
import * as wire from "../src/core/research-exchange.mjs";

const sha256 = (text: string) =>
  "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
const digest = sha256("fixture");
// HFS+ filename comparison ignores U+200C-200F, U+202A-202E, U+206A-206F and
// U+FEFF completely (the set git's is_hfs_dotgit skips under
// core.protectHFS), so a segment carrying one of those code points inside
// ".git" names the ".git" directory on an HFS+ receiving filesystem while
// retainedPath's exact ".git" comparison admits it. A fresh portable path
// carrying one of those segments is accepted today, then materializes
// inside .git on HFS+, defeating the ".git" segment refusal.
const HFS_DOTGIT = [
  ".g\u200cit/config",
  ".g\u200cit/hooks/pre-commit",
  "\u200c.git/config",
  ".git\u200c/config",
  ".G\u200cIT/config",
  "dir/.g\u200cit/hooks/x",
  ".gi\u202et/config",
  ".\u200dgit/config",
  ".g\ufeffit/config",
  ".g\u206fit",
];
const NEAR_MISS = [
  ".g\u00adit/config",
  ".g\u200citx/config",
  "git\u200c/config",
  ".gita/config",
  ".gitignore",
  ".g\u200cıt/config",
  "notes.txt",
];
// U+200B is outside the HFS+ ignorable set, but freshPath now refuses it
// directly to prevent visually identical filenames; retained reads keep it.
const REFUSED_ZERO_WIDTH = [
  ".g\u200bit/config",
  ".g\u200bit.txt",
];

function gitSource(paths: string[]) {
  return {
    kind: "git",
    repo_ref: "repo-1",
    base: "1".repeat(40),
    commit: "2".repeat(40),
    tree: "3".repeat(40),
    files: paths.map((path) => ({ path, sha256: digest, size_bytes: 1 })),
  };
}

function envelope(paths: string[]) {
  const payload = {
    kind: "request",
    purpose: "research",
    question_sha256: digest,
    input: gitSource(paths),
    capability: null,
    budget: {
      mode: "external_self",
      payer_ref: "owner-a",
      cap_micro_usd: null,
      authorization_ref: null,
    },
    parent_thread: null,
  };
  return {
    version: wire.VERSION,
    assignment: { agenda_id: "agenda", question_id: "question", assignment_id: "assignment" },
    source: { room_ref: "room-a", project_ref: "project-a" },
    target: { room_ref: "room-b", project_ref: "project-b" },
    actor: { principal_ref: "owner-a", installation_ref: null, agent_ref: "agent-a" },
    message_id: "msg-1",
    thread_id: "thread-1",
    reply_to: null,
    sequence: 1,
    original_key: "orig-1",
    grant: { ref: "grant-1", epoch: 1 },
    disclosure: {
      decision_ref: "decision-1",
      policy_sha256: digest,
      purpose: "research",
      recipient: { room_ref: "room-b", project_ref: "project-b" },
    },
    expires_at_ms: 1000,
    payload,
    payload_sha256: sha256(wire.canonicalJson(payload)),
  };
}

describe("portable selected paths refuse HFS+ ignorable spellings of .git", () => {
  it("rejects ignorable-carrying .git segments on fresh envelope admission", () => {
    for (const path of HFS_DOTGIT) {
      expect(() => wire.parseEnvelope(envelope([path])), path).toThrow("RESEARCH_INVALID");
    }
  });

  it("still accepts near-miss names that do not read as .git on HFS+", () => {
    expect(() => wire.parseEnvelope(envelope(NEAR_MISS))).not.toThrow();
  });

  it("refuses U+200B near-miss names on fresh admission while keeping retained reads working", () => {
    for (const path of REFUSED_ZERO_WIDTH) {
      expect(() => wire.parseEnvelope(envelope([path])), path).toThrow("RESEARCH_INVALID");
      expect(() => wire.parseRetainedEnvelope(envelope([path])), path).not.toThrow();
    }
  });

  it("still reads a stored envelope with an ignorable .git segment under the retained grammar", () => {
    expect(() =>
      wire.parseRetainedEnvelope(envelope([".g\u200cit/config"])),
    ).not.toThrow();
  });

  it("rejects an ignorable .git segment at fresh Git handoff capture selection", async () => {
    const selection = {
      ref: "sel-1",
      epoch: 1,
      state: "active",
      assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
      candidate_sha256: digest,
      author: { owner_id: "owner-a", project_id: "proj-a", room_id: "room-a" },
      recipient: { owner_id: "owner-b", project_id: "proj-b", room_id: "room-b" },
      source: gitSource([".g\u200cit/hooks/pre-commit"]),
      policy_sha256: digest,
      expires_at_ms: 50_000,
      retain_until_ms: 50_000,
    };
    const handoff = new ResearchGitHandoff({
      wire,
      hashCanonical: sha256,
      hashBytes: () => digest,
      resolveSelection: () => selection,
      resolveRead: () => null,
      readRevision: async () => {
        throw new Error("reader must not run for a refused selection");
      },
      retained: { get: async () => null, putIfAbsent: async () => {} },
      now: () => 10,
    });
    await expect(handoff.capture("sel-1", 1, {})).rejects.toThrow("RESEARCH_GIT_SOURCE");
  });
});
