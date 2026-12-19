import { describe, expect, it } from "vitest";
import {
  creationDraftDigest,
  parseCreationDraft,
} from "../../src/features/creation/creationPlan";

const draft = (shotIds: string[]) => ({
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [],
  rooms: [
    {
      key: "room-1",
      input: {
        kind: "video" as const,
        name: "Video room",
        description: "",
        visibility: "private" as const,
        brief: "",
        config: {
          kind: "video" as const,
          style_notes: "",
          shots: shotIds.map((shot_id) => ({
            shot_id,
            description: "",
            duration_seconds: null,
          })),
        },
      },
      roles: [],
    },
  ],
  lineage: [],
});

describe("creation draft video shot id", () => {
  it("trims a padded shot id to the shot it names", () => {
    const padded = parseCreationDraft(draft(["  shot-1  "]));
    expect(padded).toEqual(parseCreationDraft(draft(["shot-1"])));
    expect(creationDraftDigest(padded)).toBe(
      creationDraftDigest(draft(["shot-1"])),
    );
  });

  it("a padded spelling cannot list the same shot twice", () => {
    expect(() => parseCreationDraft(draft(["shot-1", " shot-1 "]))).toThrow(
      "INVALID_CREATION_DRAFT",
    );
  });

  it("still refuses a blank shot id", () => {
    expect(() => parseCreationDraft(draft(["   "]))).toThrow(
      "INVALID_CREATION_DRAFT",
    );
  });
});
