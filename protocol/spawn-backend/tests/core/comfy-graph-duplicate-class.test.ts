import { describe, expect, it } from "vitest";
import { inspectComfyGraph } from "../../src/core/comfy-graph-inspection";
import { comfyGraphInspection } from "../../../src/api/contentWorkflowSchemas";

describe("inspectComfyGraph duplicate-rendering class_type spellings", () => {
  it("emits one class entry per rendering fold so the report round-trips", () => {
    // The report schema folds class_type by NFC, invisible format
    // characters, and whitespace runs when checking for duplicates, so
    // two exact spellings that render as one class must not become two
    // class entries the schema then refuses.
    for (const spellings of [
      ["Foo", "Foo\u200b"],
      ["Foo", "Foo "],
      ["Caf\u00e9", "Cafe\u0301"],
      ["Foo Bar", "Foo  Bar"],
    ]) {
      const graph = {
        a: { class_type: spellings[0], inputs: {} },
        b: { class_type: spellings[1], inputs: {} },
        c: { class_type: "SaveImage", inputs: {} },
      };
      const report = inspectComfyGraph(JSON.stringify(graph));
      expect(comfyGraphInspection.safeParse(report).success).toBe(true);
      const folded = report.classes.filter(
        (entry) => entry.class_type !== "SaveImage",
      );
      expect(folded).toHaveLength(1);
      expect(folded[0]!.node_count).toBe(2);
      expect(report.structurally_valid).toBe(false);
      expect(report.issues.map((entry) => entry.code)).toContain(
        "DUPLICATE_CLASS_TYPE",
      );
    }
  });

  it("keeps distinct classes distinct and valid", () => {
    const report = inspectComfyGraph(
      JSON.stringify({
        a: { class_type: "Foo", inputs: {} },
        b: { class_type: "Bar", inputs: {} },
        c: { class_type: "SaveImage", inputs: {} },
      }),
    );
    expect(comfyGraphInspection.safeParse(report).success).toBe(true);
    expect(report.classes.map((entry) => entry.class_type)).toEqual([
      "Bar",
      "Foo",
      "SaveImage",
    ]);
    expect(report.issues.map((entry) => entry.code)).not.toContain(
      "DUPLICATE_CLASS_TYPE",
    );
  });
});
