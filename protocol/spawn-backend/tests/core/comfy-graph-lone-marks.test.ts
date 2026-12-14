import { describe, expect, it } from "vitest";
import { inspectComfyGraph } from "../../src/core/comfy-graph-inspection";

// U+0301 COMBINING ACUTE (Mn) and U+20E3 COMBINING ENCLOSING KEYCAP (Me)
// render as nothing on their own: a graph identifier made only of them
// names no node, class, input or link target.
const LONE_MARKS = ["\u0301", "\u20e3", "\u0301\u20e3"];

describe("inspectComfyGraph lone combining marks", () => {
  it("rejects a node id or class_type of only lone combining marks", () => {
    for (const mark of LONE_MARKS) {
      const byId = inspectComfyGraph(
        JSON.stringify({ [mark]: { class_type: "SaveImage", inputs: {} } }),
      );
      expect(byId.structurally_valid).toBe(false);
      expect(byId.issues.map((i) => i.code)).toContain("INVALID_NODE");
      const byClass = inspectComfyGraph(
        JSON.stringify({ a: { class_type: mark, inputs: {} } }),
      );
      expect(byClass.structurally_valid).toBe(false);
      expect(byClass.issues.map((i) => i.code)).toContain("INVALID_NODE");
    }
  });
  it("rejects an override_display_id, input name or link target of only lone combining marks", () => {
    for (const mark of LONE_MARKS) {
      const byDisplay = inspectComfyGraph(
        JSON.stringify({
          a: { class_type: "SaveImage", inputs: {}, override_display_id: mark },
        }),
      );
      expect(byDisplay.issues.map((i) => i.code)).toContain("INVALID_NODE_METADATA");
      const byInput = inspectComfyGraph(
        JSON.stringify({ a: { class_type: "SaveImage", inputs: { [mark]: 1 } } }),
      );
      expect(byInput.issues.map((i) => i.code)).toContain("INVALID_INPUT_NAME");
      const byLink = inspectComfyGraph(
        JSON.stringify({
          a: { class_type: "SaveImage", inputs: { images: [mark, 0] } },
        }),
      );
      expect(byLink.issues.map((i) => i.code)).toContain("INVALID_LINK");
    }
  });
  it("still accepts marks attached to visible text", () => {
    const report = inspectComfyGraph(
      JSON.stringify({
        "Cafe\u0301": {
          class_type: "SaveImage",
          inputs: { "1\u20e3": ["Cafe\u0301", 0] },
          override_display_id: "Cafe\u0301",
        },
      }),
    );
    const codes = report.issues.map((i) => i.code);
    expect(codes).not.toContain("INVALID_NODE");
    expect(codes).not.toContain("INVALID_NODE_METADATA");
    expect(codes).not.toContain("INVALID_INPUT_NAME");
    expect(codes).not.toContain("INVALID_LINK");
  });
});
