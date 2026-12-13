import { describe, expect, it } from "vitest";
import { event } from "../../src/api/schemas";

const baseEvent = {
  event_id: "event-1",
  sequence: 1,
  type: "run.started",
  data: {},
};

describe("blank-rendering event identifiers", () => {
  it("rejects actor/run/attempt identifiers that render as nothing", () => {
    for (const field of ["actor_agent_id", "run_id", "attempt_id"] as const) {
      for (const value of ["", "  ", "\u200b", "\u2800", "\u0085"]) {
        const parsed = event.safeParse({ ...baseEvent, [field]: value });
        expect(parsed.success, `${field}=${JSON.stringify(value)}`).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: [field],
                message: `event.${field} must contain visible text when present`,
              }),
            ]),
          );
        }
      }
    }
  });

  it("accepts real identifiers, a null actor, and omission", () => {
    expect(
      event.safeParse({
        ...baseEvent,
        actor_agent_id: "agent-1",
        run_id: "run-1",
        attempt_id: "attempt-1",
      }).success,
    ).toBe(true);
    expect(event.safeParse({ ...baseEvent, actor_agent_id: null }).success).toBe(
      true,
    );
    expect(event.safeParse(baseEvent).success).toBe(true);
  });
});
