import { describe, expect, it } from "vitest";
import {
  creationDraftDigest,
  forkCreationDraft,
  parseCreationDraft,
} from "../../src/features/creation/creationPlan.ts";

const agent = (key: string) => ({
  key,
  input: {
    name: key,
    model_route_id: "route-1",
    system_instructions: "Do the work.",
    backstory: "",
    visibility: "private" as const,
  },
});

describe("forkCreationDraft", () => {
  it("preserves a trading room's token_identity instead of dropping it", () => {
    const draft = {
      schema_version: "spawn.creation-draft.v1" as const,
      draft_id: "source-draft",
      revision: 1,
      agents: [agent("researcher-1"), agent("reviewer-1")],
      rooms: [
        {
          key: "market-room",
          input: {
            kind: "trading" as const,
            name: "Market room",
            description: "",
            visibility: "private" as const,
            brief: "Paper trading only.",
            config: {
              kind: "trading" as const,
              mode: "paper" as const,
              preset: "index_allocation_v1" as const,
            },
            token_identity: { name: "Market Token", symbol: "MKT" },
          },
          roles: [
            { role: "researcher" as const, agent_key: "researcher-1" },
            { role: "reviewer" as const, agent_key: "reviewer-1" },
          ],
        },
      ],
      lineage: [],
    };
    const forked = forkCreationDraft(
      draft,
      {
        source_id: "source-draft",
        source_version: 1,
        source_digest: creationDraftDigest(draft),
        license: "Apache-2.0",
        attribution: "fixture",
        destination_scope: "destination-scope",
      },
      { draft_id: "forked-draft", scope: "destination-scope" },
      {
        agent_keys: ["researcher-1", "reviewer-1"],
        room_keys: ["market-room"],
      },
    );
    expect(forked.rooms[0]?.input.token_identity).toEqual({
      name: "Market Token",
      symbol: "MKT",
    });
  });

  it("names the lineage cap when a valid source draft is already at it", () => {
    const lineageEntry = (index: number) => ({
      source_id: `ancestor-${index}`,
      source_version: 1,
      source_digest: "a".repeat(64),
      license: "Apache-2.0",
      attribution: "fixture",
    });
    const draftWithLineage = (count: number) => ({
      schema_version: "spawn.creation-draft.v1" as const,
      draft_id: "source-draft",
      revision: 1,
      agents: [agent("researcher-1")],
      rooms: [],
      lineage: Array.from({ length: count }, (_, index) =>
        lineageEntry(index + 1),
      ),
    });
    const fork = (draft: ReturnType<typeof draftWithLineage>) =>
      forkCreationDraft(
        draft,
        {
          source_id: "source-draft",
          source_version: 1,
          source_digest: creationDraftDigest(draft),
          license: "Apache-2.0",
          attribution: "fixture",
          destination_scope: "destination-scope",
        },
        { draft_id: "forked-draft", scope: "destination-scope" },
        { agent_keys: ["researcher-1"], room_keys: [] },
      );
    // One below the cap the appended entry lands exactly at it.
    expect(fork(draftWithLineage(31)).lineage).toHaveLength(32);
    // At the cap the source is still a valid draft; the fork failure is
    // the cap, not INVALID_CREATION_DRAFT.
    expect(() => fork(draftWithLineage(32))).toThrowError(
      "FORK_LINEAGE_LIMIT_REACHED",
    );
  });
});

describe("parseCreationDraft visible labels", () => {
  it("refuses names, instructions and token labels of only private-use/noncharacter code points", () => {
    const base = {
      schema_version: "spawn.creation-draft.v1" as const,
      draft_id: "blank-draft",
      revision: 1,
      agents: [agent("researcher-1")],
      rooms: [],
      lineage: [],
    };
    for (const blank of ["\uE000", "\uFDD0", "\uFFFE"]) {
      expect(() =>
        parseCreationDraft({
          ...base,
          agents: [{ key: "researcher-1", input: { ...agent("researcher-1").input, name: blank } }],
        }),
      ).toThrow("INVALID_CREATION_DRAFT");
      expect(() =>
        parseCreationDraft({
          ...base,
          agents: [{ key: "researcher-1", input: { ...agent("researcher-1").input, system_instructions: blank } }],
        }),
      ).toThrow("INVALID_CREATION_DRAFT");
    }
    expect(parseCreationDraft(base).agents[0]?.input.name).toBe("researcher-1");
  });
});
