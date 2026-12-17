import { describe, expect, it } from "vitest";
import { BullObservationQueue } from "../src/external-work/bull-observation-queue";
import { TestSql } from "./sql";

function queue(policy: { spacingMs: number; leaseMs: number; retryMs: number }) {
  const sql = new TestSql();
  return new BullObservationQueue(sql as never, (fn) => sql.transaction(fn), {
    ...policy,
    maxPending: 10,
    maxPendingPerRoom: 10,
  });
}

describe("BullObservationQueue interval deadlines", () => {
  it("claims with saturated lease and spacing deadlines when both accepted intervals are maximal", () => {
    const q = queue({
      spacingMs: Number.MAX_SAFE_INTEGER,
      leaseMs: Number.MAX_SAFE_INTEGER,
      retryMs: 20,
    });
    expect(q.wake("a", "r", 100)).toBe("queued");

    const lease = q.claim(100);

    expect(lease).toEqual({
      orderId: "a",
      roomId: "r",
      generation: 1,
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    expect(q.current(lease!, 101)).toBe(true);
    expect(q.nextWakeAt(101)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("finishes a retry with a saturated due time when the accepted retry interval is maximal", () => {
    const q = queue({
      spacingMs: 10,
      leaseMs: 50,
      retryMs: Number.MAX_SAFE_INTEGER,
    });
    q.wake("a", "r", 100);
    const lease = q.claim(100)!;

    expect(q.finish(lease, 101, { kind: "retry" })).toBe(true);
    expect(q.stats(101).pending).toBe(1);
    expect(q.nextWakeAt(101)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("finishes a throttled observation with a saturated due time for a maximal Retry-After", () => {
    const q = queue({ spacingMs: 10, leaseMs: 50, retryMs: 20 });
    q.wake("a", "r", 100);
    const lease = q.claim(100)!;

    expect(
      q.finish(lease, 101, {
        kind: "throttled",
        retryAfterMs: Number.MAX_SAFE_INTEGER,
      }),
    ).toBe(true);
    expect(q.stats(101).pending).toBe(1);
    expect(q.nextWakeAt(101)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("never issues an already-expired lease at the clock ceiling", () => {
    const ceiling = Number.MAX_SAFE_INTEGER;
    const q = queue({ spacingMs: ceiling, leaseMs: 50, retryMs: 20 });
    expect(q.wake("a", "r", 100)).toBe("queued");
    expect(q.wake("b", "s", 100)).toBe("queued");
    const first = q.claim(100)!;
    expect(q.finish(first, 101, { kind: "observed" })).toBe(true);

    // The advertised wake is the ceiling itself; dispatch ends there, so no
    // lease (which would already be expired) is issued and no state changes.
    expect(q.nextWakeAt(101)).toBe(ceiling);
    expect(q.claim(ceiling)).toBeNull();
    expect(q.claim(ceiling)).toBeNull();
    expect(q.nextWakeAt(ceiling)).toBeNull();
    expect(q.stats(ceiling).pending).toBe(1);
  });
});
