import { describe, expect, it } from "vitest";
import {
  exportCreationDraft,
  parseCreationDraft,
} from "../../src/features/creation/creationPlan";

const draftWithBrief = (brief: string) => ({
  schema_version: "spawn.creation-draft.v1",
  draft_id: "draft-1",
  revision: 1,
  agents: [],
  rooms: [
    {
      key: "lab",
      input: {
        kind: "coding",
        name: "Lab",
        description: "",
        visibility: "private",
        brief,
      },
      roles: [],
    },
  ],
  lineage: [],
});

describe("creation draft secret fence matches the backend fence", () => {
  it("refuses unlabeled credential shapes the backend already refuses", () => {
    const secrets = [
      `use ghp_${"A".repeat(36)} for the clone`,
      `use github_pat_${"A".repeat(24)} for the clone`,
      `billing sk_live_${"A".repeat(24)}`,
      `key AKIA${"A".repeat(16)} in the config`,
      `post with xoxb-${"1".repeat(12)}-abcdefgh`,
      `session eyJ${"a".repeat(12)}.${"b".repeat(12)}.${"c".repeat(12)}`,
      "client_secret: abcdefgh1234",
      "refresh_token = abcdefgh1234",
      "'webhook_secret': 'my secret phrase here'",
      "clone https://user:supersecret1@example.com/repo.git",
      "Authorization: Basic dXNlcjpzdXBlcnNlY3JldA==",
    ];
    for (const brief of secrets) {
      expect(() => parseCreationDraft(draftWithBrief(brief)), brief).toThrow(
        "INVALID_CREATION_DRAFT",
      );
      expect(() => exportCreationDraft(draftWithBrief(brief)), brief).toThrow(
        "INVALID_CREATION_DRAFT",
      );
    }
  });

  it("still accepts ordinary briefs and exact placeholders", () => {
    for (const brief of [
      "Build a parser for the public catalogue and cite every source.",
      "password: redacted",
      "client_secret: placeholder",
      "See https://example.com/docs for the public guide.",
      "The asianamericanstudies catalogue lists twenty rooms.",
    ]) {
      expect(parseCreationDraft(draftWithBrief(brief)).rooms[0].input.brief).toBe(
        brief,
      );
    }
  });
});
