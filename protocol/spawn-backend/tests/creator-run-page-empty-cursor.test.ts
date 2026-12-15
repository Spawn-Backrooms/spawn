import { describe, expect, it } from "vitest";
import { creatorRunPage } from "../../src/api/creatorPipelineSchemas";

const digest = `sha256:${"a".repeat(64)}`;
const blanks = ["", "  ", "\u200b", "\u2800", "\u0085", "\u0007", "\uFFF9", "\u{13430}"];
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
const baseDraft = {
  pipeline_id: "pipe_1",
  room_id: "room_1",
  revision: 1,
  definition_hash: digest,
  definition,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const baseRun = {
  run_id: "run_1",
  pipeline_id: "pipe_1",
  room_id: "room_1",
  revision: 1,
  review: {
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
          resolution: "720p",
          aspect_ratio: "16:9",
          generate_audio: false,
        },
        upper_bound_micro_usd: "1000",
        input_artifact_ids: [],
      },
    ],
  },
  shared_budget_id: null,
  state: "running" as const,
  nodes: [{ node_id: "gen_1", state: "waiting" as const }],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};


describe("creatorRunPage cursor requires a non-empty page", () => {
  it("rejects an empty page that still carries a next_cursor", () => {
    // The history producer only emits a cursor when it found more rows
    // than the page limit, so the page it returns is never empty: an
    // empty page with a cursor is an impossible pagination state that
    // would send a reader paging past the end of the history.
    const parsed = creatorRunPage.safeParse({
      runs: [],
      next_cursor: "42:binding",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["next_cursor"],
            message: "creatorRunPage.next_cursor requires a non-empty runs page",
          }),
        ]),
      );
    }
  });

  it("accepts an empty final page and a non-empty page with a cursor", () => {
    expect(creatorRunPage.safeParse({ runs: [], next_cursor: null }).success).toBe(true);
    expect(
      creatorRunPage.safeParse({ runs: [baseRun], next_cursor: "42:binding" }).success,
    ).toBe(true);
    expect(
      creatorRunPage.safeParse({ runs: [baseRun], next_cursor: null }).success,
    ).toBe(true);
  });
});
