import { describe, expect, it } from "vitest";
import { publishedMetaTemplate } from "../../src/api/roomSchemas";

function makeTemplate(requiredCapabilities: string[]) {
  return {
    template_id: "meta-00" as const,
    template_version: 2 as const,
    name: "Meta Template",
    launch_profile: "dbc-spl-metaplex-dfs-v2" as const,
    required_capabilities: requiredCapabilities,
    source_identity: { name: "Token", symbol: "TKN" },
    configuration: {
      kind: "coding" as const,
      description: "Desc",
      brief: "Brief",
      config: { kind: "coding" as const, language: null, repository_label: null },
    },
    roles: [{ role: "builder" as const, instruction: "Build" }],
    examples: ["Example"],
    export_hash: `sha256:${"a".repeat(64)}`,
  };
}

describe("publishedMetaTemplate required_capabilities uniqueness", () => {
  it("accepts distinct required_capabilities", () => {
    expect(
      publishedMetaTemplate.safeParse(
        makeTemplate(["room.context", "room.artifacts"]),
      ).success,
    ).toBe(true);
  });

  it("rejects duplicate required_capabilities", () => {
    const parsed = publishedMetaTemplate.safeParse(
      makeTemplate(["room.context", "room.context"]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["required_capabilities"],
            message:
              "Duplicate capability in publishedMetaTemplate.required_capabilities",
          }),
        ]),
      );
    }
  });
});
