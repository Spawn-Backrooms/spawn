import { describe, expect, it } from "vitest";
import { editSkills } from "../src/core/room-skills";
import { sha256Hex } from "../src/core/platform-room-seed-manifest";
import type { RoomWorkspace } from "../src/room-contracts";

describe("room skills retained stage instructions", () => {
  it("drops a retained instruction for a stage the room no longer has", () => {
    const stage_instructions = { "stage-1": "Keep this", "vanished-stage": "Drop this" };
    const room = {
      skills: [],
      stage_instructions,
      local_capability_tags: [],
      skills_manifest_sha256: sha256Hex({ skills: [], stage_instructions, local_capability_tags: [] }),
      skill_dependencies: { native_stages: [{ id: "stage-1" }] },
    } as unknown as RoomWorkspace;
    const next = editSkills(room, { expected_revision: 1, local_capability_tags: ["local"] });
    expect(next.stage_instructions).toEqual({ "stage-1": "Keep this" });
  });
});
