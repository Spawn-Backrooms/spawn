import { describe, expect, it } from "vitest";
import { FIXTURE_SCENARIOS } from "../src/trading/fixtures";

describe("fixture scenario vocabulary", () => {
  it("cannot be rewritten through its export", () => {
    expect(Object.isFrozen(FIXTURE_SCENARIOS)).toBe(true);
    expect(() =>
      (FIXTURE_SCENARIOS as unknown as string[]).push("bogus"),
    ).toThrow(TypeError);
    expect(() =>
      (FIXTURE_SCENARIOS as unknown as string[]).splice(0, 1),
    ).toThrow(TypeError);
    expect([...FIXTURE_SCENARIOS]).toEqual([
      "buy",
      "allocate",
      "hold",
      "sell",
      "unavailable",
      "stale-mark",
      "no-route",
    ]);
  });
});
