import { describe, expect, it } from "vitest";
import { discoveryWorkspace } from "../../src/api/discoveryWorkspace";

function plan(step: Record<string, unknown> = {}) {
  return {
    templateId: "template-1",
    definitionVersion: 1,
    definitionHash: "sha256:" + "a".repeat(64),
    method: "method",
    requestedCapabilities: [],
    capability: "capability",
    requiredTools: "",
    output: "output",
    acceptance: "acceptance",
    exchanges: [],
    agentRoles: [
      {
        id: "role-1",
        name: "Role",
        instruction: "Do the work",
        kind: "human",
        agentId: null,
        agentVersion: null,
      },
    ],
    steps: [
      {
        id: "step-1",
        roleId: "role-1",
        action: "act",
        inputStepIds: [],
        taskIds: ["task-1"],
        accepted: null,
        ...step,
      },
    ],
  };
}

describe("discovery workspace duplicate step references", () => {
  it("accepts a step naming each task once", () => {
    expect(discoveryWorkspace.safeParse(plan()).success).toBe(true);
  });

  it("refuses a step listing the same task twice", () => {
    expect(
      discoveryWorkspace.safeParse(plan({ taskIds: ["task-1", "task-1"] }))
        .success,
    ).toBe(false);
  });

  it("refuses a step listing the same input step twice", () => {
    const value = plan();
    value.steps.push({
      id: "step-2",
      roleId: "role-1",
      action: "act",
      inputStepIds: ["step-1", "step-1"],
      taskIds: [],
      accepted: null,
    } as never);
    expect(discoveryWorkspace.safeParse(value).success).toBe(false);
  });
});
