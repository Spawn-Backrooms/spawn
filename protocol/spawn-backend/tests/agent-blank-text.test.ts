import { describe, expect, it } from "vitest";
import { agent } from "../../src/api/schemas";

const baseAgent = {
  agent_id: "agent-1",
  project_id: "project-1",
  version: 1,
  status: "active",
  name: "Agent One",
  model_route_id: "route-1",
  system_instructions: "Be helpful.",
  backstory: "Spawned for tests.",
  visibility: "public",
} as const;

const BLANK = ["", " ", "\u200b", "\u2800", "\u0085", "\u0007", "\uFFF9", "\u{13430}"];

describe("blank-rendering agent text", () => {
  it("rejects system_instructions and backstory that render as nothing", () => {
    for (const field of ["system_instructions", "backstory"] as const) {
      for (const value of BLANK) {
        const parsed = agent.safeParse({ ...baseAgent, [field]: value });
        expect(parsed.success).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: [field],
                message: `agent.${field} must contain visible text`,
              }),
            ]),
          );
        }
      }
    }
  });

  it("accepts visible system_instructions and backstory", () => {
    expect(agent.safeParse(baseAgent).success).toBe(true);
    expect(
      agent.safeParse({
        ...baseAgent,
        system_instructions: "  Be helpful. \u200b",
        backstory: "\u2800Spawned for tests.",
      }).success,
    ).toBe(true);
  });
});
