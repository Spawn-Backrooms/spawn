import { describe, expect, it } from "vitest";
import { comfyGraphInspection } from "../../src/api/contentWorkflowSchemas";

function makeInspection(overrides: Record<string, unknown> = {}) {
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
    issues: [
      { severity: "error" as const, code: "EMPTY_GRAPH", message: "Empty." },
    ],
    limitations: ["Offline inspection only."],
    ...overrides,
  };
}

describe("comfyGraphInspection invalid report and count caps", () => {
  it("accepts an invalid report carrying an error issue", () => {
    expect(comfyGraphInspection.safeParse(makeInspection()).success).toBe(true);
  });

  it("rejects structurally_valid=false with no error issue", () => {
    for (const issues of [
      [],
      [{ severity: "warning", code: "UNKNOWN_NODE_CLASS", message: "Unknown." }],
    ]) {
      const parsed = comfyGraphInspection.safeParse(makeInspection({ issues }));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["structurally_valid"] }),
          ]),
        );
      }
    }
  });

  it("rejects node/link counts past the inspector limits", () => {
    expect(
      comfyGraphInspection.safeParse(makeInspection({ node_count: 501 })).success,
    ).toBe(false);
    expect(
      comfyGraphInspection.safeParse(makeInspection({ link_count: 2001 })).success,
    ).toBe(false);
    expect(
      comfyGraphInspection.safeParse(
        makeInspection({ node_count: 500, link_count: 2000 }),
      ).success,
    ).toBe(true);
  });
});
