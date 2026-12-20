import { describe, expect, it, vi } from "vitest";
import { BullRecoveryRuntime } from "../src/external-work/bull-recovery-runtime";

function makeRuntime() {
  const sql = { exec: vi.fn(() => [{ next_sweep_at: 10_000 }]) } as any;
  const queue = {
    wake: vi.fn(() => "queued"),
    nextWakeAt: vi.fn(() => 10_000),
  } as any;
  const source = {
    lookupAgreement: vi.fn(() => ({
      disposition: "eligible",
      orderId: "ord-1",
      roomId: "room-1",
    })),
  } as any;
  const runtime = new BullRecoveryRuntime(sql, queue, source, {
    sweepIntervalMs: 60_000,
    pageIntervalMs: 5_000,
    errorRetryMs: 1_000,
    maxPage: 10,
  });
  return { runtime, queue, source, arm: vi.fn(async () => {}) };
}

describe("BullRecoveryRuntime.hint snapshot validation", () => {
  it("looks up the exact chain and agreementId it validated, even if getters flip afterwards", async () => {
    const { runtime, queue, source, arm } = makeRuntime();
    let chainReads = 0;
    let agreementReads = 0;
    const flipping = {
      event: "agreement.ready",
      get chain() {
        chainReads++;
        return chainReads <= 2 ? "base" : "not-a-chain";
      },
      get agreementId() {
        agreementReads++;
        return agreementReads <= 2 ? "42" : "../foreign";
      },
    };

    expect(await runtime.hint(flipping, 1_000, arm)).toBe("queued");
    expect(source.lookupAgreement).toHaveBeenCalledTimes(1);
    expect(source.lookupAgreement).toHaveBeenCalledWith("base", "42");
    expect(queue.wake).toHaveBeenCalledWith("ord-1", "room-1", 1_000);
  });

  it("ignores a hint whose accessors or proxy traps throw instead of propagating the throw", async () => {
    const { runtime, queue, source, arm } = makeRuntime();
    const throwingGetter = {
      get event() {
        throw new Error("hostile getter");
      },
      chain: "base",
      agreementId: "42",
    };
    const throwingProxy = new Proxy(
      { event: "agreement.ready", chain: "base", agreementId: "42" },
      {
        ownKeys() {
          throw new Error("hostile proxy");
        },
      },
    );

    expect(await runtime.hint(throwingGetter, 1_000, arm)).toBe("ignored");
    expect(await runtime.hint(throwingProxy, 1_000, arm)).toBe("ignored");
    expect(source.lookupAgreement).not.toHaveBeenCalled();
    expect(queue.wake).not.toHaveBeenCalled();
  });

  it("still queues an ordinary valid hint", async () => {
    const { runtime, source, arm } = makeRuntime();
    const valid = {
      event: "agreement.ready",
      chain: "base",
      agreementId: "42",
    };

    expect(await runtime.hint(valid, 1_000, arm)).toBe("queued");
    expect(source.lookupAgreement).toHaveBeenCalledWith("base", "42");
  });
});
