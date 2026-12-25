import { describe, expect, it } from "vitest";
import { privateBaySlots } from "../../src/features/backrooms/privateBaySlots";

describe("private bay campus id", () => {
  it("a padded campus id still lists that campus's slots", () => {
    expect(privateBaySlots("  C01  ")).toEqual(privateBaySlots("C01"));
    expect(privateBaySlots(" C01 ").length).toBeGreaterThan(0);
  });

  it("still returns no slots for an unknown or blank campus id", () => {
    expect(privateBaySlots("C99")).toEqual([]);
    expect(privateBaySlots("   ")).toEqual([]);
  });
});
