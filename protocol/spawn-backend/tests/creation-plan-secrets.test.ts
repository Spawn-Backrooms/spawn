import { describe, expect, it } from "vitest";
import { parseCreationDraft } from "../../src/features/creation/creationPlan.ts";

const draftWith = (system_instructions: string) => ({
  schema_version: "spawn.creation-draft.v1" as const,
  draft_id: "secret-fence-draft",
  revision: 1,
  agents: [
    {
      key: "agent-1",
      input: {
        name: "Agent One",
        model_route_id: "route-1",
        system_instructions,
        backstory: "",
        visibility: "private" as const,
      },
    },
  ],
  rooms: [],
  lineage: [],
});

describe("creation draft secret fence", () => {
  // Unlabeled credential shapes the backend noSecrets fence refuses; the
  // draft fence claimed to match it but let every one of these through,
  // so export/fork carried the credential verbatim.
  it.each([
    ["bare JWT", "Use eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123 for calls."],
    ["GitHub token", "Token ghp_0123456789abcdefghijklmnopqrstuvwx here."],
    ["GitHub fine-grained PAT", "Token github_pat_0123456789abcdefghij_klmnop here."],
    ["Stripe live key", "Key sk_live_0123456789abcdefghij here."],
    ["AWS key id", "Key AKIA0123456789ABCDEF here."],
    ["Slack token", "Token xoxb-0123456789-abcdefghij here."],
    ["Google API key", "Key AIza0123456789abcdefghijklmnopqrstuvwxy here."],
    ["Basic auth", "Authorization: Basic dXNlcjpwYXNzd29yZA== here."],
    ["client_secret label", "client_secret = abcdefgh12345678 here."],
    ["refresh_token label", "refresh_token: abcdefgh12345678 here."],
  ])("refuses a draft carrying a %s", (_label, instructions) => {
    expect(() => parseCreationDraft(draftWith(instructions))).toThrow(
      "INVALID_CREATION_DRAFT",
    );
  });

  it("keeps benign prose and short dotted strings", () => {
    expect(
      parseCreationDraft(
        draftWith("Summarize v1.2.3 notes; the secret ingredient is patience."),
      ).agents[0]?.input.system_instructions,
    ).toContain("secret ingredient");
  });
});
