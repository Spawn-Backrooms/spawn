import { describe, expect, it } from "vitest";
import {
  CREATOR_PRESETS,
  creatorPreset,
} from "../../src/features/rooms/creatorPresets";

describe("creator presets are immutable templates", () => {
  it("freezes the shared source and video nodes behind every preset", () => {
    const clipOne = CREATOR_PRESETS.find((preset) => preset.id === "clip-one")!;
    const threeClips = CREATOR_PRESETS.find(
      (preset) => preset.id === "three-clips",
    )!;
    // Both presets share one source object, so a write through either
    // would rewrite the other preset (and every later clone) too.
    expect(clipOne.definition.sources[0]).toBe(
      threeClips.definition.sources[0],
    );
    expect(Object.isFrozen(CREATOR_PRESETS)).toBe(true);
    expect(Object.isFrozen(clipOne.definition)).toBe(true);
    expect(Object.isFrozen(clipOne.definition.sources[0])).toBe(true);
    expect(() => {
      (clipOne.definition.sources[0] as { name: string }).name = "Changed";
    }).toThrow(TypeError);
  });

  it("still hands out an editable clone per room", () => {
    const definition = creatorPreset("clip-one");
    definition.name = "My clips";
    definition.sources[0]!.name = "My recording";
    expect(creatorPreset("clip-one").name).toBe("Clip one");
    expect(creatorPreset("clip-one").sources[0]!.name).toBe(
      "Supplied recording",
    );
  });
});
