import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { hash, type SqlLike } from "../../src/common";
import { ContentWorkflowRecords } from "../../src/core/content-workflow-records";

// The same fixture workflow/evaluation as content-workflow-stored-tags.test.ts,
// stored with a padded summary and a padded reviewer owner_id. The store keeps
// the snapshot byte for byte, so the stored readers must too: a read that
// trims either field changes the record's hash and its replay conflicts.
const scope = { owner_id: "fixture-owner", project_id: "fixture-project" };
const room = "fixture-room";
const workflow = {
  record_version: 1, workflow_id: "tagged", room_id: room, name: "Fixture procedure",
  summary: "  Synthetic local assessment  ", tags: ["promo", "launch"],
  definition: { version: 1, name: "Fixture crop", preset_id: null, sources: [{ source_id: "source", name: "Synthetic source", fingerprint: "307ba2327dc3a163ca274a1a10dfb8eac505c20befabe1303222ce9e3966d4bd", bytes: 26, duration_ms: 1000, mime_type: "video/mp4" }], nodes: [{ node_id: "node", kind: "render_clip", source: { kind: "local", source_id: "source" }, in_ms: 0, out_ms: 1000, aspect: "9:16", crop: { x: 0, y: 0, width: 1, height: 1 }, captions: [], audio: "muted" }] },
  definition_hash: "sha256:6f955bccbd54290d4bf629329c3d6d8c88f7767a00787d7ad28d7f97911d37e8",
  source: { run_id: "run", pipeline_id: "pipeline", run_revision: 1, review_id: "review", review_hash: "sha256:8b6bd479b4f7d5550e607760f1b9c7c548604846e943dec4a62f4ad9f9cab344", run_updated_at: "2027-01-15T08:00:00.000Z", outputs: [{ node_id: "node", kind: "browser_reported_local", sha256: "sha256:d3bcb8f366f27a6b89e059b6ee4ae208f4e5a69a5ab0ba9359ff7fa3067cd2e6" }] },
  created_at: "2027-01-15T08:00:00.000Z",
};
const evaluation = {
  evaluation_id: "padded-evaluation", workflow_id: "tagged", room_id: room, run_id: "run", run_revision: 1,
  definition_hash: workflow.definition_hash, rubric_version: "content-quality-v1",
  scores: { brief_adherence: 3, visual_quality: 3, continuity: 3, technical_delivery: 3, reusability: 3 },
  notes: "Synthetic manual review", result: "manual_pass",
  reviewer: { kind: "owner", owner_id: " fixture-owner " },
  evidence_class: "server_recorded_run_with_manual_review",
  source: workflow.source, created_at: workflow.created_at,
};

const dbs: DatabaseSync[] = [];
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });
function store() {
  const db = new DatabaseSync(":memory:");
  dbs.push(db);
  const sql: SqlLike = {
    exec<T>(query: string, ...args: unknown[]): T[] {
      const statement = db.prepare(query);
      if (/^\s*SELECT/i.test(query)) return statement.all(...args as SQLInputValue[]) as T[];
      statement.run(...args as SQLInputValue[]);
      return [];
    },
  };
  const knowledge = new ContentWorkflowRecords(sql, scope);
  const insert = db.prepare("INSERT INTO content_workflow_records(kind,id,owner,project,room,workflow,body,body_hash) VALUES(?,?,?,?,?,?,?,?)");
  insert.run("workflow", "tagged", scope.owner_id, scope.project_id, room, "tagged", JSON.stringify(workflow), hash(workflow));
  insert.run("evaluation", evaluation.evaluation_id, scope.owner_id, scope.project_id, room, "tagged", JSON.stringify(evaluation), hash(evaluation));
  return knowledge;
}

describe("ContentWorkflowRecords stored summary and reviewer owner", () => {
  it("keeps a padded stored summary byte for byte so the read entry replays", () => {
    const knowledge = store();
    const read = knowledge.get(room, "tagged");
    expect(read.summary).toBe("  Synthetic local assessment  ");
    expect(hash(read)).toBe(hash(workflow));
    expect(() => knowledge.add(read)).not.toThrow();
  });

  it("keeps a padded stored reviewer owner_id byte for byte so the read evaluation replays", () => {
    const knowledge = store();
    const [read] = knowledge.evaluations(room, "tagged");
    expect(read!.reviewer.owner_id).toBe(" fixture-owner ");
    expect(hash(read)).toBe(hash(evaluation));
    expect(() => knowledge.addEvaluation(read!)).not.toThrow();
  });
});
