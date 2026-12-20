import { describe, expect, it } from "vitest";
import { discoveryEvidenceValidity, type DiscoveryWorkspace } from "../../src/api/discoveryWorkspace";

const receiptHash = "sha256:" + "a".repeat(64);
const otherHash = "sha256:" + "b".repeat(64);

const plan: DiscoveryWorkspace = {
  templateId: "template-1",
  definitionVersion: 1,
  definitionHash: receiptHash,
  method: "method",
  requestedCapabilities: [],
  capability: "capability",
  requiredTools: "",
  output: "output",
  acceptance: "acceptance",
  exchanges: [],
  agentRoles: [],
  steps: [
    {
      id: "step-1",
      roleId: "role-1",
      action: "act",
      inputStepIds: [],
      taskIds: [],
      accepted: {
        artifactId: "art-1",
        artifactRevision: 2,
        contentHash: receiptHash,
        title: "Evidence",
        acceptedAt: "2026-12-14T00:00:00Z",
      },
    },
    {
      id: "step-2",
      roleId: "role-1",
      action: "next",
      inputStepIds: ["step-1"],
      taskIds: [],
      accepted: null,
    },
  ],
};

describe("discovery evidence validity across artifact revisions", () => {
  it("finds the accepted revision the receipt names, whatever the list order", () => {
    const newer = { artifact_id: "art-1", status: "accepted", revision: 3, content_hash: otherHash };
    const named = { artifact_id: "art-1", status: "accepted", revision: 2, content_hash: receiptHash };
    for (const artifacts of [[newer, named], [named, newer]]) {
      const validity = discoveryEvidenceValidity(plan, artifacts);
      expect(validity.get("step-1")).toBe("valid");
      expect(validity.get("step-2")).toBe("pending");
    }
  });

  it("stays invalid when no listed revision is the accepted evidence named", () => {
    const validity = discoveryEvidenceValidity(plan, [
      { artifact_id: "art-1", status: "accepted", revision: 3, content_hash: otherHash },
      { artifact_id: "art-1", status: "pending", revision: 2, content_hash: receiptHash },
      { artifact_id: "art-2", status: "accepted", revision: 2, content_hash: receiptHash },
    ]);
    expect(validity.get("step-1")).toBe("invalid");
  });
});
