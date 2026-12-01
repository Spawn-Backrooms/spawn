import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ContentWorkflowRecords } from "../../src/core/content-workflow-records";
import { hash } from "../../src/common";
import type {
  ContentWorkflowEntry,
  ContentWorkflowEvaluation,
} from "../../src/api/contentWorkflowSchemas";

const DIGEST = "sha256:" + "a".repeat(64);
const definition = {
  version: 1,
  name: "t",
  preset_id: null,
  sources: [],
  nodes: [
    {
      node_id: "n1",
      kind: "generate_video",
      prompt: "x",
      recipe_id: null,
      role_id: null,
      reference_artifact_id: null,
    },
  ],
} as const;
const source = {
  run_id: "run1",
  pipeline_id: "pipe1",
  run_revision: 1,
  review_id: "rev1",
  review_hash: DIGEST,
  run_updated_at: "2026-12-01T00:00:00.000Z",
  outputs: [
    { node_id: "n1", kind: "generated_artifacts", artifact_ids: ["a1"] },
  ],
};

function entry(): ContentWorkflowEntry {
  return {
    record_version: 1,
    workflow_id: "wf1",
    room_id: "room1",
    name: "wf",
    summary: "s",
    tags: [],
    definition: definition as unknown as ContentWorkflowEntry["definition"],
    definition_hash: hash(definition),
    source: source as unknown as ContentWorkflowEntry["source"],
    created_at: "2026-12-01T00:00:00.000Z",
  };
}

function evaluation(
  result: "manual_pass" | "needs_revision",
  scores: ContentWorkflowEvaluation["scores"],
): ContentWorkflowEvaluation {
  return {
    evaluation_id: "ev1",
    workflow_id: "wf1",
    room_id: "room1",
    run_id: "run1",
    run_revision: 1,
    definition_hash: hash(definition),
    rubric_version: "content-quality-v1",
    scores,
    notes: "reviewer judgement outside the rubric",
    result,
    reviewer: { kind: "owner", owner_id: "owner1" },
    evidence_class: "server_recorded_run_with_manual_review",
    source: source as unknown as ContentWorkflowEvaluation["source"],
    created_at: "2026-12-01T00:00:00.000Z",
  };
}

const ALL_FOUR = {
  brief_adherence: 4,
  visual_quality: 4,
  continuity: 4,
  technical_delivery: 4,
  reusability: 4,
};

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "content-workflow-records-"));
  const db = new DatabaseSync(join(dir, "store.sqlite"));
  const sql = {
    exec: (query: string, ...params: unknown[]) =>
      db.prepare(query).all(...params),
  };
  const records = new ContentWorkflowRecords(sql as never, {
    owner_id: "owner1",
    project_id: "proj1",
  });
  return {
    records,
    cleanup() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("ContentWorkflowRecords evaluation result", () => {
  it("reads back a needs_revision evaluation whose scores all pass", () => {
    const f = fixture();
    try {
      f.records.add(entry());
      f.records.addEvaluation(evaluation("needs_revision", ALL_FOUR));
      const read = f.records.evaluations("room1", "wf1");
      expect(read).toHaveLength(1);
      expect(read[0].result).toBe("needs_revision");
    } finally {
      f.cleanup();
    }
  });

  it("still reads back manual_pass with passing scores", () => {
    const f = fixture();
    try {
      f.records.add(entry());
      f.records.addEvaluation(evaluation("manual_pass", ALL_FOUR));
      expect(f.records.evaluations("room1", "wf1")[0].result).toBe(
        "manual_pass",
      );
    } finally {
      f.cleanup();
    }
  });

  it("still reads back needs_revision with a failing score", () => {
    const f = fixture();
    try {
      f.records.add(entry());
      f.records.addEvaluation(
        evaluation("needs_revision", { ...ALL_FOUR, continuity: 2 }),
      );
      expect(f.records.evaluations("room1", "wf1")[0].result).toBe(
        "needs_revision",
      );
    } finally {
      f.cleanup();
    }
  });
});
