import { describe, expect, it } from "vitest";
import { editSkills } from "../../src/core/room-skills";
import type { RoomWorkspace } from "../../src/room-contracts";

describe("room skills stage instructions", () => {
  it("refuses a stage instruction on a room with no stages", () => {
    expect(() =>
      editSkills({} as RoomWorkspace, {
        expected_revision: 1,
        stage_instructions: { build: "Build it" },
      }),
    ).toThrowError(expect.objectContaining({ code: "ROOM_STAGE_NOT_FOUND" }));
  });

  it("still accepts a known discovery stage", () => {
    const room = {
      discovery: { steps: [{ id: "build" }] },
    } as unknown as RoomWorkspace;
    const next = editSkills(room, {
      expected_revision: 1,
      stage_instructions: { build: "Build it" },
    });
    expect(next.stage_instructions).toEqual({ build: "Build it" });
  });
});
