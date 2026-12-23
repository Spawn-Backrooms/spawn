import { describe, expect, it } from "vitest";
import { agent } from "../../src/api/schemas";

const makeAgent = (name: string) => ({
  agent_id: "agent-1",
  project_id: "proj-1",
  version: 1,
  status: "active" as const,
  name,
  model_route_id: "route-1",
  system_instructions: "Be helpful",
  backstory: "Specialist",
  visibility: "public" as const,
});
const blanks = ["", "  ", "\uE000", "\uFDD0", "\uFFFE", "\u200b", "\u2800", "\u0301"];

describe("agent name visible-text guard", () => {
  it("rejects a name that renders as nothing", () => {
    for (const name of blanks) {
      const parsed = agent.safeParse(makeAgent(name));
      expect(parsed.success, JSON.stringify(name)).toBe(false);
      if (!parsed.success)
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["name"],
              message: "agent.name must contain visible text",
            }),
          ]),
        );
    }
  });

  it("accepts a visible name, including punctuation and attached marks", () => {
    expect(agent.safeParse(makeAgent("Agent One!")).success).toBe(true);
    expect(agent.safeParse(makeAgent("Cafe\u0301 agent")).success).toBe(true);
  });
});
