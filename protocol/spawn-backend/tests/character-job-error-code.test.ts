import { describe, expect, it } from "vitest";
import { characterJob } from "../../src/api/characterMediaSchemas";

const validJob = {
  job_id: "job_1",
  revision: 1,
  kind: "image" as const,
  model: "recraft/recraft-v4",
  state: "completed" as const,
  stopped: false,
  reservation: "settled" as const,
  held_micro_usd: "1000",
  actual_micro_usd: "1000",
  artifact_ids: ["art_1"],
  error_code: null,
  cancel_capability: "stop_future_steps_only" as const,
  bank_state: "settled" as const,
};

describe("characterJob error_code coherence", () => {
  it("rejects a failed job with no error_code", () => {
    const parsed = characterJob.safeParse({
      ...validJob,
      state: "failed",
      error_code: null,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(
        parsed.error.issues.some(
          (issue) => issue.path.join(".") === "error_code",
        ),
      ).toBe(true);
    }
  });

  it("rejects blank or blank-rendering-only error codes", () => {
    for (const blank of ["", " ", "\u200b", "\u2800", " \u3164 "]) {
      expect(
        characterJob.safeParse({
          ...validJob,
          state: "failed",
          error_code: blank,
        }).success,
      ).toBe(false);
    }
  });

  it("accepts a failed job with a real code and a completed job with null", () => {
    expect(
      characterJob.safeParse({
        ...validJob,
        state: "failed",
        error_code: "provider_timeout",
      }).success,
    ).toBe(true);
    expect(characterJob.safeParse(validJob).success).toBe(true);
  });
});
