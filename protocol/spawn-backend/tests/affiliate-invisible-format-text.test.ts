import { describe, expect, it } from "vitest";
import {
  affiliateCreativeCommand,
  type AffiliateCreativeCommand,
} from "../../src/api/affiliateExecutionSchemas";

const digest = `sha256:${"a".repeat(64)}`;
const validCommand: AffiliateCreativeCommand = {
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
  audio: "source",
};

// TAG characters, interlinear annotation anchors and Egyptian format
// controls render as nothing when embedded in visible text, so a
// disclosure carrying them displays differently from the reviewed bytes
// and two visually identical disclosures can carry different invisible
// payloads.
describe("affiliate creative text invisible format controls", () => {
  it("refuses invisible format controls embedded in disclosure or hook", () => {
    for (const invisible of ["\u{E0041}", "\uFFF9", "\uFFFB", "\u{13430}"]) {
      expect(
        affiliateCreativeCommand.safeParse({
          ...validCommand,
          disclosure: `Sponsored${invisible} partner creative`,
        }).success,
      ).toBe(false);
      expect(
        affiliateCreativeCommand.safeParse({
          ...validCommand,
          creative: { ...validCommand.creative, hook: `See${invisible} how` },
        }).success,
      ).toBe(false);
    }
  });

  it("keeps ordinary visible text and script shaping", () => {
    expect(affiliateCreativeCommand.safeParse(validCommand).success).toBe(true);
    expect(
      affiliateCreativeCommand.safeParse({
        ...validCommand,
        disclosure: "Sponsored\u200c partner creative",
      }).success,
    ).toBe(true);
  });
});
