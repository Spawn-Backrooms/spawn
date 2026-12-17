import { describe, expect, it } from "vitest";
import { friendlyRouteName } from "../../src/features/models/modelCatalogue";

describe("friendlyRouteName GPT brand casing", () => {
  it("uppercases GPT when a digit follows it directly in the slug", () => {
    expect(friendlyRouteName({ model: "openai/gpt4o-mini" })).toBe("GPT4o mini");
    expect(friendlyRouteName({ model: "openai/gpt5" })).toBe("GPT5");
  });

  it("keeps the separated spelling and non-brand slugs unchanged", () => {
    expect(friendlyRouteName({ model: "openai/gpt-4o" })).toBe("GPT 4o");
    expect(friendlyRouteName({ model: "anthropic/claude-3.7-sonnet" })).toBe(
      "claude 3.7 sonnet",
    );
    expect(friendlyRouteName({ model: "x/mygpt4o" })).toBe("mygpt4o");
  });
});
