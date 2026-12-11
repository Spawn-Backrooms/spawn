import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { hash, type SqlLike } from "../../src/common";
import { ContentWorkflowRecords } from "../../src/core/content-workflow-records";
import { creatorBytesDigest } from "../../src/core/creator-media-policy";
import { creatorDefinition } from "../../../src/api/creatorPipelineSchemas";
import {
  contentWorkflowEntry,
  contentWorkflowEvaluation,
} from "../../../src/api/contentWorkflowSchemas";

const scope = { owner_id: "fixture-owner", project_id: "fixture-project" };
const room = "fixture-room", now = 1_800_000_000_000;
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
  return new ContentWorkflowRecords(sql, scope);
}
function library() {
  const sourceBytes = new TextEncoder().encode("synthetic permitted source");
  const definition = creatorDefinition.parse({ version: 1, name: "Fixture crop", preset_id: null,
    sources: [{ source_id: "source", name: "Synthetic source", fingerprint: creatorBytesDigest(sourceBytes), bytes: sourceBytes.length, duration_ms: 1000, mime_type: "video/mp4" }],
    nodes: [{ node_id: "node", kind: "render_clip", source: { kind: "local", source_id: "source" }, in_ms: 0, out_ms: 1000, aspect: "9:16", crop: { x: 0, y: 0, width: 1, height: 1 }, captions: [], audio: "muted" }] });
  const source = { run_id: "run", pipeline_id: "pipeline", run_revision: 1, review_id: "review", review_hash: hash("fixture review"),
    run_updated_at: new Date(now).toISOString(), outputs: [{ node_id: "node", kind: "browser_reported_local", sha256: hash("synthetic held output") }] };
  const entry = contentWorkflowEntry.parse({ record_version: 1, workflow_id: "procedure", room_id: room, name: "Fixture procedure", summary: "Synthetic local assessment", tags: ["promo"], definition, definition_hash: hash(definition), source, created_at: new Date(now).toISOString() });
  const evaluation = contentWorkflowEvaluation.parse({ evaluation_id: "evaluation", workflow_id: "procedure", room_id: room,
    run_id: "run", run_revision: 1, definition_hash: entry.definition_hash, rubric_version: "content-quality-v1",
    scores: { brief_adherence: 3, visual_quality: 3, continuity: 3, technical_delivery: 3, reusability: 3 }, notes: "Synthetic manual review",
    result: "manual_pass", reviewer: { kind: "owner", owner_id: scope.owner_id }, evidence_class: "server_recorded_run_with_manual_review", source, created_at: entry.created_at });
  return { entry, evaluation };
}

describe("ContentWorkflowRecords canonical replay", () => {
  it("stores a schema-valid padded workflow canonically so both forms replay", () => {
    const knowledge = store(), { entry } = library();
    const padded = { ...entry, name: "  Fixture procedure  ", summary: " Synthetic local assessment ", tags: [" promo "] };
    knowledge.add(padded);
    expect(knowledge.get(room, "procedure")).toEqual(entry);
    expect(() => knowledge.add(structuredClone(padded))).not.toThrow();
    expect(() => knowledge.add(knowledge.get(room, "procedure"))).not.toThrow();
    expect(knowledge.list(room)).toEqual([entry]);
  });

  it("stores a schema-valid padded evaluation canonically so both forms replay", () => {
    const knowledge = store(), { entry, evaluation } = library();
    knowledge.add(entry);
    const padded = { ...evaluation, notes: " Synthetic manual review ",
      reviewer: { kind: "owner" as const, owner_id: ` ${scope.owner_id} ` } };
    knowledge.addEvaluation(padded);
    expect(knowledge.evaluations(room, "procedure")).toEqual([evaluation]);
    expect(() => knowledge.addEvaluation(structuredClone(padded))).not.toThrow();
    expect(() => knowledge.addEvaluation(knowledge.evaluations(room, "procedure")[0]!)).not.toThrow();
    expect(knowledge.evaluations(room, "procedure")).toEqual([evaluation]);
  });
});
