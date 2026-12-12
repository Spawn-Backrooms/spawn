import { describe, expect, it } from "vitest";
import {
  contentWorkflowEvaluateCommand,
  contentWorkflowEvaluation,
  storedContentWorkflowEvaluation,
} from "../../../src/api/contentWorkflowSchemas";

const HASH = `sha256:${"a".repeat(64)}`;

const BASE_SCORES = {
  brief_adherence: 4,
  visual_quality: 4,
  continuity: 3,
  technical_delivery: 4,
  reusability: 3,
};

function makeEvaluateCommand(notes: string) {
  return {
    workflow_id: "wf_1",
    creator_run_id: "run_1",
    expected_run_revision: 1,
    expected_room_revision: 1,
    rubric_version: "content-quality-v1" as const,
    scores: BASE_SCORES,
    notes,
  };
}

function makeEvaluation(notes: string) {
  return {
    evaluation_id: "eval_1",
    workflow_id: "wf_1",
    room_id: "room_1",
    run_id: "run_1",
    run_revision: 1,
    definition_hash: HASH,
    rubric_version: "content-quality-v1" as const,
    scores: BASE_SCORES,
    notes,
    result: "manual_pass" as const,
    reviewer: { kind: "owner" as const, owner_id: "owner_1" },
    evidence_class: "server_recorded_run_with_manual_review" as const,
    source: {
      run_id: "run_1",
      pipeline_id: "pipe_1",
      run_revision: 1,
      review_id: "rev_1",
      review_hash: HASH,
      run_updated_at: "2026-12-12T00:00:00.000Z",
      outputs: [
        {
          node_id: "node_1",
          kind: "browser_reported_local" as const,
          sha256: HASH,
        },
      ],
    },
    created_at: "2026-12-12T00:00:00.000Z",
  };
}

describe("contentWorkflow evaluation notes visible-text validation", () => {
  it("rejects blank-rendering-only notes on contentWorkflowEvaluateCommand and contentWorkflowEvaluation", () => {
    for (const blank of ["\u2800", "\u200b\u200c\u200d", "\u3164\u0085"]) {
      expect(
        contentWorkflowEvaluateCommand.safeParse(makeEvaluateCommand(blank)).success,
      ).toBe(false);
      expect(
        contentWorkflowEvaluation.safeParse(makeEvaluation(blank)).success,
      ).toBe(false);
    }
  });

  it("accepts visible notes including joiners and visible Hangul jamo U+11FF", () => {
    for (const visible of ["Clear framing\u200d and pacing", "\u11ff"]) {
      expect(
        contentWorkflowEvaluateCommand.safeParse(makeEvaluateCommand(visible)).success,
      ).toBe(true);
      expect(
        contentWorkflowEvaluation.safeParse(makeEvaluation(visible)).success,
      ).toBe(true);
    }
  });

  it("keeps storedContentWorkflowEvaluation compatible with historically stored blank-rendering notes", () => {
    const legacyNotes = "\u2800\u200b";
    const parsed = storedContentWorkflowEvaluation.parse(makeEvaluation(legacyNotes));
    expect(parsed.notes).toBe(legacyNotes);
  });
});
