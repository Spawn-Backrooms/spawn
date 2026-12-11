import { describe, expect, it } from "vitest";
import { creatorRun } from "../../src/api/creatorPipelineSchemas";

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
const run = {
  run_id: "run_1",
  pipeline_id: "pipe_1",
  room_id: "room_1",
  revision: 1,
  review,
  shared_budget_id: null,
  nodes: [],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const scheduled = { state: "ready" as const, next_attempt_at: 1_700_000_000_000 };

describe("creatorRun terminal next_attempt_at", () => {
  it("rejects a settled run that still schedules a next attempt", () => {
    for (const state of ["completed", "failed", "cancelled"] as const) {
      const parsed = creatorRun.safeParse({ ...run, state, automation: scheduled });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["automation", "next_attempt_at"],
            }),
          ]),
        );
      }
    }
  });

  it("accepts a running run with a next attempt and a settled run without one", () => {
    expect(
      creatorRun.safeParse({ ...run, state: "running", automation: scheduled })
        .success,
    ).toBe(true);
    expect(
      creatorRun.safeParse({
        ...run,
        state: "completed",
        automation: { state: "finished", next_attempt_at: null },
      }).success,
    ).toBe(true);
  });

  it("keeps the pending-cancellation retry schedulable", () => {
    expect(
      creatorRun.safeParse({
        ...run,
        state: "cancelled",
        cancellation_pending: true,
        automation: scheduled,
      }).success,
    ).toBe(true);
  });
});
