import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";
import { inspectComfyGraph } from "../src/core/comfy-graph-inspection";

const unknownGraph = JSON.stringify({
  extension: { class_type: "CustomExtensionNode", inputs: {} },
  output: {
    class_type: "CustomOutput",
    inputs: { value: ["extension", 0] },
  },
});

describe("comfyGraphInspection unknown class warnings", () => {
  it("accepts the producer report for unknown classes", () => {
    const report = inspectComfyGraph(unknownGraph);
    expect(
      report.classes.every((entry) => entry.output_count === null),
    ).toBe(true);
    expect(
      report.issues.filter((issue) => issue.code === "UNKNOWN_NODE_CLASS"),
    ).toHaveLength(2);
    expect(comfyGraphInspection.safeParse(report).success).toBe(true);
  });

  it("rejects a null output_count with no UNKNOWN_NODE_CLASS warning", () => {
    const report = inspectComfyGraph(unknownGraph);
    const stripped = {
      ...report,
      issues: report.issues.filter(
        (issue) => issue.code !== "UNKNOWN_NODE_CLASS",
      ),
    };
    const parsed = comfyGraphInspection.safeParse(stripped);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(
        parsed.error.issues.some(
          (issue) =>
            issue.path[0] === "classes" && issue.path[2] === "output_count",
        ),
      ).toBe(true);
    }
  });

  it("rejects when the warning names a different class", () => {
    const report = inspectComfyGraph(unknownGraph);
    const partial = {
      ...report,
      issues: report.issues.filter(
        (issue) =>
          issue.code !== "UNKNOWN_NODE_CLASS" ||
          issue.message.includes("CustomOutput"),
      ),
    };
    expect(comfyGraphInspection.safeParse(partial).success).toBe(false);
  });

  it("accepts a missing warning when issues were truncated", () => {
    const report = inspectComfyGraph(unknownGraph);
    const truncated = {
      ...report,
      issues: [
        ...report.issues.filter(
          (issue) => issue.code !== "UNKNOWN_NODE_CLASS",
        ),
        {
          severity: "warning" as const,
          code: "ISSUES_TRUNCATED",
          message:
            "2 additional findings were omitted. Resolve the reported findings and inspect again.",
        },
      ],
    };
    expect(comfyGraphInspection.safeParse(truncated).success).toBe(true);
  });
});
