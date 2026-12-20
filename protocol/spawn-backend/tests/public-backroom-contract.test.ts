import { describe, expect, it } from "vitest";
import { publicBackroomView } from "../../src/api/publicBackroomContract";

const view = (name: string) => ({
  source: "community_lobby",
  room: {
    room_id: "backrooms_main",
    name,
    description: "A public room.",
    agents: [
      { agent_id: "agent_1", name: "Echo", backstory: "Hosts the room." },
    ],
    tasks: [
      {
        task_id: "task_1",
        agent_id: "agent_1",
        title: "Say hello",
        output: "Hello.",
      },
    ],
  },
  has_more_publications: false,
});

describe("publicBackroomView names", () => {
  it("rejects room, agent and task labels that render blank", () => {
    for (const blank of ["   ", "\u200b\u200d", "\u0301\u0302", "\u2800"]) {
      expect(publicBackroomView.safeParse(view(blank)).success).toBe(false);
      const agentBlank = view("Lobby");
      agentBlank.room.agents[0].name = blank;
      expect(publicBackroomView.safeParse(agentBlank).success).toBe(false);
      const taskBlank = view("Lobby");
      taskBlank.room.tasks[0].title = blank;
      expect(publicBackroomView.safeParse(taskBlank).success).toBe(false);
    }
  });

  it("keeps labels with visible text, including attached combining marks", () => {
    expect(publicBackroomView.safeParse(view("Cafe\u0301 lobby")).success).toBe(
      true,
    );
  });
});
