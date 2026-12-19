import { describe, expect, it } from "vitest";
import { basePrice } from "../../src/features/models/modelCatalogue";

describe("basePrice padded value", () => {
  it("reads a padded price like the unpadded price", () => {
    expect(basePrice("  -1  ")).toBe("Variable");
    expect(basePrice(" 1.5 ")).toBe(basePrice("1.5"));
    expect(basePrice(" 2 ")).toBe(basePrice("2"));
  });

  it("still reads junk and non-strings as unavailable", () => {
    expect(basePrice(" invalid ")).toBe("Unavailable");
    expect(basePrice("   ")).toBe("Unavailable");
    expect(basePrice(null)).toBe("Unavailable");
  });
});
