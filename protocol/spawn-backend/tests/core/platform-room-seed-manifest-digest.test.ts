import { describe, expect, it } from "vitest";
import {
  platformSeedManifestDigest,
  PlatformSeedError,
} from "../../../src/features/platformRooms/platformRoomSeedPlan";
import { platformRoomSeedsV1 } from "../../../src/features/platformRooms/platformRoomSeeds.v1";

describe("platform seed manifest digest", () => {
  it("refuses a non-finite template version instead of digesting it as null", () => {
    for (const templateVersion of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const templates = structuredClone(platformRoomSeedsV1.templates);
      templates[0]!.template_version = templateVersion;
      expect(() => platformSeedManifestDigest(templates)).toThrowError(
        PlatformSeedError,
      );
      expect(() => platformSeedManifestDigest(templates)).toThrowError(
        "SEED_MANIFEST_INVALID",
      );
    }
  });

  it("still digests the valid catalogue", () => {
    expect(platformSeedManifestDigest()).toMatch(/^[a-f0-9]{64}$/);
  });
});
