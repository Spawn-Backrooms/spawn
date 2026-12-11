import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import { cancellationStatus } from "../src/commissioning/protocol";
import type { CommissionStatus } from "../src/commissioning/contracts";

const status = (patch: Record<string, unknown>): CommissionStatus =>
  ({
    phase: "quoted",
    transport: "delivered",
    authorization: "active",
    budget: "held",
    review: "pending",
    ...patch,
  }) as CommissionStatus;

function capture(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("cancellationStatus refuses status values outside the contract enums", () => {
  it("does not let a misspelled delivered phase be cancelled", () => {
    for (const phase of ["delivered ", "Delivered", "executingg", "unknown_phase"]) {
      const err = capture(() => cancellationStatus(status({ phase }), false));
      expect(err).toBeInstanceOf(DomainError);
      expect(err).toMatchObject({ code: "COMMISSION_CONTRACT_INVALID", status: 422 });
    }
  });

  it("does not move a misspelled settled budget to release_pending", () => {
    for (const budget of ["settled ", "Settled", "heldx"]) {
      const err = capture(() => cancellationStatus(status({ budget }), false));
      expect(err).toBeInstanceOf(DomainError);
      expect(err).toMatchObject({ code: "COMMISSION_CONTRACT_INVALID", status: 422 });
    }
  });


  it("still cancels sound statuses, including the legacy running phase", () => {
    expect(cancellationStatus(status({}), false)).toMatchObject({
      phase: "cancelled",
      authorization: "revoked",
      budget: "release_pending",
    });
    expect(cancellationStatus(status({ phase: "running", budget: "reserved" }), false)).toMatchObject({
      phase: "cancel_pending",
      budget: "reserved",
    });
    expect(() => cancellationStatus(status({ phase: "delivered", budget: "settled" }), false)).toThrow(
      expect.objectContaining({ code: "ALREADY_DELIVERED" }),
    );
    expect(cancellationStatus(status({ phase: "cancelled", budget: "released" }), false)).toMatchObject({
      phase: "cancelled",
      budget: "released",
    });
  });
});
