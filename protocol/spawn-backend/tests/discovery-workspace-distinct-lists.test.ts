import { describe, expect, it } from "vitest";
import { discoveryWorkspace } from "../../src/api/discoveryWorkspace";

const digest = `sha256:${"a".repeat(64)}`;
function workspace(overrides: Record<string, unknown> = {}) {
  return {
    templateId: "template-01",
    definitionVersion: 1 as const,
    definitionHash: digest,
    method: "method-01",
    requestedCapabilities: ["web"],
    capability: "capability-01",
    requiredTools: "none",
    output: "output-01",
    acceptance: "acceptance-01",
    exchanges: [{ target: "room-a", description: "Peer review" }],
    agentRoles: [{
      id: "role-01", name: "Role", instruction: "Do the step.",
      kind: "human" as const, agentId: null, agentVersion: null,
    }],
    steps: [
      {
        id: "step-01", roleId: "role-01", action: "Act.",
        inputStepIds: [], taskIds: ["task-01"], accepted: null,
      },
      {
        id: "step-02", roleId: "role-01", action: "Review.",
        inputStepIds: ["step-01"], taskIds: [], accepted: null,
      },
    ],
    ...overrides,
  };
}

describe("discovery workspace distinct lists", () => {
  it("accepts distinct capabilities, exchange targets, inputs and tasks", () => {
    expect(discoveryWorkspace.safeParse(workspace()).success).toBe(true);
  });

  it("refuses a capability or exchange target listed twice", () => {
    expect(discoveryWorkspace.safeParse(workspace({
      requestedCapabilities: ["web", "web"],
    })).success).toBe(false);
    expect(discoveryWorkspace.safeParse(workspace({
      exchanges: [
        { target: "room-a", description: "Peer review" },
        { target: "room-a", description: "Second edge" },
      ],
    })).success).toBe(false);
  });

  it("refuses a step input or task listed twice", () => {
    const dupInput = workspace();
    dupInput.steps[1].inputStepIds = ["step-01", "step-01"];
    expect(discoveryWorkspace.safeParse(dupInput).success).toBe(false);

    const dupTask = workspace();
    dupTask.steps[0].taskIds = ["task-01", "task-01"];
    expect(discoveryWorkspace.safeParse(dupTask).success).toBe(false);
  });
});
