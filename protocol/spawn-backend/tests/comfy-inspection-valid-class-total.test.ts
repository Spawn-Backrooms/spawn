import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";

const report = {
  inspection_version: "comfy-inspection-v1" as const,
  format: "comfy-api" as const,
  structurally_valid: true,
  execution_status: "not_admitted" as const,
  node_count: 2,
  link_count: 1,
  signature_snapshot: "snapshot",
  classes: [
    {
      class_type: "KSampler",
      node_count: 2,
      dependency_status: "unverified" as const,
      output_count: 1,
    },
  ],
  issues: [],
  limitations: ["Offline inspection only."],
};

describe("comfyGraphInspection structurally valid class total", () => {
  it("accepts a valid report whose classes account for every node", () => {
    expect(comfyGraphInspection.safeParse(report).success).toBe(true);
  });

  it("rejects a valid report whose classes account for only some nodes", () => {
    const parsed = comfyGraphInspection.safeParse({
      ...report,
      node_count: 10,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["classes"] }),
        ]),
      );
    }
  });

  it("rejects a valid report of an empty graph", () => {
    expect(
      comfyGraphInspection.safeParse({
        ...report,
        node_count: 0,
        link_count: 0,
        classes: [],
      }).success,
    ).toBe(false);
  });

  it("keeps the invalid-node shortfall legitimate on an invalid report", () => {
    expect(
      comfyGraphInspection.safeParse({
        ...report,
        structurally_valid: false,
        node_count: 10,
        issues: [
          {
            severity: "error" as const,
            code: "INVALID_NODE",
            message: "Each API node needs a nonempty class_type.",
          },
        ],
      }).success,
    ).toBe(true);
  });
});
