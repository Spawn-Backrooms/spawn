import { describe, expect, it } from "vitest";
import { contentWorkflowEvaluation, storedContentWorkflowEvaluation } from "../../src/api/contentWorkflowSchemas";
const HASH = `sha256:${"a".repeat(64)}`;
const make = (owner_id: string) => ({
  evaluation_id: "eval_1", workflow_id: "wf_1", room_id: "room_1", run_id: "run_1",
  run_revision: 1, definition_hash: HASH, rubric_version: "content-quality-v1" as const,
  scores: { brief_adherence: 4, visual_quality: 4, continuity: 3, technical_delivery: 4, reusability: 3 },
  notes: "Clear framing", result: "manual_pass" as const,
  reviewer: { kind: "owner" as const, owner_id },
  evidence_class: "server_recorded_run_with_manual_review" as const,
  source: { run_id: "run_1", pipeline_id: "pipe_1", run_revision: 1, review_id: "rev_1",
    review_hash: HASH, run_updated_at: "2026-12-12T00:00:00.000Z",
    outputs: [{ node_id: "node_1", kind: "browser_reported_local" as const, sha256: HASH }] },
  created_at: "2026-12-12T00:00:00.000Z",
});
describe("evaluation reviewer owner_id lone combining marks", () => {
  it("refuses a fresh reviewer owner_id of only lone marks", () => {
    for (const v of ["\u0301", "\u20d0", "\u0301\u20d0"])
      expect(contentWorkflowEvaluation.safeParse(make(v)).success).toBe(false);
  });
  it("keeps marks on a visible base, spacing marks, and stored reads", () => {
    for (const v of ["Cafe\u0301-owner", "\u0903", "owner_1"])
      expect(contentWorkflowEvaluation.safeParse(make(v)).success).toBe(true);
    expect(storedContentWorkflowEvaluation.safeParse(make("\u0301")).success).toBe(true);
  });
});
