import { describe, expect, test } from "vitest";
import { canonical, hash } from "../src/common.ts";

describe("canonical Map/Set", () => {
  test("does not collapse Map and Set contents to an empty object", () => {
    expect(canonical(new Map([["a", 1]]))).toBe('Map[["a",1]]');
    expect(canonical(new Set([1]))).toBe("Set[1]");
    expect(canonical(new Map())).not.toBe(canonical({}));
    expect(canonical(new Set())).not.toBe(canonical(new Map()));
    expect(hash(new Map([["a", 1]]))).not.toBe(hash({}));
  });

  test("is insertion-order independent", () => {
    expect(canonical(new Map([["b", 2], ["a", 1]]))).toBe(canonical(new Map([["a", 1], ["b", 2]])));
    expect(canonical(new Set([2, 1]))).toBe(canonical(new Set([1, 2])));
  });

  test("handles nested collections and rejects cycles", () => {
    expect(canonical({ m: new Map([["s", new Set([2, 1])]]) })).toBe('{"m":Map[["s",Set[1,2]]]}');
    const cyclic = new Map<string, unknown>();
    cyclic.set("self", cyclic);
    expect(() => canonical(cyclic)).toThrow(TypeError);
  });
});
