import { describe, expect, it } from "vitest";
import {
  comfyGraphInspection,
  contentWorkflowCatalog,
} from "../../src/api/contentWorkflowSchemas";

const blanks = ["\u2800", "\u115F\u1160", "\u3164", "\u200D", " \u2800 "];

const provider = {
  id: "comfyui",
  name: "ComfyUI",
  delivery: "open_source" as const,
  status: "inspect_only" as const,
  summary: "Study editable node graphs.",
  sources: [{ label: "Docs", url: "https://docs.comfy.org/" }],
};
const catalog = {
  catalog_version: "content-workflows-v1" as const,
  checked_at: "2026-12-08",
  native_presets: ["clip_highlights"],
  providers: [provider],
  modules: [
    {
      id: "m1",
      title: "Module",
      deliverable: "A clip",
      acceptance: "Reviewed",
      status: "not_evaluated" as const,
    },
  ],
};

const inspection = {
  inspection_version: "comfy-inspection-v1" as const,
  format: "comfy-api" as const,
  structurally_valid: true,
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
    { severity: "warning" as const, code: "missing-link", message: "Link 3 has no target." },
  ],
  limitations: ["Offline inspection only."],
};

describe("blank-rendering-only catalog and inspection text", () => {
  it("accepts the valid catalog and inspection", () => {
    expect(contentWorkflowCatalog.safeParse(catalog).success).toBe(true);
    expect(comfyGraphInspection.safeParse(inspection).success).toBe(true);
  });

  it("rejects blank-only catalog fields", () => {
    for (const blank of blanks) {
      expect(
        contentWorkflowCatalog.safeParse({ ...catalog, native_presets: [blank] }).success,
      ).toBe(false);
      for (const field of ["id", "name", "summary"] as const) {
        expect(
          contentWorkflowCatalog.safeParse({
            ...catalog,
            providers: [{ ...provider, [field]: blank }],
          }).success,
        ).toBe(false);
      }
      expect(
        contentWorkflowCatalog.safeParse({
          ...catalog,
          providers: [
            { ...provider, sources: [{ label: blank, url: "https://docs.comfy.org/" }] },
          ],
        }).success,
      ).toBe(false);
      for (const field of ["id", "title", "deliverable", "acceptance"] as const) {
        expect(
          contentWorkflowCatalog.safeParse({
            ...catalog,
            modules: [{ ...catalog.modules[0]!, [field]: blank }],
          }).success,
        ).toBe(false);
      }
    }
  });

  it("rejects blank-only inspection issue and limitation text", () => {
    for (const blank of blanks) {
      expect(
        comfyGraphInspection.safeParse({
          ...inspection,
          issues: [{ ...inspection.issues[0]!, code: blank }],
        }).success,
      ).toBe(false);
      expect(
        comfyGraphInspection.safeParse({
          ...inspection,
          issues: [{ ...inspection.issues[0]!, message: blank }],
        }).success,
      ).toBe(false);
      expect(
        comfyGraphInspection.safeParse({ ...inspection, limitations: [blank] }).success,
      ).toBe(false);
    }
  });

  it("keeps mixed visible text and U+11FF accepted", () => {
    expect(
      contentWorkflowCatalog.safeParse({
        ...catalog,
        providers: [{ ...provider, name: "Comfy\u2800UI" }],
      }).success,
    ).toBe(true);
    expect(
      comfyGraphInspection.safeParse({ ...inspection, limitations: ["\u11FF"] }).success,
    ).toBe(true);
  });
});
