import { describe, expect, it } from "vitest";
import { contentWorkflowSaveCommand } from "../../src/api/contentWorkflowSchemas";

const base = {
  source_run_id: "run-1",
  expected_run_revision: 1,
  expected_room_revision: 1,
  name: "Hero shots",
  summary: "",
  tags: ["hero"],
};

describe("content workflow save lone combining marks", () => {
  it("refuses a name or tag of only lone combining marks", () => {
    expect(contentWorkflowSaveCommand.safeParse({ ...base, name: "\u0301" }).success).toBe(false);
    expect(contentWorkflowSaveCommand.safeParse({ ...base, name: "\u20d0" }).success).toBe(false);
    expect(contentWorkflowSaveCommand.safeParse({ ...base, tags: ["\u0301"] }).success).toBe(false);
  });

  it("keeps marks attached to a base character", () => {
    expect(contentWorkflowSaveCommand.safeParse({ ...base, name: "Cafe\u0301 shots", tags: ["1\u20e3"] }).success).toBe(true);
  });
});
