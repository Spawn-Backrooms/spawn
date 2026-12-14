import { describe, expect, it } from "vitest";
import { CONTENT_WORKFLOW_LIMITS } from "../../src/api/contentWorkflowSchemas";
import { inspectComfyGraph } from "../src/core/comfy-graph-inspection";

describe("content workflow limits", () => {
  it("cannot be widened through the exported limits object", () => {
    expect(Object.isFrozen(CONTENT_WORKFLOW_LIMITS)).toBe(true);
    expect(() => {
      (CONTENT_WORKFLOW_LIMITS as { graphBytes: number }).graphBytes =
        Number.MAX_SAFE_INTEGER;
    }).toThrow(TypeError);
    expect(CONTENT_WORKFLOW_LIMITS.graphBytes).toBe(262_144);
    const report = inspectComfyGraph(
      " ".repeat(CONTENT_WORKFLOW_LIMITS.graphBytes + 1),
    );
    expect(report.structurally_valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toContain(
      "GRAPH_BYTES_LIMIT",
    );
  });
});
