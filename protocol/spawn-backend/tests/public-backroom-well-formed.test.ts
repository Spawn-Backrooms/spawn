import { describe, expect, it } from "vitest";
import { publicBackroomView } from "../../src/api/publicBackroomContract";

function lobby(name: string, description = "A public room") {
  return {
    source: "community_lobby" as const,
    room: {
      room_id: "backrooms_main",
      name,
      description,
      agents: [
        { agent_id: "agent-1", name: "Agent One", backstory: "Helps out" },
      ],
      tasks: [
        {
          task_id: "task-1",
          agent_id: "agent-1",
          title: "First task",
          output: "Done",
        },
      ],
    },
    has_more_publications: false,
  };
}

describe("publicBackroomView well-formed text", () => {
  it("accepts ordinary and replacement-character text", () => {
    expect(publicBackroomView.safeParse(lobby("Main lobby")).success).toBe(true);
    expect(publicBackroomView.safeParse(lobby("Lobby \uFFFD")).success).toBe(true);
  });

  it("refuses a lone surrogate that would render as U+FFFD", () => {
    // TextEncoder repairs the lone surrogate to U+FFFD for the byte
    // count, so this name passed and rendered identically to the
    // replacement-character name above while being a different string.
    expect(publicBackroomView.safeParse(lobby("Lobby \uD800")).success).toBe(false);
    expect(
      publicBackroomView.safeParse(lobby("Main lobby", "Room \uDC00")).success,
    ).toBe(false);
  });
});
