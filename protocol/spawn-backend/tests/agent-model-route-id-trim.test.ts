import { describe, expect, it } from "vitest";
import { validateAgent } from "../../src/features/agents/validation";
import type { CreateAgentInput, ModelRoute } from "../../src/api/types";

const model: ModelRoute = {
  route_id: "route-1",
  provider: "provider",
  model: "model",
  purpose: "generation",
  enabled: true,
  input_token_limit: 1024,
  output_token_limit: 1024,
  pricing_version: "v1",
  input_micro_usd_per_token: 1,
  output_micro_usd_per_token: 1,
};

function input(modelRouteId: string): CreateAgentInput {
  return {
    name: "Agent",
    model_route_id: modelRouteId,
    system_instructions: "Help out",
    backstory: "",
    visibility: "private",
  };
}

describe("agent model route id", () => {
  it("a padded model route id still selects that route", () => {
    expect(validateAgent(input("  route-1  "), [model])).toEqual({});
  });

  it("still refuses an unknown or blank model route id", () => {
    expect(validateAgent(input(" no-such-route "), [model]).model_route_id).toBe(
      "Choose an enabled, configured and priced generation model",
    );
    expect(validateAgent(input("   "), [model]).model_route_id).toBe(
      "Choose an enabled, configured and priced generation model",
    );
  });
});
