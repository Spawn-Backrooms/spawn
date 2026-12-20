import { describe, expect, it } from "vitest";
import {
  friendlyRouteName,
  type ModelCatalogue,
} from "../../src/features/models/modelCatalogue";

const catalogue = {
  models: [
    { id: "anthropic/claude-3.7-sonnet", display: { name: "Claude 3.7 Sonnet" } },
    { id: "openai/gpt-4o", display: { name: "GPT-4o" } },
  ],
} as unknown as ModelCatalogue;

describe("friendlyRouteName catalogue variant suffix", () => {
  it("names a :free/:batch route from its catalogue base model, keeping the suffix", () => {
    expect(
      friendlyRouteName({ model: "anthropic/claude-3.7-sonnet:free" }, catalogue),
    ).toBe("Claude 3.7 Sonnet:free");
    expect(friendlyRouteName({ model: "openai/gpt-4o:batch" }, catalogue)).toBe(
      "GPT-4o:batch",
    );
  });

  it("still prefers an exact catalogue entry and falls back without a base match", () => {
    expect(friendlyRouteName({ model: "openai/gpt-4o" }, catalogue)).toBe("GPT-4o");
    expect(friendlyRouteName({ model: "unknown/model-x:free" }, catalogue)).toBe(
      "model x:free",
    );
    expect(friendlyRouteName({ model: "anthropic/claude-3.7-sonnet:free" })).toBe(
      "claude 3.7 sonnet:free",
    );
  });
});
