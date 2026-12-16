import { describe, expect, it } from "vitest";
import { discoveryWorkspace } from "../../src/api/discoveryWorkspace";

const digest = `sha256:${"a".repeat(64)}`;
function workspace(inputs: Array<{ artifactId: string; artifactRevision: number; contentHash: string }>) {
  return {
    templateId: "template-01",
    definitionVersion: 1 as const,
    definitionHash: digest,
    method: "method-01",
    requestedCapabilities: [],
    capability: "capability-01",
    requiredTools: "none",
    output: "output-01",
    acceptance: "acceptance-01",
    exchanges: [],
    agentRoles: [{
      id: "role-01", name: "Role", instruction: "Do the step.",
      kind: "human" as const, agentId: null, agentVersion: null,
    }],
    steps: [{
      id: "step-01", roleId: "role-01", action: "Act.",
      inputStepIds: [], taskIds: ["task-01"],
      attemptInputs: [{ taskId: "task-01", inputs }],
      accepted: null,
    }],
  };
}

describe("discovery attempt inputs", () => {
  it("accepts distinct artifacts pinned by one attempt", () => {
    expect(discoveryWorkspace.safeParse(workspace([
      { artifactId: "artifact-01", artifactRevision: 1, contentHash: digest },
      { artifactId: "artifact-02", artifactRevision: 3, contentHash: digest },
    ])).success).toBe(true);
  });

  it("refuses one attempt pinning the same artifact at two revisions", () => {
    expect(discoveryWorkspace.safeParse(workspace([
      { artifactId: "artifact-01", artifactRevision: 1, contentHash: digest },
      { artifactId: "artifact-01", artifactRevision: 2, contentHash: digest },
    ])).success).toBe(false);
  });
});
