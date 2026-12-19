import { describe, expect, it } from "vitest";
import {
  buildCreationPlan,
  creationDraftDigest,
  inspectCreationDraft,
  parseCreationDraft,
} from "../../src/features/creation/creationPlan";

const draft = (routeId: string) => ({
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [
    {
      key: "agent-1",
      input: {
        name: "Agent One",
        model_route_id: routeId,
        system_instructions: "Do the work.",
        backstory: "",
        visibility: "private" as const,
      },
    },
  ],
  rooms: [],
  lineage: [],
});

const catalogue = {
  models: [
    {
      route_id: "route-1",
      provider: "fixture",
      model: "fixture-model",
      purpose: "generation" as const,
      enabled: true,
      authorized: true,
      input_token_limit: 1000,
      output_token_limit: 1000,
      pricing_version: "v1",
      configured: true,
      available: true,
      input_micro_usd_per_token: "1",
      output_micro_usd_per_token: "2",
    },
  ],
  room_capabilities: [],
};

describe("creation draft model route id", () => {
  it("trims a padded selection to the route it names", () => {
    const padded = parseCreationDraft(draft("  route-1  "));
    expect(padded).toEqual(parseCreationDraft(draft("route-1")));
    expect(creationDraftDigest(padded)).toBe(
      creationDraftDigest(draft("route-1")),
    );
    expect(buildCreationPlan(padded, "owner-project")).toEqual(
      buildCreationPlan(draft("route-1"), "owner-project"),
    );
    expect(inspectCreationDraft(padded, catalogue)).toEqual([]);
  });

  it("still refuses a blank selection", () => {
    expect(() => parseCreationDraft(draft("   "))).toThrow(
      "INVALID_CREATION_DRAFT",
    );
  });
});
