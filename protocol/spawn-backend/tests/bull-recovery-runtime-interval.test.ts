import { describe, expect, it, vi } from "vitest";
import { BullRecoveryRuntime } from "../src/external-work/bull-recovery-runtime";

function runtime(policy: {
  sweepIntervalMs: number;
  pageIntervalMs: number;
  errorRetryMs: number;
  maxPage: number;
}) {
  const updates: unknown[][] = [];
  let nextSweepAt = 0;
  const sql = {
    exec: vi.fn((query: string, ...params: unknown[]) => {
      if (query.startsWith("SELECT next_sweep_at"))
        return [{ next_sweep_at: nextSweepAt }];
      if (query.startsWith("UPDATE bull_obs_runtime")) {
        updates.push(params);
        nextSweepAt = Math.max(nextSweepAt, params[0] as number);
      }
      return [];
    }),
  } as any;
  const queue = {
    nextWakeAt: vi.fn(() => null),
    sweep: vi.fn(() => ({ wrapped: true })),
    claim: vi.fn(() => null),
  } as any;
  const source = { page: vi.fn(() => []) } as any;
  return {
    runtime: new BullRecoveryRuntime(sql, queue, source, policy),
    queue,
    updates,
  };
}

describe("BullRecoveryRuntime interval deadlines", () => {
  it("arms a saturated recovery wake and still does due work when errorRetryMs is the largest accepted interval", async () => {
    const { runtime: recovery, queue } = runtime({
      sweepIntervalMs: 60_000,
      pageIntervalMs: 5_000,
      errorRetryMs: Number.MAX_SAFE_INTEGER,
      maxPage: 10,
    });
    const arm = vi.fn(async (_atMs: number) => {});

    const result = await recovery.tick(
      () => 1_000,
      arm,
      async () => "checked" as const,
    );

    expect(queue.sweep).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ result: "idle", nextAt: 61_000 });
    expect(arm.mock.calls.map(([atMs]) => atMs)).toEqual([
      Number.MAX_SAFE_INTEGER,
      61_000,
    ]);
  });

  it("saturates the next sweep deadline instead of throwing after a wrapped sweep", async () => {
    const { runtime: recovery, updates } = runtime({
      sweepIntervalMs: Number.MAX_SAFE_INTEGER,
      pageIntervalMs: 5_000,
      errorRetryMs: 1_000,
      maxPage: 10,
    });
    const arm = vi.fn(async (_atMs: number) => {});

    const result = await recovery.tick(
      () => 1_000,
      arm,
      async () => "checked" as const,
    );

    expect(updates).toEqual([[Number.MAX_SAFE_INTEGER]]);
    expect(result.nextAt).toBe(Number.MAX_SAFE_INTEGER);
  });
});
