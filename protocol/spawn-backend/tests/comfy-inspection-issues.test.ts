import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";
import { inspectComfyGraph } from "../src/core/comfy-graph-inspection";

type Issue = {
  severity: "error" | "warning";
  code: string;
  node_id?: string;
  input?: string;
  message: string;
};

function makeInspection(issues: Issue[]) {
  return {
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
    issues,
    limitations: ["Offline inspection only."],
  };
}

const duplicateIssue: Issue = {
  severity: "warning",
  code: "UNKNOWN_NODE_CLASS",
  node_id: "7",
  message: "Class Foo has no reference signature.",
};

describe("comfyGraphInspection.issues uniqueness", () => {
  it("accepts distinct issues", () => {
    expect(
      comfyGraphInspection.safeParse(
        makeInspection([
          duplicateIssue,
          {
            severity: "warning",
            code: "GRAPH_CYCLE",
            message: "The graph contains a dependency cycle.",
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it("accepts the same code on different nodes", () => {
    expect(
      comfyGraphInspection.safeParse(
        makeInspection([duplicateIssue, { ...duplicateIssue, node_id: "8" }]),
      ).success,
    ).toBe(true);
  });

  it("rejects exact duplicate issues", () => {
    const parsed = comfyGraphInspection.safeParse(
      makeInspection([duplicateIssue, duplicateIssue]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(["issues"]);
    }
  });
});

describe("comfyGraphInspection producer-to-schema", () => {
  it("accepts the inspector report for two blank input names on one node", () => {
    const report = inspectComfyGraph(
      JSON.stringify({
        "7": { class_type: "KSampler", inputs: { "": 0, " ": 0 } },
      }),
    );
    expect(
      report.issues.filter((issue) => issue.code === "INVALID_INPUT_NAME"),
    ).toHaveLength(2);
    const result = comfyGraphInspection.safeParse(report);
    expect(
      result.success
        ? []
        : result.error.issues.map(({ path, message }) => ({ path, message })),
    ).toEqual([]);
  });

  it("accepts distinct diagnostics when a node ID or input name contains a NUL", () => {
    const report = inspectComfyGraph(
      JSON.stringify({
        "a\u0000b": {
          class_type: "KSampler",
          inputs: { c: ["missing", 0] },
        },
        a: {
          class_type: "KSampler",
          inputs: { "b\u0000c": ["missing", 0] },
        },
      }),
    );
    expect(
      report.issues.filter((issue) => issue.code === "DANGLING_LINK"),
    ).toHaveLength(2);
    const result = comfyGraphInspection.safeParse(report);
    expect(
      result.success
        ? []
        : result.error.issues.map(({ path, message }) => ({ path, message })),
    ).toEqual([]);
  });
});
