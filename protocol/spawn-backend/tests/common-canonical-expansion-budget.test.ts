import { describe, expect, it } from "vitest";
import { canonical, hash } from "../src/common";

describe("canonical expansion budget", () => {
  it("refuses a shared-object DAG instead of expanding it", () => {
    // 22 distinct objects, but the canonical form has 2^21 leaves: on the
    // base code this returns tens of millions of characters.
    let dag: unknown = { v: "x" };
    for (let i = 0; i < 21; i++) dag = { a: dag, b: dag };
    expect(() => canonical(dag)).toThrow(TypeError);
    expect(() => hash(dag)).toThrow(TypeError);
  });

  it("refuses an array repeating one long string", () => {
    const big = "x".repeat(100_000);
    expect(() => canonical(Array(200).fill(big))).toThrow(TypeError);
  });

  it("refuses nesting past the depth cap instead of overflowing the stack", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 2_000; i++) deep = [deep];
    expect(() => canonical(deep)).toThrow(TypeError);
  });

  it("still encodes ordinary, shared, and large legitimate inputs", () => {
    const shared = { b: 2, a: 1 };
    expect(canonical([shared, shared])).toBe(
      '[{"a":1,"b":2},{"a":1,"b":2}]',
    );
    const text = "y".repeat(200_000);
    expect(canonical({ message: text })).toBe(`{"message":"${text}"}`);
    expect(hash({ a: 1 })).toBe(hash({ a: 1 }));
  });
});
