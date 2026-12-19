import { describe, expect, it } from "vitest";
import { creatorPreset } from "../../src/features/rooms/creatorPresets";

describe("creator preset id", () => {
  it("a padded preset id still selects that preset", () => {
    expect(creatorPreset("  clip-one  ")).toEqual(creatorPreset("clip-one"));
    expect(creatorPreset(" clip-one ").preset_id).toBe("clip-one");
  });

  it("still refuses an unknown or blank preset id", () => {
    expect(() => creatorPreset("no-such-preset")).toThrow(
      "Unknown creator template",
    );
    expect(() => creatorPreset("   ")).toThrow("Unknown creator template");
  });
});
