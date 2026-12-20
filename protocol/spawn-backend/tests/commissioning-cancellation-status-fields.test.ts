import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import { cancellationStatus } from "../src/commissioning/protocol";

describe("cancellationStatus stored transport/review fields", () => {
  it("fails closed on a transport or review value outside the status vocabulary", () => {
    // Phase and budget already fail closed when a stored value only
    // differs from a known token by padding or case. Transport and
    // review are preserved verbatim by every cancellation branch, so
    // "delivered " / "approved " must not be blessed into the returned
    // CommissionStatus either: downstream readers switch on the exact
    // union values and would read neither as delivered nor approved.
    for (const transport of ["delivered ", " delivered", "DELIVERED", "sent", null, 1]) {
      let err: unknown;
      try {
        cancellationStatus(
          { phase: "quoted", budget: "held", authorization: "active", transport, review: "pending" } as never,
          false,
        );
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe("COMMISSION_CONTRACT_INVALID");
      expect((err as DomainError).status).toBe(422);
    }
    for (const review of ["approved ", " approved", "APPROVED", "done", null, 1]) {
      let err: unknown;
      try {
        cancellationStatus(
          { phase: "cancelled", budget: "held", authorization: "active", transport: "delivered", review } as never,
          false,
        );
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe("COMMISSION_CONTRACT_INVALID");
      expect((err as DomainError).status).toBe(422);
    }
  });

  it("preserves valid transport/review values and tolerates their absence on legacy records", () => {
    expect(
      cancellationStatus(
        { phase: "quoted", budget: "held", authorization: "active", transport: "delivered", review: "approved" } as never,
        false,
      ),
    ).toMatchObject({ phase: "cancelled", authorization: "revoked", transport: "delivered", review: "approved" });
    expect(
      cancellationStatus({ phase: "quoted", budget: "reserved", authorization: "granted" } as never, false),
    ).toMatchObject({ phase: "cancelled", authorization: "revoked", budget: "release_pending" });
  });
});
