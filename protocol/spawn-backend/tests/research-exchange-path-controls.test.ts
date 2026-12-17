import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as api from "../src/core/research-exchange.mjs";

const sha = (text: string) =>
  `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

// Fresh admission already refuses case/NFC-colliding selected paths, but a
// bidi/format/C1 character still let a selected file masquerade as another
// name (extension spoofing, visually identical duplicates) on the receiving
// filesystem. Retained reads keep the old grammar.
const SPOOFING = [
  "notes/evil\u202Etxt.exe", // bidi override
  "notes/a\u202Ab.txt", // bidi embedding
  "notes/a\u2066b.txt", // bidi isolate
  "notes/a\u061Cb.txt", // arabic letter mark
  "notes/a\u200Eb.txt", // left-to-right mark
  "notes/a\u200Fb.txt", // right-to-left mark
  "notes/report\u200B.txt", // zero-width space
  "notes/\u2060report.txt", // word joiner
  "notes/\uFEFFreport.txt", // BOM
  "notes/a\u2028b.txt", // line separator
  "notes/a\u2029b.txt", // paragraph separator
  "notes/a\u0085b.txt", // C1 control (NEL)
  "notes/a\u009Fb.txt", // C1 control
  "notes/report\u034F.txt", // combining grapheme joiner
  "notes/report\u{E0041}.txt", // tag character
  "notes/report\u00AD.txt", // soft hyphen
  "notes/report\uFE0F.txt", // variation selector
  "notes/report\u115F.txt", // Hangul filler
  "notes/report\u2800.txt", // Braille blank
  "notes/report\u{13430}.txt", // Egyptian format control
  "notes/report\u{1BCA0}.txt", // shorthand format control
  "notes/report\u{1D173}.txt", // musical format control
  "notes/report\u17B4.txt", // Khmer inherent aq
  "notes/report\u180B.txt", // Mongolian free variation selector
  "notes/report\u3164.txt", // Hangul filler (compatibility)
  "notes/report\uFFA0.txt", // halfwidth Hangul filler
  "notes/report\uFFF9.txt", // interlinear annotation anchor
  "notes/report\u{E0100}.txt", // variation selector supplement
];

function envelopeWithPaths(paths: string[]) {
  const digest = sha("fixture");
  const git = "b".repeat(40);
  const payload = {
    kind: "candidate",
    candidate: {
      candidate_id: "cand-1",
      revision: 1,
      parent_sha256: null,
      statement_sha256: digest,
      producer_ref: "producer-1",
      source: {
        kind: "git",
        repo_ref: "repo-1",
        base: git,
        commit: git,
        tree: git,
        files: paths.map((path) => ({
          path,
          sha256: digest,
          size_bytes: 10,
        })),
      },
      checker_policy_sha256: digest,
      supporting_evidence: [],
    },
  };
  return {
    version: api.VERSION,
    assignment: {
      agenda_id: "agenda",
      question_id: "question",
      assignment_id: "assignment",
    },
    source: { room_ref: "private_a", project_ref: "project_a" },
    target: { room_ref: "main", project_ref: "project_main" },
    actor: {
      principal_ref: "owner_project_a",
      installation_ref: null,
      agent_ref: null,
    },
    message_id: "t_2",
    thread_id: "t",
    sequence: 2,
    reply_to: "t_1",
    original_key: "t_2",
    grant: { ref: "grant-1", epoch: 1 },
    disclosure: {
      decision_ref: "decision-1",
      policy_sha256: digest,
      purpose: "research",
      recipient: { room_ref: "main", project_ref: "project_main" },
    },
    expires_at_ms: 4102444800000,
    payload,
    payload_sha256: sha(api.canonicalJson(payload)),
  };
}

describe("research exchange selected path controls", () => {
  it("refuses bidi/format/C1 characters in fresh selected paths", () => {
    for (const path of SPOOFING) {
      expect(() => api.parseEnvelope(envelopeWithPaths([path]))).toThrow(
        "RESEARCH_INVALID",
      );
    }
    // A zero-width twin of a plain selected file is a visual duplicate.
    expect(() =>
      api.parseEnvelope(
        envelopeWithPaths(["report.txt", "report\u200B.txt"]),
      ),
    ).toThrow("RESEARCH_INVALID");
    // Same for a grapheme-joiner twin (review finding on this PR).
    expect(() =>
      api.parseEnvelope(
        envelopeWithPaths(["report.txt", "report\u034F.txt"]),
      ),
    ).toThrow("RESEARCH_INVALID");
  });

  it("keeps retained reads and ordinary fresh names working", () => {
    for (const path of SPOOFING) {
      expect(
        api.parseRetainedEnvelope(envelopeWithPaths([path])).payload,
      ).toBeTruthy();
    }
    for (const path of [
      "notes/report.txt",
      "notes/family-\u{1F468}\u200D\u{1F469}.txt", // ZWJ emoji
      "notes/\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645.txt", // ZWNJ shaping
    ]) {
      expect(api.parseEnvelope(envelopeWithPaths([path])).payload).toBeTruthy();
    }
  });
});
