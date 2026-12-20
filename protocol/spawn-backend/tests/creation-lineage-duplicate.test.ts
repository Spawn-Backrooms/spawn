import { describe, expect, it } from "vitest";
import { parseCreationDraft } from "../../src/features/creation/creationPlan.ts";

const lineageEntry = (digest: string, license: string) => ({
  source_id: "source-draft",
  source_version: 1,
  source_digest: digest.repeat(64),
  license,
  attribution: "fixture",
});
const draft = (lineage: ReturnType<typeof lineageEntry>[]) => ({
  schema_version: "spawn.creation-draft.v1" as const,
  draft_id: "forked-draft",
  revision: 1,
  agents: [
    {
      key: "researcher-1",
      input: {
        name: "researcher-1",
        model_route_id: "route-1",
        system_instructions: "Do the work.",
        backstory: "",
        visibility: "private" as const,
      },
    },
  ],
  rooms: [],
  lineage,
});

describe("parseCreationDraft lineage", () => {
  it("accepts a single lineage entry", () => {
    expect(
      parseCreationDraft(draft([lineageEntry("a", "Apache-2.0")])).lineage,
    ).toHaveLength(1);
  });

  it("refuses one lineage source named twice under different provenance", () => {
    expect(() =>
      parseCreationDraft(
        draft([lineageEntry("a", "Apache-2.0"), lineageEntry("b", "MIT")]),
      ),
    ).toThrow("DUPLICATE_CREATION_LINEAGE");
  });
});
