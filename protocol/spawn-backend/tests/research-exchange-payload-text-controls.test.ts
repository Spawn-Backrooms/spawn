import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as api from "../src/core/research-exchange.mjs";

const sha = (text: string) =>
  `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

// A payload reason/text is the human-readable message the other room reads.
// The visible-text gate only requires visible text to remain after stripping
// blank-rendering characters, so Cc controls other than tab/newline/CR (NUL,
// ESC, BEL, DEL, the C1 range) rode along inside otherwise-visible prose,
// carrying terminal escapes into whatever renders or logs the message: the
// Cc half of conversation-negotiation's FORBIDDEN_TEXT_CHARS. Unicode
// noncharacters passed too, even alone, since they are neither
// default-ignorable nor marks and so survived the strip while rendering as
// nothing; mods/check.mjs refuses them by the same property.
const FORBIDDEN = [
  "capacity\u0000gone",
  "\u001b[31mdeclined\u001b[0m",
  "done\u0007",
  "done\u007f",
  "done\u009b31m",
  "line\u000bbreak",
  "line\u000cbreak",
  "\uFFFE",
  "\uFDD0",
  "\u{1FFFE}",
  "\u{10FFFF}",
  "ok\uFFFFdone",
];

function envelopeWith(payload: unknown) {
  const digest = sha("fixture");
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
      agent_ref: "agent_private_a",
    },
    message_id: "t_2",
    thread_id: "t",
    sequence: 2,
    reply_to: "t_1",
    original_key: "t_2",
    grant: { ref: "grant_private_a_main", epoch: 1 },
    disclosure: {
      decision_ref: "decision_t_2",
      policy_sha256: digest,
      purpose: "research",
      recipient: { room_ref: "main", project_ref: "project_main" },
    },
    expires_at_ms: 1000,
    payload,
    payload_sha256: sha(api.canonicalJson(payload)),
  };
}

describe("research exchange payload text controls", () => {
  it.each(["accept", "decline", "cancel", "withdraw"])(
    "refuses a %s whose reason carries controls or noncharacters",
    (kind) => {
      for (const reason of FORBIDDEN) {
        expect(() => api.parseEnvelope(envelopeWith({ kind, reason }))).toThrow(
          "RESEARCH_INVALID",
        );
      }
    },
  );

  it.each(["clarify", "progress"])(
    "refuses a %s whose text carries controls or noncharacters",
    (kind) => {
      for (const text of FORBIDDEN) {
        expect(() => api.parseEnvelope(envelopeWith({ kind, text }))).toThrow(
          "RESEARCH_INVALID",
        );
      }
    },
  );

  it("still accepts prose with tab, newline, CR, joiners or marks", () => {
    for (const text of [
      "line one\r\n\tline two",
      "No\u200B capacity",
      "e\u0301",
      "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}",
    ]) {
      expect(
        api.parseEnvelope(envelopeWith({ kind: "decline", reason: text }))
          .payload,
      ).toEqual({ kind: "decline", reason: text });
      expect(
        api.parseEnvelope(envelopeWith({ kind: "clarify", text })).payload,
      ).toEqual({ kind: "clarify", text });
    }
  });

  it("still admits a retained envelope under the previous grammar", () => {
    // Retained reads keep the previous grammar: a stored original whose
    // reason carries a control stays readable instead of being stranded by
    // the fresh-admission rule.
    expect(
      api.parseRetainedEnvelope(
        envelopeWith({ kind: "decline", reason: "capacity\u0000gone" }),
      ).payload,
    ).toEqual({ kind: "decline", reason: "capacity\u0000gone" });
  });
});
