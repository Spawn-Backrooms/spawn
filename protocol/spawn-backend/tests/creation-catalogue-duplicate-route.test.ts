import { describe, expect, it } from "vitest";
import type { ModelRoute } from "../../src/api/types";
import { validateAgent } from "../../src/features/agents/validation";
import { inspectCreationDraft } from "../../src/features/creation/creationPlan";

const route = (overrides: Partial<ModelRoute> = {}): ModelRoute => ({
  route_id: "route-1",
  provider: "fixture",
  model: "fixture/model-1",
  purpose: "generation",
  enabled: true,
  authorized: true,
  input_token_limit: 8192,
  output_token_limit: 1024,
  pricing_version: "v1",
  configured: true,
  available: true,
  input_micro_usd_per_token: "1",
  output_micro_usd_per_token: "2",
  ...overrides,
});

const input = {
  name: "Critic",
  model_route_id: "route-1",
  system_instructions: "Do the work.",
  backstory: "",
  visibility: "private" as const,
};

const draft = {
  schema_version: "spawn.creation-draft.v1" as const,
  draft_id: "draft-1",
  revision: 1,
  agents: [{ key: "critic", input }],
  rooms: [],
  lineage: [],
};

describe("duplicate catalogue route entries", () => {
  it("a stale duplicate ahead of the usable route does not shadow it", () => {
    const models = [route({ enabled: false, available: false }), route()];
    expect(validateAgent(input, models)).toEqual({});
    expect(
      inspectCreationDraft(draft, { models, room_capabilities: [] }),
    ).toEqual([]);
  });

  it("still refuses when no entry for the route is usable", () => {
    const models = [route({ enabled: false }), route({ available: false })];
    expect(validateAgent(input, models).model_route_id).toBeDefined();
    expect(
      inspectCreationDraft(draft, { models, room_capabilities: [] }).map(
        (issue) => issue.code,
      ),
    ).toEqual(["MODEL_UNAVAILABLE"]);
  });
});
