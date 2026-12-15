import { describe, expect, it } from "vitest";
import { modelUsable } from "../../src/features/agents/validation";
import type { ModelRoute } from "../../src/api/types";

const route = (overrides: Partial<ModelRoute> = {}): ModelRoute => ({
  route_id: "route-1",
  provider: "openrouter",
  model: "test-model",
  purpose: "generation",
  enabled: true,
  authorized: true,
  input_token_limit: 8192,
  output_token_limit: 4096,
  pricing_version: "v1",
  configured: true,
  available: true,
  input_micro_usd_per_token: "1",
  output_micro_usd_per_token: "2",
  ...overrides,
});

describe("modelUsable token limits", () => {
  it("accepts a priced generation route with positive token limits", () => {
    expect(modelUsable(route())).toBe(true);
  });

  it("rejects a route that admits no input or can emit no output", () => {
    expect(modelUsable(route({ input_token_limit: 0 }))).toBe(false);
    expect(modelUsable(route({ output_token_limit: 0 }))).toBe(false);
  });

  it("rejects fractional, negative, and non-finite token limits", () => {
    expect(modelUsable(route({ input_token_limit: 1.5 }))).toBe(false);
    expect(modelUsable(route({ output_token_limit: -1 }))).toBe(false);
    expect(modelUsable(route({ input_token_limit: Number.NaN }))).toBe(false);
    expect(modelUsable(route({ output_token_limit: Number.POSITIVE_INFINITY }))).toBe(false);
  });
});
