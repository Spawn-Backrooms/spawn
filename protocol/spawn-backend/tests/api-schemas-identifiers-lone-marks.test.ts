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
};

// U+0301 combining acute (Mn), U+20D0 combining left harpoon (Me): with
// no base character they render as nothing, so an identifier made only
// of them names no agent, project or route.
const LONE_MARKS = ["\u0301", "\u20d0", "\u0301\u20d0", "\u200b\u0301"];

describe("agent identifiers of only lone combining marks", () => {
  it("refuses required identifiers of only lone combining marks", () => {
    for (const field of ["agent_id", "project_id", "model_route_id"] as const) {
      for (const value of LONE_MARKS) {
        expect(
          agent.safeParse({ ...baseAgent, [field]: value }).success,
          `${field}=${JSON.stringify(value)}`,
        ).toBe(false);
      }
    }
  });

  it("refuses present optional identifiers of only lone combining marks", () => {
    for (const field of ["owner_id", "verified_mint_address"] as const) {
      for (const value of LONE_MARKS) {
        expect(
          agent.safeParse({ ...baseAgent, [field]: value }).success,
          `${field}=${JSON.stringify(value)}`,
        ).toBe(false);
      }
    }
  });

  it("still accepts marks attached to a base character", () => {
    expect(agent.safeParse(baseAgent).success).toBe(true);
    expect(
      agent.safeParse({ ...baseAgent, agent_id: "cafe\u0301-1" }).success,
    ).toBe(true);
    expect(
      agent.safeParse({ ...baseAgent, owner_id: "1\u20e3" }).success,
    ).toBe(true);
    expect(
      agent.safeParse({ ...baseAgent, verified_mint_address: null }).success,
    ).toBe(true);
  });
});
