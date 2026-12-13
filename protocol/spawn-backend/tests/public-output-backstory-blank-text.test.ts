import { describe, expect, it } from "vitest";
import { publicAgent, publicRoom, publicTask } from "../../src/api/schemas";

const blanks = ["", "  ", "\u200b", "\u2800", "\u0085", "\u0000", "\u0007"];

function makeTask(overrides: Record<string, unknown> = {}) {
  return { task_id: "task-1", title: "Weekly summary", output: "Done", agent_id: "agent-1", ...overrides };
}
function makeAgent(overrides: Record<string, unknown> = {}) {
  return { agent_id: "agent-1", name: "Agent One", backstory: "Backstory", ...overrides };
}
function makeRoom(overrides: Record<string, unknown> = {}) {
  return { room_id: "room-1", name: "Room One", description: "Public room", agents: [makeAgent()], tasks: [makeTask()], ...overrides };
}

describe("blank-rendering public output and backstory", () => {
  it("rejects a publicTask output that renders as nothing", () => {
    for (const value of blanks) {
      const parsed = publicTask.safeParse(makeTask({ output: value }));
      expect(parsed.success, JSON.stringify(value)).toBe(false);
      if (!parsed.success) expect(parsed.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: ["output"], message: "publicTask.output must contain visible text" })]));
    }
  });
  it("rejects a publicAgent backstory that renders as nothing", () => {
    for (const value of blanks) {
      const parsed = publicAgent.safeParse(makeAgent({ backstory: value }));
      expect(parsed.success, JSON.stringify(value)).toBe(false);
      if (!parsed.success) expect(parsed.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: ["backstory"], message: "publicAgent.backstory must contain visible text" })]));
    }
  });
  it("accepts visible public text", () => {
    expect(publicTask.safeParse(makeTask({ output: "Done: 3/3!" })).success).toBe(true);
    expect(publicAgent.safeParse(makeAgent({ backstory: "Spawned in 2026." })).success).toBe(true);
    expect(publicRoom.safeParse(makeRoom()).success).toBe(true);
  });
});
