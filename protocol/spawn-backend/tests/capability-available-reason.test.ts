import { describe, expect, it } from "vitest";
import { capability } from "../../src/api/roomSchemas";

function makeCapability(available: boolean, reason: string | null) {
  return {
    name: "text.generate" as const,
    available,
    reason,
    execution_mode: available ? ("live" as const) : ("disabled" as const),
    requires_confirmation: false,
  };
}

describe("capability available/reason consistency", () => {
  it("accepts available capability with null reason and unavailable capability with a reason", () => {
    expect(capability.safeParse(makeCapability(true, null)).success).toBe(true);
    expect(
      capability.safeParse(makeCapability(false, "Feature disabled")).success,
    ).toBe(true);
  });

  it("rejects an available capability whose execution mode is disabled", () => {
    const parsed = capability.safeParse({
      ...makeCapability(true, null),
      execution_mode: "disabled" as const,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["execution_mode"],
            message:
              "Available capability must not have a disabled execution mode",
          }),
        ]),
      );
    }
    // Non-executing and test modes can still be available; disabled is
    // the unavailable pairing the fixture above already uses.
    for (const execution_mode of ["none", "injected_test", "live"] as const) {
      expect(
        capability.safeParse({ ...makeCapability(true, null), execution_mode })
          .success,
      ).toBe(true);
    }
    expect(
      capability.safeParse(makeCapability(false, "Feature disabled")).success,
    ).toBe(true);
  });

  it("rejects available capability that specifies a non-null reason", () => {
    const parsed = capability.safeParse(
      makeCapability(true, "Feature disabled"),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["reason"],
            message: "Available capability must not include a reason",
          }),
        ]),
      );
    }
  });
});
