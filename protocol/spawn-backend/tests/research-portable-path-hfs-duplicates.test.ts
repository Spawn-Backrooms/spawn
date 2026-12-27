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
// core.protectHFS), so two selected paths differing only by one of those
// code points are one file on an HFS+ receiving filesystem. The portable
// duplicate key folded case and canonical equivalence only, so such a pair
// was admitted fresh as two files and materializes as one on HFS+.
const COLLIDING_PAIRS: [string, string][] = [
  ["a\u200cb.txt", "ab.txt"],
  ["\u200cnotes.txt", "notes.txt"],
  ["notes\u200c.txt", "notes.txt"],
  ["notes.t\u200cxt", "notes.txt"],
  ["dir/a\u202eb.txt", "dir/ab.txt"],
  ["a\ufeffb.txt", "ab.txt"],
  ["A\u200cB.txt", "ab.txt"],
  ["a\u200d\u206fb.txt", "ab.txt"],
  ["x/\u200cnotes.txt", "x/notes.txt"],
];
// U+200B is outside the HFS+ ignorable set, so a single name carrying it stays
// allowed (Thai, Lao, Khmer, Burmese), while portablePaths.key drops it so a
// pair differing only by U+200B is refused as a duplicate. U+00AD is not
// dropped, and a different letter stays a different name.
const ZERO_WIDTH_DUPLICATE_PAIRS: [string, string][] = [
  ["a\u200bb.txt", "ab.txt"],
  ["a\u200cb.txt", "a\u200bb.txt"],
];
const NEAR_MISS_PAIRS: [string, string][] = [
  ["a\u00adb.txt", "ab.txt"],
  ["a\u200cb.txt", "acb.txt"],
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

describe("portable selected paths refuse HFS+ ignorable collisions", () => {
  it("rejects HFS+ ignorable spelling pairs on fresh envelope admission", () => {
    for (const pair of COLLIDING_PAIRS) {
      expect(pair[0]).not.toBe(pair[1]);
      expect(() => wire.parseEnvelope(envelope(pair)), pair.join(" / ")).toThrow(
        "RESEARCH_INVALID",
      );
    }
  });

  it("still accepts near-miss pairs and a single ignorable spelling", () => {
    for (const pair of NEAR_MISS_PAIRS) {
      expect(() => wire.parseEnvelope(envelope(pair)), pair.join(" / ")).not.toThrow();
    }
    expect(() => wire.parseEnvelope(envelope(["a\u200cb.txt"]))).not.toThrow();
  });

  it("refuses pairs differing only by U+200B on fresh admission while keeping retained reads and single names working", () => {
    for (const pair of ZERO_WIDTH_DUPLICATE_PAIRS) {
      expect(() => wire.parseEnvelope(envelope(pair)), pair.join(" / ")).toThrow(
        "RESEARCH_INVALID",
      );
      expect(() => wire.parseRetainedEnvelope(envelope(pair)), pair.join(" / ")).not.toThrow();
    }
    expect(() => wire.parseEnvelope(envelope(["a\u200bb.txt"]))).not.toThrow();
  });

  it("still reads a stored envelope with an ignorable pair under the retained grammar", () => {
    expect(() =>
      wire.parseRetainedEnvelope(envelope(["a\u200cb.txt", "ab.txt"])),
    ).not.toThrow();
  });

  it("rejects an HFS+ ignorable pair at fresh Git handoff capture selection", async () => {
    await expect(captureWith(["a\u200cb.txt", "ab.txt"])).rejects.toThrow(
      "RESEARCH_GIT_SOURCE",
    );
  });
});

function captureWith(paths: string[]) {
  const selection = {
    ref: "sel-1",
    epoch: 1,
    state: "active",
    assignment: { agenda_id: "ag-1", question_id: "q-1", assignment_id: "as-1" },
    candidate_sha256: digest,
    author: { owner_id: "owner-a", project_id: "proj-a", room_id: "room-a" },
    recipient: { owner_id: "owner-b", project_id: "proj-b", room_id: "room-b" },
    source: gitSource(paths),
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
  return handoff.capture("sel-1", 1, {});
}
