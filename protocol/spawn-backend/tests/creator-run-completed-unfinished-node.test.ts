import { describe, expect, it } from "vitest";
import {
  creatorRun,
  creatorRunWrite,
} from "../../src/api/creatorPipelineSchemas";

const digest = `sha256:${"a".repeat(64)}`;
const definition = {
  version: 1 as const,
  name: "Creator flow",
  preset_id: null,
  sources: [],
  nodes: [
    {
      node_id: "gen_1",
      kind: "generate_video" as const,
      prompt: "A scenic sunrise",
      recipe_id: null,
      role_id: null,
      reference_artifact_id: null,
    },
  ],
};
const review = {
  review_id: "rev_1",
  review_hash: digest,
  pipeline_id: "pipe_1",
  room_id: "room_1",
  draft_revision: 1,
  definition_hash: digest,
  room_revision: 1,
  capability_hash: digest,
  authority_hash: digest,
  expires_at: 1_700_000_000_000,
  definition,
  total_micro_usd: "1000",
  generations: [
    {
      node_id: "gen_1",
      role_id: "role_1",
      request: {
        kind: "video" as const,
        prompt: "A scenic sunrise",
        model: "vendor/video-model",
        duration: 5,
        resolution: "720p" as const,
        aspect_ratio: "16:9" as const,
        generate_audio: false,
      },
      upper_bound_micro_usd: "1000",
      input_artifact_ids: [],
    },
  ],
};

const makeRun = (state: string, node: Record<string, unknown>) => ({
  run_id: "run_1",
  pipeline_id: "pipe_1",
  room_id: "room_1",
  revision: 1,
  review,
  shared_budget_id: null,
  state,
  nodes: [node],
  created_at: "2026-12-15T00:00:00Z",
  updated_at: "2026-12-15T00:00:00Z",
});

describe("completed creator run nodes are finished", () => {
  it("rejects a fresh completed run with an unfinished or failed node", () => {
    for (const node of [
      { node_id: "gen_1", state: "waiting" },
      { node_id: "gen_1", state: "creating", client_key: "key_1" },
      { node_id: "gen_1", state: "created", workflow_id: "wf_1" },
      { node_id: "gen_1", state: "running", workflow_id: "wf_1" },
      { node_id: "gen_1", state: "outcome_unknown", workflow_id: "wf_1" },
      { node_id: "gen_1", state: "failed", error: "provider failed" },
      { node_id: "gen_1", state: "cancelled" },
    ]) {
      const parsed = creatorRunWrite.safeParse(makeRun("completed", node));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["nodes", 0, "state"],
              message:
                "Completed creator run nodes must be completed or local_output",
            }),
          ]),
        );
      }
    }
  });

  it("keeps a retained completed run readable", () => {
    expect(
      creatorRun.safeParse(
        makeRun("completed", { node_id: "gen_1", state: "waiting" }),
      ).success,
    ).toBe(true);
  });

  it("accepts a completed run whose generation node completed", () => {
    expect(
      creatorRunWrite.safeParse(
        makeRun("completed", {
          node_id: "gen_1",
          state: "completed",
          workflow_id: "wf_1",
          artifact_ids: ["art_1"],
        }),
      ).success,
    ).toBe(true);
  });

  it("accepts a running run with a waiting node", () => {
    expect(
      creatorRunWrite.safeParse(
        makeRun("running", { node_id: "gen_1", state: "waiting" }),
      ).success,
    ).toBe(true);
  });
});
