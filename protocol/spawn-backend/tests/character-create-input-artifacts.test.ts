import { describe, expect, it } from "vitest";
import { characterCreate } from "../../src/api/characterMediaSchemas";

const pin = {
  artifact_id: "art_9",
  owner_id: "owner_1",
  project_id: "proj_1",
  sha256: "a".repeat(64),
  mime_type: "image/png" as const,
};

function makeCreate(inputArtifactIds: string[]) {
  return {
    expected_room_revision: 1,
    role_id: "role_1",
    client_key: "key_1",
    request: {
      kind: "image" as const,
      model: "openai/gpt-image-2.5-sunburst",
      aspect_ratio: "1:1",
      quality: "auto" as const,
      prompt: "Portrait in warm studio light.",
      input_references: [
        { type: "image" as const, role: "identity" as const, artifact: pin },
      ],
    },
    consent: {
      mode: "live" as const,
      allow_media_calls: true as const,
      max_budget_micro_usd: "100000",
      allow_reference_disclosure: true,
      allow_result_access: true as const,
    },
    context_ids: [],
    input_artifact_ids: inputArtifactIds,
  };
}

describe("characterCreate declared inputs", () => {
  it("accepts a create whose declared inputs include the pinned reference", () => {
    expect(characterCreate.safeParse(makeCreate(["art_1", "art_9"])).success).toBe(
      true,
    );
  });

  it("rejects a create that pins a reference it does not declare as an input", () => {
    const parsed = characterCreate.safeParse(makeCreate(["art_1"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["input_artifact_ids"],
            message:
              "input_artifact_ids must include every reference artifact pinned in request",
          }),
        ]),
      );
    }
  });
});
