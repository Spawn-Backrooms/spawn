import { describe, expect, it } from "vitest";
import { discoveryWorkspace } from "../../src/api/discoveryWorkspace";

const plan = (requiredTools: string) => ({
  templateId: "template-01",
  definitionVersion: 1 as const,
  definitionHash: `sha256:${"a".repeat(64)}`,
  method: "Compare the supplied sources.",
  requestedCapabilities: ["source-review"],
  capability: "source-review",
  requiredTools,
  output: "Findings that cite their sources.",
  acceptance: "Every finding names its source.",
  exchanges: [],
  agentRoles: [
    {
      id: "reviewer",
      name: "Reviewer",
      instruction: "Review the supplied sources.",
      kind: "human" as const,
      agentId: null,
      agentVersion: null,
    },
  ],
  steps: [
    {
      id: "step-01",
      roleId: "reviewer",
      action: "Read the supplied sources.",
      inputStepIds: [],
      taskIds: [],
      accepted: null,
    },
  ],
});

describe("discovery requiredTools", () => {
  it("accepts a requirements statement with visible text", () => {
    expect(
      discoveryWorkspace.parse(plan("Source packet and a revision store.")).requiredTools,
    ).toBe("Source packet and a revision store.");
  });

  it("refuses an empty or blank-rendering requirements statement", () => {
    for (const blank of ["", "   ", "\u200b", "\u2800", "\u0085", "\ufff9", "\u{13430}"]) {
      expect(discoveryWorkspace.safeParse(plan(blank)).success).toBe(false);
    }
  });
});
