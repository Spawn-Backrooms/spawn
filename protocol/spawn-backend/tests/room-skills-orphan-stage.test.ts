import { describe, expect, it } from "vitest";
import { editSkills } from "../src/core/room-skills";
import type { RoomWorkspace } from "../src/room-contracts";

describe("room skills stage instructions", () => {
  it("refuses a stage instruction when the room has no stages", () => {
    expect(() =>
      editSkills({} as RoomWorkspace, {
        expected_revision: 1,
        stage_instructions: { draft: "Draft it" },
      }),
    ).toThrow("ROOM_STAGE_NOT_FOUND");
  });

  it("refuses a stage instruction when the stage list is empty", () => {
    const room = { discovery: { steps: [] } } as unknown as RoomWorkspace;
    expect(() =>
      editSkills(room, {
        expected_revision: 1,
        stage_instructions: { draft: "Draft it" },
      }),
    ).toThrow("ROOM_STAGE_NOT_FOUND");
  });

  it("still accepts an instruction naming an existing stage", () => {
    const room = {
      discovery: { steps: [{ id: "draft" }] },
    } as unknown as RoomWorkspace;
    const edited = editSkills(room, {
      expected_revision: 1,
      stage_instructions: { draft: "Draft it" },
    });
    expect(edited.stage_instructions).toEqual({ draft: "Draft it" });
  });
});
