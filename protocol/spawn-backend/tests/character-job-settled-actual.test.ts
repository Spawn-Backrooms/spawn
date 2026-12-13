import { describe, expect, it } from "vitest";
import { characterJob } from "../../src/api/characterMediaSchemas";

const settledJob = {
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

describe("characterJob settled reservation carries its actual amount", () => {
  it("accepts a settled job with an actual amount, and an unsettled job without one", () => {
    expect(characterJob.safeParse(settledJob).success).toBe(true);
    expect(
      characterJob.safeParse({
        ...settledJob,
        state: "in_progress",
        reservation: "held",
        actual_micro_usd: null,
        artifact_ids: [],
        bank_state: "reserved",
      }).success,
    ).toBe(true);
  });

  it("rejects a settled reservation with no actual amount", () => {
    const parsed = characterJob.safeParse({
      ...settledJob,
      actual_micro_usd: null,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["actual_micro_usd"],
            message:
              "Settled character job reservation must carry actual_micro_usd",
          }),
        ]),
      );
    }
  });

  it("rejects a bank-settled job with no actual amount even while the reservation still reads held", () => {
    const parsed = characterJob.safeParse({
      ...settledJob,
      reservation: "held",
      actual_micro_usd: null,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["actual_micro_usd"] }),
        ]),
      );
    }
  });
});
