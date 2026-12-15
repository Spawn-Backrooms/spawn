import { describe, expect, it } from "vitest";
import {
  discoveryEvidenceValidity,
  type DiscoveryWorkspace,
} from "../../src/api/discoveryWorkspace";

const hash = "sha256:" + "a".repeat(64);
const plan = {
  steps: [
    {
      id: "step-1",
      inputStepIds: [],
      accepted: {
        artifactId: "artifact-1",
        artifactRevision: 2,
        contentHash: hash,
        title: "Brief",
        acceptedAt: "2026-12-15T00:00:00Z",
      },
    },
  ],
} as unknown as DiscoveryWorkspace;

describe("discovery evidence validity with several records per artifact", () => {
  it("finds the accepted record the receipt pins, even when an earlier record is listed first", () => {
    const validity = discoveryEvidenceValidity(plan, [
      { artifact_id: "artifact-1", status: "rejected", revision: 1, content_hash: hash },
      { artifact_id: "artifact-1", status: "accepted", revision: 2, content_hash: hash },
    ]);
    expect(validity.get("step-1")).toBe("valid");
  });

  it("stays invalid when no record matches the receipt", () => {
    const validity = discoveryEvidenceValidity(plan, [
      { artifact_id: "artifact-1", status: "accepted", revision: 1, content_hash: hash },
      { artifact_id: "artifact-1", status: "rejected", revision: 2, content_hash: hash },
    ]);
    expect(validity.get("step-1")).toBe("invalid");
  });
});
