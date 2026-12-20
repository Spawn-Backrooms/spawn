import { describe, expect, it } from "vitest";
import { canonicalJson, LaunchError } from "../src/metadata.js";

describe("canonicalJson separator budget", () => {
  it("charges array brackets and commas against the character budget", () => {
    // 90,000 nine-character strings charge 11 encoded characters each
    // (990,000, inside the 1,000,000 budget), but the canonical output is
    // 1,080,001 characters once the brackets and 89,999 commas are counted.
    const shared = "x".repeat(9);
    let caught: unknown;
    try {
      canonicalJson(Array.from({ length: 90_000 }, () => shared));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LaunchError);
    expect((caught as LaunchError).code).toBe("NON_CANONICAL_VALUE");
  });

  it("charges object braces and commas against the character budget", () => {
    // Each entry charges 10 characters (an eight-character encoded key, its
    // colon and a one-digit value), so 95,000 entries charge 950,000 while
    // materializing 1,045,001 characters with braces and commas.
    const value: Record<string, number> = {};
    for (let i = 0; i < 95_000; i++) {
      value[`k${String(i).padStart(5, "0")}`] = 1;
    }
    let caught: unknown;
    try {
      canonicalJson(value);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LaunchError);
    expect((caught as LaunchError).code).toBe("NON_CANONICAL_VALUE");
  });

  it("still canonicalizes containers whose separators fit the budget", () => {
    // 83,333 nine-character strings materialize 999,997 characters in total,
    // separators included, so the array stays inside the budget.
    const shared = "x".repeat(9);
    expect(
      canonicalJson(Array.from({ length: 83_333 }, () => shared)).length,
    ).toBe(999_997);
    expect(canonicalJson({ a: [1, 2], b: "x" })).toBe(
      '{"a":[1,2],"b":"x"}',
    );
  });
});
