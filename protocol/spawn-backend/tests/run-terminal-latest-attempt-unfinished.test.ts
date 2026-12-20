import { describe, expect, it } from "vitest";
import { run } from "../../src/api/schemas";

const makeRun = (state: string, attemptState: string, attemptCount?: number) => ({
  run_id: "run_1",
  revision: 1,
  state,
  ...(attemptCount === undefined ? {} : { attempt_count: attemptCount }),
  attempts: [
    {
      attempt_id: "att_1",
      number: 1,
      state: attemptState,
      error_code: null,
    },
  ],
});

describe("terminal run latest attempt is finished", () => {
  it("rejects a terminal run whose complete history ends in an unfinished attempt", () => {
    for (const state of ["succeeded", "failed", "cancelled"] as const) {
      for (const attemptState of ["queued", "running", "awaiting_input"] as const) {
        const parsed = run.safeParse(makeRun(state, attemptState));
        expect(parsed.success).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["state"],
                message:
                  "run.state must not be terminal while the latest attempt is unfinished",
              }),
            ]),
          );
        }
      }
    }
  });

  it("accepts a terminal run whose latest attempt ended the same way", () => {
    expect(run.safeParse(makeRun("succeeded", "succeeded")).success).toBe(true);
    expect(run.safeParse(makeRun("failed", "failed")).success).toBe(true);
    expect(run.safeParse(makeRun("cancelled", "cancelled")).success).toBe(true);
  });

  it("keeps a truncated history readable: the omitted attempt may be the finished one", () => {
    // attempt_count above the listed history means the actual latest
    // attempt is not in the payload, so an unfinished listed attempt
    // does not contradict the terminal run state.
    expect(run.safeParse(makeRun("succeeded", "running", 2)).success).toBe(true);
  });

  it("keeps an unfinished run with an unfinished latest attempt valid", () => {
    expect(run.safeParse(makeRun("running", "running")).success).toBe(true);
    expect(run.safeParse(makeRun("queued", "queued")).success).toBe(true);
  });
});
