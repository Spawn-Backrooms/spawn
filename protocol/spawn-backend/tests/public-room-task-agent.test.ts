import { describe, expect, it } from "vitest";
import { publicRoom } from "../../src/api/schemas";

function makeAgent(agentId: string, publicTasks?: Array<ReturnType<typeof makeTask>>) {
  return {
    agent_id: agentId,
    name: `Agent ${agentId}`,
    backstory: "Backstory",
    ...(publicTasks ? { public_tasks: publicTasks } : {}),
  };
}

function makeTask(taskId: string, agentId: string) {
  return {
    task_id: taskId,
    title: "Task",
    prompt: "Do work",
    output: "Done",
    agent_id: agentId,
  };
}

describe("schemas publicRoom task agent ownership", () => {
  it("accepts tasks whose agent_id is a room agent", () => {
    const parsed = publicRoom.safeParse({
      room_id: "room-1",
      name: "Room",
      description: "Public room",
      agents: [
        makeAgent("a-1", [makeTask("t-1", "a-1")]),
        makeAgent("a-2"),
      ],
      tasks: [makeTask("t-1", "a-1"), makeTask("t-2", "a-2")],
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a room with no tasks and agents without public_tasks", () => {
    const parsed = publicRoom.safeParse({
      room_id: "room-1",
      name: "Room",
      description: "Public room",
      agents: [makeAgent("a-1")],
      tasks: [],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a room-level task whose agent_id is not a room agent", () => {
    const parsed = publicRoom.safeParse({
      room_id: "room-1",
      name: "Room",
      description: "Public room",
      agents: [makeAgent("a-1")],
      tasks: [makeTask("t-1", "ghost")],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["tasks", 0, "agent_id"],
            message: "publicRoom task references unknown agent",
          }),
        ]),
      );
    }
  });

  it("rejects a public_tasks entry whose agent_id differs from the owning agent", () => {
    const parsed = publicRoom.safeParse({
      room_id: "room-1",
      name: "Room",
      description: "Public room",
      agents: [makeAgent("a-1", [makeTask("t-1", "a-2")])],
      tasks: [makeTask("t-1", "a-2")],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["agents", 0, "public_tasks", 0, "agent_id"],
            message:
              "publicRoom public_tasks agent_id must match the owning agent",
          }),
        ]),
      );
    }
  });
});
