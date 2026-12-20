import { describe, expect, it } from "vitest";
import {
  creatorDraft,
  creatorRun,
} from "../../src/api/creatorPipelineSchemas";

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


describe("creator draft/run timestamp order", () => {
  it("rejects updated_at before created_at on draft and run", () => {
    for (const parsed of [
      creatorDraft.safeParse({
        ...baseDraft,
        created_at: "2026-12-16T10:00:00Z",
        updated_at: "2026-12-16T09:59:59Z",
      }),
      creatorRun.safeParse({
        ...baseRun,
        created_at: "2026-12-16T10:00:00Z",
        // Same inversion spelled with a timezone offset.
        updated_at: "2026-12-16T11:59:59+02:00",
      }),
    ]) {
      expect(parsed.success).toBe(false);
      if (!parsed.success)
        expect(
          parsed.error.issues.some(
            (issue) =>
              issue.path.join(".") === "updated_at" &&
              issue.message === "updated_at must not precede created_at",
          ),
        ).toBe(true);
    }
  });

  it("rejects archived_at before created_at on a run", () => {
    const parsed = creatorRun.safeParse({
      ...baseRun,
      created_at: "2026-12-16T10:00:00Z",
      updated_at: "2026-12-16T10:00:00Z",
      archived_at: "2026-12-16T09:59:59Z",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(
        parsed.error.issues.some(
          (issue) =>
            issue.path.join(".") === "archived_at" &&
            issue.message === "archived_at must not precede created_at",
        ),
      ).toBe(true);
  });

  it("keeps equal/later timestamps and non-date text valid", () => {
    expect(creatorDraft.safeParse(baseDraft).success).toBe(true);
    expect(
      creatorRun.safeParse({
        ...baseRun,
        updated_at: "2026-12-01T00:01:00Z",
        archived_at: "2026-12-01T00:02:00Z",
      }).success,
    ).toBe(true);
    expect(
      creatorDraft.safeParse({
        ...baseDraft,
        created_at: "retained legacy stamp",
        updated_at: "another retained stamp",
      }).success,
    ).toBe(true);
  });
});
