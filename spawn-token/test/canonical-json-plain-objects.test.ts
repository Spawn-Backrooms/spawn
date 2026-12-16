import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { canonicalJson, LaunchError } from "../src/metadata.js";

describe("canonicalJson plain objects", () => {
  it("canonicalizes a plain object from another realm like a local one", () => {
    // The object branch required the local Object.prototype, so the same
    // JSON data built in another realm (vm context, iframe, worker) was
    // refused NON_CANONICAL_VALUE while the identical local object hashed
    // fine.
    const crossRealm = vm.runInNewContext("({ b: 1, a: { d: 3, c: 2 } })") as unknown;
    expect(canonicalJson(crossRealm)).toBe('{"a":{"c":2,"d":3},"b":1}');
    expect(canonicalJson([crossRealm])).toBe('[{"a":{"c":2,"d":3},"b":1}]');
  });

  it("canonicalizes a null-prototype object by its own data fields", () => {
    const value = Object.assign(Object.create(null) as Record<string, unknown>, { b: 1, a: 2 });
    expect(canonicalJson(value)).toBe('{"a":2,"b":1}');
  });

  it("still refuses class instances and Dates", () => {
    class Box {
      a = 1;
    }
    for (const value of [new Box(), new Date(0), new Map([["a", 1]])]) {
      let caught: unknown;
      try {
        canonicalJson(value);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(LaunchError);
      expect((caught as LaunchError).code).toBe("NON_CANONICAL_VALUE");
    }
  });
});
