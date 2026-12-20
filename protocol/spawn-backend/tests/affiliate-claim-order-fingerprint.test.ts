import { describe, expect, it } from "vitest";
import {
  affiliateCreativeFingerprint,
  type AffiliateCreativeCommand,
} from "../../src/api/affiliateExecutionSchemas";

const digestA = `sha256:${"a".repeat(64)}`;

const command = (claimIds: string[]): AffiliateCreativeCommand => ({
  campaign_revision: 1,
  campaign_definition_hash: digestA,
  expected_room_revision: 2,
  creative: {
    name: "Launch clip",
    hook: "See how it works",
    visual_direction: "Clean studio framing",
    call_to_action: "Try it today",
    claim_ids: claimIds,
    reference_pattern: null,
  },
  generation: {
    recipe_id: "recipe_1",
    role_id: "role_1",
    reference_artifact_id: null,
  },
  disclosure: "Sponsored partner creative",
  audio: "source",
});

describe("affiliateCreativeFingerprint claim order", () => {
  it("the same claims listed in another order fingerprint as the same creative", () => {
    expect(
      affiliateCreativeFingerprint("room_1", "camp_1", command(["claim_1", "claim_2"])),
    ).toBe(
      affiliateCreativeFingerprint("room_1", "camp_1", command(["claim_2", "claim_1"])),
    );
  });

  it("a different set of claims still fingerprints differently", () => {
    expect(
      affiliateCreativeFingerprint("room_1", "camp_1", command(["claim_1", "claim_2"])),
    ).not.toBe(
      affiliateCreativeFingerprint("room_1", "camp_1", command(["claim_1", "claim_3"])),
    );
  });
});
