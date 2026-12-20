import { describe, expect, it } from "vitest";
import { publicAgent, publicRoom } from "../../src/api/schemas";

const agent = {
  agent_id: "agent-1",
  name: "Agent One",
  backstory: "Helpful specialist",
};

describe("blank-rendering publicAgent name", () => {
  it("rejects a name that renders as nothing", () => {
    for (const field of ["name", "agent_id"] as const) {
      for (const value of ["", "  ", "\u200b", "\u2800", "\u0085", "\uFFF9", "\u{13430}", "\uE000", "\uFDD0", "\uFFFE", "\uFFFC", "\u0301"]) {
        const parsed = publicAgent.safeParse({ ...agent, [field]: value });
        expect(parsed.success).toBe(false);
        if (!parsed.success)
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: [field],
                message: `publicAgent.${field} must contain visible text`,
              }),
            ]),
          );
      }
    }
  });

  it("rejects a blank-rendering agent inside a publicRoom", () => {
    const parsed = publicRoom.safeParse({
      room_id: "room-1",
      name: "Room One",
      description: "Public room",
      agents: [{ ...agent, agent_id: "\uE000" }],
      tasks: [],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["agents", 0, "agent_id"],
            message: "publicAgent.agent_id must contain visible text",
          }),
        ]),
      );
  });

  it("accepts visible identity text carrying a joiner", () => {
    expect(
      publicAgent.safeParse({ ...agent, name: "Agent\u200dOne" }).success,
    ).toBe(true);
  });
});
