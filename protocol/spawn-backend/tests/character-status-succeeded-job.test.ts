import { describe, expect, it } from "vitest";

import { characterStatus } from "../../src/api/characterMediaSchemas";

const workflow = {
  workflow_id: "wf_1",
  room_id: "room_1",
  revision: 1,
  kind: "image",
  execution_mode: "live",
  state: "succeeded",
  job_id: "job_1",
  stopped: false,
  result_access_allowed: true,
  created_at: "2026-12-15T00:00:00.000Z",
  updated_at: "2026-12-15T00:00:00.000Z",
};

const baseJob = {
  job_id: "job_1",
  revision: 1,
  kind: "image",
  model: "recraft/recraft-v4",
  state: "reserved",
  stopped: false,
  reservation: {
    state: "held",
    held_micro_usd: "1000",
    actual_micro_usd: null as string | null,
  },
  artifact_ids: [] as string[],
  error_code: null,
  cancel_capability: "stop_future_steps_only",
  bank_state: "reserved",
};

function status(workflowState: string, job: typeof baseJob | null) {
  return { workflow: { ...workflow, state: workflowState }, job };
}

describe("characterStatus succeeded workflow", () => {
  it("rejects a succeeded workflow beside an unfinished job", () => {
    for (const state of [
      "reserved",
      "submitting",
      "outcome_unknown",
      "pending",
      "in_progress",
    ]) {
      const result = characterStatus.safeParse(
        status("succeeded", { ...baseJob, state }),
      );
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            path: ["job", "state"],
            message: "succeeded character workflow requires a completed job",
          }),
        );
      }
    }
  });

  it("rejects a succeeded workflow with no job", () => {
    const result = characterStatus.safeParse(status("succeeded", null));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["job", "state"],
          message: "succeeded character workflow requires a completed job",
        }),
      );
    }
  });

  it("accepts a succeeded workflow beside a completed job", () => {
    const result = characterStatus.safeParse(
      status("succeeded", {
        ...baseJob,
        state: "completed",
        reservation: {
          state: "settled",
          held_micro_usd: "1000",
          actual_micro_usd: "1000",
        },
        artifact_ids: ["art_1"],
        bank_state: "settled",
      }),
    );
    expect(result.success).toBe(true);
  });

  it("keeps running, failed, and cancelled workflows readable beside an in-flight job", () => {
    for (const state of ["running", "failed", "cancelled"]) {
      const result = characterStatus.safeParse(
        status(state, { ...baseJob, state: "in_progress" }),
      );
      expect(result.success).toBe(true);
    }
  });
});
