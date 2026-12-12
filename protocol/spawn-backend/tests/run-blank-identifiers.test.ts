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

  it("rejects a blank-rendering required run_id", () => {
    for (const value of ["", "  ", "\u200b", "\u2800", "\u0085"]) {
      const parsed = run.safeParse({ ...baseRun, run_id: value });
      expect(parsed.success, `run_id=${JSON.stringify(value)}`).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["run_id"],
              message: "run.run_id must contain visible text",
            }),
          ]),
        );
      }
    }
  });

  it("rejects a blank nested attempt_id that would fill the omitted outer field", () => {
    for (const value of ["", "  ", "\u200b", "\u2800", "\u0085"]) {
      const parsed = run.safeParse({
        ...baseRun,
        attempts: [
          { attempt_id: value, number: 1, state: "running", error_code: null },
        ],
      });
      expect(parsed.success, `attempts[0].attempt_id=${JSON.stringify(value)}`).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["attempts", 0, "attempt_id"],
              message: "run.attempt_id must contain visible text",
            }),
          ]),
        );
      }
    }
  });

  it("fills the omitted outer attempt_id from a valid nested attempt", () => {
    const parsed = run.parse({
      ...baseRun,
      attempts: [
        { attempt_id: "att-1", number: 1, state: "running", error_code: null },
      ],
    });
    expect(parsed.attempt_id).toBe("att-1");
  });
});
