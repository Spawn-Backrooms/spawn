import { describe, expect, it } from "vitest";
import {
  AUTONOMOUS_STRATEGIES,
  autonomousStrategyId,
} from "../src/trading/autonomous-contracts";

describe("autonomous strategy vocabulary", () => {
  it("cannot be rewritten through its export", () => {
    expect(Object.isFrozen(AUTONOMOUS_STRATEGIES)).toBe(true);
    expect(() =>
      (AUTONOMOUS_STRATEGIES as unknown as string[]).push("bogus.v1"),
    ).toThrow(TypeError);
    expect(() =>
      (AUTONOMOUS_STRATEGIES as unknown as string[]).splice(0, 1),
    ).toThrow(TypeError);
    expect([...AUTONOMOUS_STRATEGIES]).toEqual([
      "sentiment-flow.v1",
      "liquidity-recovery.v1",
      "quote-residual.v1",
    ]);
    for (const strategy of AUTONOMOUS_STRATEGIES)
      expect(autonomousStrategyId.safeParse(strategy).success).toBe(true);
    expect(autonomousStrategyId.safeParse("bogus.v1").success).toBe(false);
  });
});
