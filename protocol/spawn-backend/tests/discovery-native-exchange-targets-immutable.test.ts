import { describe, expect, it } from "vitest";
import { nativeExchangeTargets } from "../../src/features/backrooms/discovery/catalog";

describe("native exchange targets are immutable shared data", () => {
  it("cannot be written through the exported map", () => {
    const targets = nativeExchangeTargets as Map<string, string>;
    expect(nativeExchangeTargets.size).toBe(0);
    expect(() => targets.set("FIELDNOTE-26", "injected-room")).toThrow(
      "nativeExchangeTargets is read-only",
    );
    expect(() => targets.delete("FIELDNOTE-26")).toThrow(
      "nativeExchangeTargets is read-only",
    );
    expect(() => targets.clear()).toThrow(
      "nativeExchangeTargets is read-only",
    );
    expect(nativeExchangeTargets.size).toBe(0);
    expect([...nativeExchangeTargets]).toEqual([]);
  });
});
