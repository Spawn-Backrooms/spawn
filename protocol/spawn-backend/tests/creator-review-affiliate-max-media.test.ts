import { describe, expect, it } from "vitest";
import { creatorReview } from "../../src/api/creatorPipelineSchemas";

const digest = `sha256:${"a".repeat(64)}`;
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
  definition: {
    version: 1,
    name: "Creator flow",
    preset_id: null,
    sources: [],
    nodes: [
      {
        node_id: "gen_1",
        kind: "generate_video",
        prompt: "A scenic sunrise",
        recipe_id: null,
        role_id: null,
        reference_artifact_id: null,
      },
    ],
  },
  total_micro_usd: "1000",
  generations: [
    {
      node_id: "gen_1",
      role_id: "role_1",
      request: {
        kind: "video",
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
};
const affiliate = (max: string, committed = "0", remaining = max) => ({
  campaign_id: "camp_1",
  accounting: "conservative_quote_commitments",
  max_media_micro_usd: max,
  committed_micro_usd: committed,
  remaining_micro_usd: remaining,
});

describe("creatorReview affiliate media cap", () => {
  it("refuses a review total above the affiliate max_media_micro_usd", () => {
    const parsed = creatorReview.safeParse({
      ...review,
      affiliate: affiliate("500"),
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues.map((i) => i.path)).toContainEqual([
        "total_micro_usd",
      ]);
  });

  it("accepts a total at the cap and a review without affiliate usage", () => {
    expect(
      creatorReview.safeParse({ ...review, affiliate: affiliate("1000") })
        .success,
    ).toBe(true);
    expect(creatorReview.safeParse(review).success).toBe(true);
    // A malformed cap fails cleanly instead of throwing in the refinement.
    expect(
      creatorReview.safeParse({
        ...review,
        affiliate: affiliate("abc", "0", "0"),
      }).success,
    ).toBe(false);
  });
});
