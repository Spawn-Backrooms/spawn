import { describe, expect, it } from "vitest";
import { contentWorkflowCatalog } from "../../src/api/contentWorkflowSchemas";

const baseCatalog = {
  catalog_version: "content-workflows-v1" as const,
  checked_at: "2026-11-11",
  native_presets: ["clip_highlights"],
  providers: [],
  modules: [],
};

describe("contentWorkflowCatalog checked_at validation", () => {
  it("accepts the ISO date the shipped catalog carries and an ISO datetime", () => {
    for (const checked_at of ["2026-11-11", "2026-12-08T00:00:00.000Z"]) {
      expect(
        contentWorkflowCatalog.safeParse({ ...baseCatalog, checked_at }).success,
        checked_at,
      ).toBe(true);
    }
  });

  it("rejects a checked_at that is not a real calendar date or datetime", () => {
    for (const checked_at of [
      "",
      "   ",
      "not-a-date",
      "2026-02-30",
      "2026-13-01",
      "11/11/2026",
      "2026-11-11T25:00:00.000Z",
    ]) {
      const result = contentWorkflowCatalog.safeParse({
        ...baseCatalog,
        checked_at,
      });
      expect(result.success, checked_at).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.path)).toContainEqual([
          "checked_at",
        ]);
      }
    }
  });
});
