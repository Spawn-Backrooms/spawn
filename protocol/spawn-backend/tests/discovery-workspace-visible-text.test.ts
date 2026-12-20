import { describe, expect, it } from "vitest";
import { discoveryWorkspace } from "../../src/api/discoveryWorkspace";

const hash = `sha256:${"a".repeat(64)}`;
function workspace() {
  return {
    templateId: "tpl-1",
    definitionVersion: 1 as const,
    definitionHash: hash,
    method: "interview",
    requestedCapabilities: ["search"],
    capability: "search",
    requiredTools: "",
    output: "report",
    acceptance: "reviewed",
    exchanges: [{ target: "resident-1", description: "ask" }],
    agentRoles: [
      {
        id: "resident-1",
        name: "Resident",
        instruction: "answer",
        kind: "human" as const,
        agentId: null,
        agentVersion: null,
      },
    ],
    steps: [
      {
        id: "step-1",
        roleId: "resident-1",
        action: "ask",
        inputStepIds: [],
        taskIds: [],
        accepted: null,
      },
    ],
  };
}

describe("discovery workspace identity visible text", () => {
  it("accepts a workspace whose identities render", () => {
    expect(discoveryWorkspace.parse(workspace()).templateId).toBe("tpl-1");
  });

  it("refuses identities of only private-use/noncharacter code points", () => {
    for (const blank of ["\uE000", "\uFFFE", "\uFFFF"]) {
      expect(() =>
        discoveryWorkspace.parse({ ...workspace(), templateId: blank }),
      ).toThrow();
      const named = workspace();
      named.agentRoles[0].name = blank;
      expect(() => discoveryWorkspace.parse(named)).toThrow();
      const instructed = workspace();
      instructed.agentRoles[0].instruction = blank;
      expect(() => discoveryWorkspace.parse(instructed)).toThrow();
    }
  });
});
