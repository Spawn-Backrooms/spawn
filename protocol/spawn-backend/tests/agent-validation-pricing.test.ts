import { describe, expect, it } from "vitest";
import { modelUsable, validateAgent } from "../../src/features/agents/validation";
import type { ModelRoute } from "../../src/api/types";

const route: ModelRoute = {
  route_id: "route-1",
  provider: "openai",
  model: "gpt-5",
  purpose: "generation",
  enabled: true,
  input_token_limit: 1000,
  output_token_limit: 1000,
  pricing_version: "v1",
  input_micro_usd_per_token: "1.25",
  output_micro_usd_per_token: "10",
};
const input = {
  name: "Agent",
  model_route_id: "route-1",
  system_instructions: "Help.",
  backstory: "",
  visibility: "public" as const,
};

describe("agent model pricing eligibility", () => {
  it("accepts a visibly versioned route with exact decimal rates, including zero", () => {
    expect(modelUsable(route)).toBe(true);
    expect(modelUsable({ ...route, input_micro_usd_per_token: "0" })).toBe(true);
    expect(validateAgent(input, [route])).toEqual({});
  });

  it("refuses a blank-rendering pricing version", () => {
    for (const pricing_version of ["", "   ", "\u200b", "\u2800"]) {
      expect(modelUsable({ ...route, pricing_version })).toBe(false);
      expect(validateAgent(input, [{ ...route, pricing_version }]))
        .toHaveProperty("model_route_id");
    }
  });

  it("refuses variable or junk rates that cannot meter a run", () => {
    for (const rate of ["-1", "-0.5", "abc", "", "1.2.3", " 1.25"]) {
      expect(modelUsable({ ...route, input_micro_usd_per_token: rate })).toBe(false);
      expect(modelUsable({ ...route, output_micro_usd_per_token: rate })).toBe(false);
    }
  });
});
