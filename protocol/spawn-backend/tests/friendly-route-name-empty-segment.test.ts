import { describe, expect, it } from "vitest";
import { friendlyRouteName } from "../../src/features/models/modelCatalogue";

// A route model id whose final segment is empty ("openai/", "/") names no
// model, exactly like the blank-rendering final segments that already fall
// back ("openai/\u2800"). Falling back to the whole id rendered the
// provider and slash ("openai/") as the model name instead.
describe("friendlyRouteName empty final segment", () => {
  it("falls back when the final segment is empty", () => {
    for (const emptySegment of ["openai/", "/", "vendor//", "openai/gpt-5/", ""]) {
      expect(friendlyRouteName({ model: emptySegment })).toBe(
        "Model name unavailable",
      );
    }
  });

  it("trims a padded or separator-led segment before casing", () => {
    expect(friendlyRouteName({ model: "openai/ gpt-4o" })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: "openai/-gpt-4o" })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: "openai/gpt-4o" })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: "anthropic/claude-3.7-sonnet" })).toBe(
      "claude 3.7 sonnet",
    );
  });
});
