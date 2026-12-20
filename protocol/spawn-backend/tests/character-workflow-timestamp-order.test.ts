import { describe, expect, it } from "vitest";
import { characterWorkflow } from "../../src/api/characterMediaSchemas";

const wf = (created_at: string, updated_at: string) => ({
  workflow_id: "wf_1",
  room_id: "room_1",
  revision: 1,
  kind: "image" as const,
  state: "succeeded" as const,
  execution_mode: "live" as const,
  job_id: null,
  stopped: false,
  result_access_allowed: true,
  created_at,
  updated_at,
});

describe("characterWorkflow timestamp order", () => {
  it("refuses an updated_at earlier than created_at", () => {
    expect(
      characterWorkflow.safeParse(
        wf("2026-12-16T10:00:00Z", "2026-12-16T09:59:59Z"),
      ).success,
    ).toBe(false);
    expect(
      characterWorkflow.safeParse(
        wf("2026-12-16T10:00:00+07:00", "2026-12-16T02:00:00Z"),
      ).success,
    ).toBe(false);
  });

  it("keeps equal and later updates, and non-date text, valid", () => {
    expect(
      characterWorkflow.safeParse(
        wf("2026-12-16T10:00:00Z", "2026-12-16T10:00:00Z"),
      ).success,
    ).toBe(true);
    expect(
      characterWorkflow.safeParse(
        wf("2026-12-16T10:00:00Z", "2026-12-16T10:00:01Z"),
      ).success,
    ).toBe(true);
    expect(characterWorkflow.safeParse(wf("soon", "later")).success).toBe(
      true,
    );
  });
});
