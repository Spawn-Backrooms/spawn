import { describe, expect, it } from "vitest";
import { run } from "../../src/api/schemas";

const attempt = (number: number, state = "failed") => ({
  attempt_id: `att_${number}`,
  number,
  state,
  error_code: state === "failed" ? "TIMEOUT" : null,
});

describe("run.attempt_count covers the highest attempt number", () => {
  it("rejects an attempt_count below the highest listed attempt number", () => {
    // Attempts are numbered from 1 (att_1 is number 1, att_2 is number 2),
    // so a listed attempt numbered 5 is the fifth attempt: a run claiming
    // attempt_count 1 (or 4) contradicts its own history, even though the
    // count is not below attempts.length.
    for (const attempt_count of [1, 4]) {
      const parsed = run.safeParse({
        run_id: "run_1",
        revision: 1,
        state: "failed",
        attempt_count,
        attempts: [attempt(5)],
      });
      expect(parsed.success).toBe(false);
      if (!parsed.success)
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["attempt_count"],
              message:
                "run.attempt_count must be at least the highest run.attempts number",
            }),
          ]),
        );
    }
    const parsed = run.safeParse({
      run_id: "run_2",
      revision: 1,
      state: "failed",
      attempt_count: 2,
      attempts: [attempt(1), attempt(3)],
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts counts at or above the highest attempt number", () => {
    // Equal: the listed history ends at the counted attempt. Above: a
    // truncated history may omit later attempts, as before.
    for (const attempt_count of [5, 6]) {
      expect(
        run.safeParse({
          run_id: "run_3",
          revision: 1,
          state: "failed",
          attempt_count,
          attempts: [attempt(5)],
        }).success,
      ).toBe(true);
    }
    expect(
      run.safeParse({
        run_id: "run_4",
        revision: 1,
        state: "succeeded",
        attempt_count: 2,
        attempts: [attempt(1), attempt(2, "succeeded")],
      }).success,
    ).toBe(true);
    // No count stated: the count is derived from the listed history.
    expect(
      run.safeParse({
        run_id: "run_5",
        revision: 1,
        state: "failed",
        attempts: [attempt(1)],
      }).success,
    ).toBe(true);
  });
});
