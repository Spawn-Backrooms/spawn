import { describe, expect, it } from "vitest";
import { run } from "../../src/api/schemas";

const base = { run_id: "run_1", revision: 1 };

describe("run awaiting_input clarification", () => {
  it("an awaiting_input run must carry the clarification it is waiting on", () => {
    // clarification is the only field naming what the user is being
    // asked; without it the run waits forever on a question nobody can
    // see or answer.
    expect(run.safeParse({ ...base, state: "awaiting_input" }).success).toBe(false);
    expect(
      run.safeParse({ ...base, state: "awaiting_input", clarification: null }).success,
    ).toBe(false);
    expect(
      run.safeParse({
        ...base,
        state: "awaiting_input",
        clarification: { clarification_id: "clar_1", question: "Which account?" },
      }).success,
    ).toBe(true);
  });

  it("other states keep parsing without a clarification", () => {
    for (const state of ["queued", "running", "succeeded", "failed", "cancelled"] as const) {
      expect(run.safeParse({ ...base, state }).success, state).toBe(true);
    }
  });
});
