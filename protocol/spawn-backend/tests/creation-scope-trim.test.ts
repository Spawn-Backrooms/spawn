import { describe, expect, it } from "vitest";
import {
  buildCreationPlan,
  creationDraftDigest,
  forkCreationDraft,
} from "../../src/features/creation/creationPlan";

const draft = {
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [
    {
      key: "agent-1",
      input: {
        name: "Agent One",
        model_route_id: "route-1",
        system_instructions: "Do the work.",
        backstory: "",
        visibility: "private" as const,
      },
    },
  ],
  rooms: [],
  lineage: [],
};

describe("creation scope", () => {
  it("a padded scope builds the identical plan", () => {
    const padded = buildCreationPlan(draft, "  owner-project  ");
    expect(padded.scope).toBe("owner-project");
    expect(padded).toEqual(buildCreationPlan(draft, "owner-project"));
  });

  it("still refuses a blank scope", () => {
    expect(() => buildCreationPlan(draft, "   ")).toThrow(
      "INVALID_CREATION_SCOPE",
    );
  });

  it("a padded grant destination scope forks to that scope", () => {
    const forked = forkCreationDraft(
      draft,
      {
        source_id: "source-1",
        source_version: 1,
        source_digest: creationDraftDigest(draft),
        license: "MIT",
        attribution: "",
        destination_scope: "  owner-project  ",
      },
      { draft_id: "draft-2", scope: "owner-project" },
      { agent_keys: ["agent-1"], room_keys: [] },
    );
    expect(forked.draft_id).toBe("draft-2");
    expect(forked.agents.map((agent) => agent.key)).toEqual(["agent-1"]);
  });
});
