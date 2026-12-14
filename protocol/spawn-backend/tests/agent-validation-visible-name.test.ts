import { describe, expect, it } from "vitest";
import { validateAgent } from "../../src/features/agents/validation";

const model = {
  route_id: "route-1", provider: "p", model: "m", purpose: "generation", enabled: true,
  input_token_limit: 1000, output_token_limit: 1000, pricing_version: "v1",
  input_micro_usd_per_token: 1, output_micro_usd_per_token: 1,
} as never;
const input = (patch: Record<string, unknown>) => ({
  name: "Helper", model_route_id: "route-1", system_instructions: "Be helpful.",
  backstory: "", visibility: "private", ...patch,
}) as never;

describe("validateAgent visible name and instructions", () => {
  it("refuses a name made only of blank-rendering characters", () => {
    expect(validateAgent(input({ name: "\u200b\u200d" }), [model]).name).toBe("Name is required");
    expect(validateAgent(input({ name: "\u0301" }), [model]).name).toBe("Name is required");
    expect(validateAgent(input({ name: "\uFFFC" }), [model]).name).toBe("Name is required");
  });
  it("refuses instructions made only of blank-rendering characters", () => {
    expect(validateAgent(input({ system_instructions: "\u200b \u2800" }), [model]).system_instructions)
      .toBe("Instructions are required");
    expect(validateAgent(input({ system_instructions: "\u0301\u0301" }), [model]).system_instructions)
      .toBe("Instructions are required");
  });
  it("accepts visible text with joiners and combining marks", () => {
    expect(validateAgent(input({ name: "cafe\u0301 helper" }), [model])).toEqual({});
  });
});
