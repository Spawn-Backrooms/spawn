import { describe, expect, it } from "vitest";

import { affiliateCreativeCommand } from "../../src/api/affiliateExecutionSchemas.js";

const digest = `sha256:${"a".repeat(64)}`;
const validCommand: Record<string, unknown> = {
  type: "affiliate.creative",
  campaign_revision: 1,
  campaign_definition_hash: digest,
  expected_room_revision: 2,
  creative: {
    name: "Launch clip",
    hook: "See how it works",
    visual_direction: "Clean studio framing",
    call_to_action: "Try it today",
    claim_ids: ["claim_1"],
    reference_pattern: null,
  },
  generation: {
    recipe_id: "recipe_1",
    role_id: "role_1",
    reference_artifact_id: null,
  },
  disclosure: "Sponsored partner creative",
  audio: { source: "none" },
};

function creativeWith(patch: Record<string, unknown>): Record<string, unknown> {
  return {
    ...validCommand,
    creative: { ...(validCommand.creative as Record<string, unknown>), ...patch },
  };
}

describe("affiliate creative text must not be private-use", () => {
  it("accepts ordinary visible text", () => {
    expect(affiliateCreativeCommand.safeParse(validCommand).success).toBe(true);
  });

  it("rejects a disclosure of only private-use characters", () => {
    for (const disclosure of ["\uE000", "\uF8FF", "\u{F0000}", "\u{100000}"]) {
      expect(
        affiliateCreativeCommand.safeParse({ ...validCommand, disclosure }).success,
      ).toBe(false);
    }
  });

  it("rejects private-use characters embedded in visible text", () => {
    expect(
      affiliateCreativeCommand.safeParse({
        ...validCommand,
        disclosure: "Sponsored\uE000 partner creative",
      }).success,
    ).toBe(false);
    expect(
      affiliateCreativeCommand.safeParse(creativeWith({ name: "Launch\uE000clip" }))
        .success,
    ).toBe(false);
    expect(
      affiliateCreativeCommand.safeParse(creativeWith({ hook: "See\u{F0000}how" }))
        .success,
    ).toBe(false);
  });
});
