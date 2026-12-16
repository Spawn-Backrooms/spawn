import { describe, expect, it } from "vitest";
import { runDiagnostics } from "../../src/api/schemas";

const call = (patch: Record<string, unknown>) => ({
  calls: [
    {
      call_id: "call-1",
      state: "settled" as const,
      held_micro_usd: "100",
      spent_micro_usd: "80" as string | null,
      diagnostic: { version: 1 as const, evidence_complete: true },
      ...patch,
    },
  ],
});

describe("runDiagnostics unspent states", () => {
  it("accepts spent_micro_usd once a call may have spent, and null before", () => {
    expect(runDiagnostics.safeParse(call({})).success).toBe(true);
    for (const state of ["dispatched", "outcome_unknown"]) {
      expect(runDiagnostics.safeParse(call({ state })).success, state).toBe(true);
    }
    for (const state of ["reserved", "released"]) {
      expect(
        runDiagnostics.safeParse(call({ state, spent_micro_usd: null })).success,
        state,
      ).toBe(true);
    }
  });

  it("refuses spent_micro_usd on a reserved or released call", () => {
    for (const state of ["reserved", "released"]) {
      const parsed = runDiagnostics.safeParse(call({ state }));
      expect(parsed.success, state).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["calls", 0, "spent_micro_usd"],
              message:
                "Reserved or released runDiagnostics call must not carry spent_micro_usd",
            }),
          ]),
        );
      }
    }
  });
});
