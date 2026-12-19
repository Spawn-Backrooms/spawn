import { describe, expect, it } from "vitest";
import { friendlyRouteName } from "../../src/features/models/modelCatalogue";

describe("friendlyRouteName padded model id", () => {
  it("names a padded route model id like the unpadded id", () => {
    expect(friendlyRouteName({ model: "  openai/gpt-4o  " })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: " anthropic/claude-3.7-sonnet " })).toBe(
      "claude 3.7 sonnet",
    );
  });

  it("still falls back on a blank model id", () => {
    expect(friendlyRouteName({ model: "   " })).toBe("Model name unavailable");
  });
});
