import { describe, expect, it } from "vitest";
import { contentWorkflowEntry, contentWorkflowSaveCommand } from "../../src/api/contentWorkflowSchemas";

const digest = `sha256:${"a".repeat(64)}`;
const baseSave = {
  source_run_id: "run_1",
  expected_run_revision: 1,
  expected_room_revision: 1,
  name: "Launch flow",
  summary: "Short promo flow",
  tags: ["promo"],
};
const baseEntry = {
  record_version: 1 as const,
  workflow_id: "wf_1",
  room_id: "room_1",
  name: "Launch flow",
  summary: "Short promo flow",
  tags: ["promo"],
  definition: {
    version: 1 as const,
    name: "Launch flow",
    preset_id: null,
    sources: [],
    nodes: [
      {
        node_id: "gen_1",
        kind: "generate_video" as const,
        prompt: "Sunrise over skyline",
        recipe_id: null,
        role_id: null,
        reference_artifact_id: null,
      },
      {
        node_id: "clip_1",
        kind: "render_clip" as const,
        source: { kind: "node" as const, node_id: "gen_1" },
        in_ms: 0,
        out_ms: 5000,
        aspect: "16:9" as const,
        crop: { x: 0, y: 0, width: 1, height: 1 },
        captions: [],
        audio: "source" as const,
      },
    ],
  },
  definition_hash: digest,
  source: {
    run_id: "run_1",
    pipeline_id: "pipe_1",
    run_revision: 1,
    review_id: "rev_1",
    review_hash: digest,
    run_updated_at: "2026-12-01T00:00:00.000Z",
    outputs: [
      {
        node_id: "gen_1",
        kind: "generated_artifacts" as const,
        artifact_ids: ["art_1"],
      },
      {
        node_id: "clip_1",
        kind: "browser_reported_local" as const,
        sha256: digest,
      },
    ],
  },
  created_at: "2026-12-01T00:00:00.000Z",
};
describe("content workflow entry name/summary lone combining marks",()=>{
 it("refuses an entry name or a save/entry summary of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]){
   expect(contentWorkflowEntry.safeParse({...baseEntry,name:v}).success).toBe(false);
   expect(contentWorkflowEntry.safeParse({...baseEntry,summary:v}).success).toBe(false);
   expect(contentWorkflowSaveCommand.safeParse({...baseSave,summary:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base, spacing marks and empty summary",()=>{
  for(const v of ["Cafe\u0301 flow","\u0903","Launch flow"]){
   expect(contentWorkflowEntry.safeParse({...baseEntry,name:v,summary:v}).success).toBe(true);
   expect(contentWorkflowSaveCommand.safeParse({...baseSave,summary:v}).success).toBe(true);
  }
  expect(contentWorkflowEntry.safeParse({...baseEntry,summary:""}).success).toBe(true);
 });});
