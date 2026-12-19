import { expect, it } from "vitest";
import { discoveryEvidenceValidity, type DiscoveryWorkspace } from "../../src/api/discoveryWorkspace";

const hash = (ch: string) => `sha256:${ch.repeat(64)}`;
const plan = {
  steps: [{
    id: "step-1", roleId: "role-1", action: "build", inputStepIds: [], taskIds: ["task-1"],
    attemptInputs: [{ taskId: "task-1", inputs: [{ artifactId: "input-1", artifactRevision: 2, contentHash: hash("a") }] }],
    accepted: { artifactId: "out-1", artifactRevision: 1, contentHash: hash("b"), title: "Out", acceptedAt: "2026-01-01" },
  }],
} as unknown as DiscoveryWorkspace;
const receipt = { artifact_id: "out-1", status: "accepted", revision: 1, content_hash: hash("b") };

it("an accepted step is invalid when its pinned attempt input is no longer accepted evidence", () => {
  const input = { artifact_id: "input-1", status: "accepted", revision: 2, content_hash: hash("a") };
  expect(discoveryEvidenceValidity(plan, [receipt, input]).get("step-1")).toBe("valid");
  expect(discoveryEvidenceValidity(plan, [receipt]).get("step-1")).toBe("invalid");
  expect(discoveryEvidenceValidity(plan, [receipt, { ...input, status: "revoked" }]).get("step-1")).toBe("invalid");
  expect(discoveryEvidenceValidity(plan, [receipt, { ...input, revision: 1 }]).get("step-1")).toBe("invalid");
  expect(discoveryEvidenceValidity(plan, [receipt, { ...input, content_hash: hash("c") }]).get("step-1")).toBe("invalid");
  // A later revision carrying the pinned content is still the same evidence.
  expect(discoveryEvidenceValidity(plan, [receipt, { ...input, revision: 3 }]).get("step-1")).toBe("valid");
});
