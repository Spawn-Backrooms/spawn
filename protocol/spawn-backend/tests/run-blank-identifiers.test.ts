import { describe, expect, it } from "vitest";
import { run } from "../../src/api/schemas";

const baseRun = { run_id: "run-1", revision: 1, state: "running" };

describe("blank-rendering run identifiers", () => {
  it("rejects agent/model-route/attempt identifiers that render as nothing", () => {
    for (const field of ["agent_id", "model_route_id", "attempt_id"] as const) {
      for (const value of ["", "  ", "\u200b", "\u2800", "\u0085"]) {
        const parsed = run.safeParse({ ...baseRun, [field]: value });
        expect(parsed.success, `${field}=${JSON.stringify(value)}`).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: [field],
                message: `run.${field} must contain visible text when present`,
              }),
            ]),
          );
        }
      }
    }
  });

  it("accepts real identifiers and omission", () => {
    expect(
      run.safeParse({
        ...baseRun,
        agent_id: "agent-1",
        model_route_id: "route-1",
        attempt_id: "attempt-1",
      }).success,
    ).toBe(true);
    expect(run.safeParse(baseRun).success).toBe(true);
  });
});
