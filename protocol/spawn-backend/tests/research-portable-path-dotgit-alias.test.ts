import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- untyped ESM helper module
import { ResearchGitHandoff } from "../src/core/research-git-handoff.mjs";
import * as wire from "../src/core/research-exchange.mjs";

const sha256 = (text: string) =>
  "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
const digest = sha256("fixture");
// NTFS reaches the ".git" directory through spellings the retained grammar
// does not name: the 8.3 short name "GIT~1" (the alias git's
// core.protectNTFS blocks) and ".gıt", since NTFS upcases dotless ı
// (U+0131) to I. A fresh portable path carrying one of those segments is
// accepted today, then materializes inside .git on a Windows receiving
// filesystem, defeating the ".git" segment refusal.
const DOTGIT_ALIASES = [
  "GIT~1/config",
  "git~1/hooks/pre-commit",
  "Git~1/config",
  "dir/GIT~1/config",
  "GIT~1",
  "a/git~1/b.txt",
  "gıt~1/config",
  ".gıt/config",
  ".GıT/config",
  "dir/.gıt/hooks/x",
];
const NEAR_MISS = [
  "git~1.txt",
  "git~12",
  "git~1x",
  "agit~1",
  "git~1-notes.txt",
  ".gitignore",
  "notes/git~1.txt",
  "git~10/config",
  "git~2/config",
  ".gita/config",
  "git~1.txt/config",
  "mygit~1/x",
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

describe("portable selected paths refuse NTFS spellings of .git", () => {
  it("rejects GIT~1 and dotless-ı .git segments on fresh envelope admission", () => {
    for (const path of DOTGIT_ALIASES) {
      expect(() => wire.parseEnvelope(envelope([path])), path).toThrow("RESEARCH_INVALID");
    }
  });

  it("still accepts near-miss names that do not name .git on NTFS", () => {
    for (const path of NEAR_MISS) {
      expect(() => wire.parseEnvelope(envelope([path])), path).not.toThrow();
    }
  });

  it("still reads a stored envelope with a GIT~1 segment under the retained grammar", () => {
    expect(() => wire.parseRetainedEnvelope(envelope(["GIT~1/config"]))).not.toThrow();
    expect(() => wire.parseRetainedEnvelope(envelope([".gıt/config"]))).not.toThrow();
  });

  it("rejects a GIT~1 segment at fresh Git handoff capture selection", async () => {
    const selection = {
      ref: "sel-1",
      epoch: 1,
      state: "active",
      assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
      candidate_sha256: digest,
      author: { owner_id: "owner-a", project_id: "proj-a", room_id: "room-a" },
      recipient: { owner_id: "owner-b", project_id: "proj-b", room_id: "room-b" },
      source: gitSource(["GIT~1/config"]),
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
