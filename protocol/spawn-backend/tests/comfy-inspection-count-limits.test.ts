import { describe, expect, it } from "vitest";
import {
  CONTENT_WORKFLOW_LIMITS,
  comfyGraphInspection,
} from "../../src/api/contentWorkflowSchemas";

const report = {
  inspection_version: "comfy-inspection-v1" as const,
  format: "comfy-api" as const,
  structurally_valid: false,
  execution_status: "not_admitted" as const,
  node_count: 1,
  link_count: 0,
  signature_snapshot: "sig-1",
  classes: [
    {
      class_type: "KSampler",
      node_count: 1,
      dependency_status: "unverified" as const,
      output_count: 1,
    },
  ],
  issues: [
    {
      severity: "error" as const,
      code: "INVALID_NODE",
      message: "Each API node needs a nonempty class_type.",
    },
  ],
  limitations: ["Offline inspection only."],
};

describe("comfyGraphInspection count limits", () => {
  it("accepts counts at the inspection limits", () => {
    expect(
      comfyGraphInspection.safeParse({
        ...report,
        node_count: CONTENT_WORKFLOW_LIMITS.graphNodes,
        link_count: CONTENT_WORKFLOW_LIMITS.graphLinks,
      }).success,
    ).toBe(true);
  });

  it("rejects a node_count above the inspection limit", () => {
    const parsed = comfyGraphInspection.safeParse({
      ...report,
      node_count: CONTENT_WORKFLOW_LIMITS.graphNodes + 1,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["node_count"] }),
        ]),
      );
    }
  });

  it("rejects a link_count above the inspection limit", () => {
    const parsed = comfyGraphInspection.safeParse({
      ...report,
      link_count: CONTENT_WORKFLOW_LIMITS.graphLinks + 1,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["link_count"] }),
        ]),
      );
    }
  });
});
