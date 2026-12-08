import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";

const baseInspection = {
  inspection_version: "comfy-inspection-v1" as const,
  format: "comfy-api" as const,
  structurally_valid: true,
  execution_status: "not_admitted" as const,
  node_count: 1,
  link_count: 0,
  signature_snapshot: "snapshot-v1",
  classes: [
    {
      class_type: "KSampler",
      node_count: 1,
      dependency_status: "unverified" as const,
      output_count: 1,
    },
  ],
  issues: [],
  limitations: ["Static structural inspection only"],
};

describe("comfyGraphInspection classes.class_type validation", () => {
  it("accepts non-empty trimmed class_type values", () => {
    expect(comfyGraphInspection.safeParse(baseInspection).success).toBe(true);
  });

  it("rejects empty or whitespace-only class_type values", () => {
    for (const blank of ["", "   "]) {
      const result = comfyGraphInspection.safeParse({
        ...baseInspection,
        classes: [{ ...baseInspection.classes[0]!, class_type: blank }],
      });
      expect(result.success).toBe(false);
    }
  });
});
