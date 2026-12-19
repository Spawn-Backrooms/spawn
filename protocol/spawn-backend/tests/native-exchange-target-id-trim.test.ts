import { describe, expect, it } from "vitest";
import { resolveNativeExchangeTarget } from "../../src/features/backrooms/discovery/catalog";

describe("native exchange target id", () => {
  it("a padded peer id still resolves that peer", () => {
    const directory = new Map([["peer-1", "room-1"]]);
    expect(resolveNativeExchangeTarget("  peer-1  ", directory)).toBe("room-1");
  });

  it("still returns undefined for an unknown or blank peer id", () => {
    const directory = new Map([["peer-1", "room-1"]]);
    expect(resolveNativeExchangeTarget("no-such-peer", directory)).toBeUndefined();
    expect(resolveNativeExchangeTarget("   ", directory)).toBeUndefined();
  });
});
