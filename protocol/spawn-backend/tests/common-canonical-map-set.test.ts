import { createContext, runInContext } from "node:vm";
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

  test("encodes cross-realm Map and Set like same-realm collections", () => {
    const context = createContext({});
    const crossMap = runInContext('new Map([["a", 1]])', context);
    const crossSet = runInContext("new Set([1])", context);
    // Sanity: these really are from another realm, so instanceof fails.
    expect(crossMap instanceof Map).toBe(false);
    expect(crossSet instanceof Set).toBe(false);
    expect(canonical(crossMap)).toBe(canonical(new Map([["a", 1]])));
    expect(canonical(crossSet)).toBe(canonical(new Set([1])));
    expect(canonical(crossMap)).not.toBe(canonical({}));
    expect(canonical(crossSet)).not.toBe(canonical({}));
    expect(hash(crossMap)).not.toBe(hash({}));
    expect(hash(crossSet)).not.toBe(hash({}));
    expect(canonical(runInContext('new Map([["s", new Set([2, 1])]])', context))).toBe('Map[["s",Set[1,2]]]');
    // Encoding neither consumes nor mutates the collection.
    expect(canonical(crossMap)).toBe('Map[["a",1]]');
    expect(crossMap.size).toBe(1);
    expect(canonical(crossSet)).toBe("Set[1]");
    expect(crossSet.size).toBe(1);
    // An impostor with only a spoofed Symbol.toStringTag has no
    // [[MapData]]/[[SetData]] slot and keeps the plain-object encoding.
    expect(canonical({ [Symbol.toStringTag]: "Map" })).toBe(canonical({}));
    expect(canonical({ [Symbol.toStringTag]: "Set" })).toBe(canonical({}));
  });

  test("handles nested collections and rejects cycles", () => {
    expect(canonical({ m: new Map([["s", new Set([2, 1])]]) })).toBe('{"m":Map[["s",Set[1,2]]]}');
    const cyclic = new Map<string, unknown>();
    cyclic.set("self", cyclic);
    expect(() => canonical(cyclic)).toThrow(TypeError);
  });
});
