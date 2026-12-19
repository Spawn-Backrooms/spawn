import { describe, expect, it } from "vitest";
import { friendlyRouteName } from "../../src/features/models/modelCatalogue";

describe("friendlyRouteName empty final segment", () => {
  it("reads a route id ending in a slash as no model name", () => {
    expect(friendlyRouteName({ model: "openai/" })).toBe(
      "Model name unavailable",
    );
    expect(friendlyRouteName({ model: "/" })).toBe("Model name unavailable");
    expect(friendlyRouteName({ model: "" })).toBe("Model name unavailable");
  });

  it("still names the final segment of an ordinary route id", () => {
    expect(friendlyRouteName({ model: "openai/gpt-4o" })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: "gpt-4o" })).toBe("GPT 4o");
  });
});
