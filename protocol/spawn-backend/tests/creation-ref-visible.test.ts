import { describe, expect, it } from "vitest";
import {
  buildCreationPlan,
  parseCreationDraft,
} from "../../src/features/creation/creationPlan.ts";

const draft = (model_route_id: string) => ({
  schema_version: "spawn.creation-draft.v1" as const,
  draft_id: "draft-1",
  revision: 1,
  agents: [
    {
      key: "researcher-1",
      input: {
        name: "Researcher",
        model_route_id,
        system_instructions: "Do the work.",
        backstory: "",
        visibility: "private" as const,
      },
    },
  ],
  rooms: [],
  lineage: [],
});

describe("creation reference fields", () => {
  it("refuses a model_route_id of only blank-rendering code points", () => {
    for (const blank of ["", "\uE000", "\uFFFE", "\u0301", "\u200B", "  "])
      expect(() => parseCreationDraft(draft(blank))).toThrow();
  });

  it("refuses a blank-rendering creation scope", () => {
    for (const blank of ["\uE000", "\uFFFE", "  "])
      expect(() => buildCreationPlan(draft("route-1"), blank)).toThrow();
  });

  it("accepts visible references", () => {
    expect(parseCreationDraft(draft("route-1")).agents[0]?.input.model_route_id).toBe("route-1");
    expect(buildCreationPlan(draft("route-1"), "scope-1").scope).toBe("scope-1");
  });
});
