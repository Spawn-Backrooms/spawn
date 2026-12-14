import { describe, expect, it } from "vitest";
import {
  metaTemplateProvenance,
  publishedMetaTemplate,
} from "../../src/api/roomSchemas";

const hash = `sha256:${"a".repeat(64)}`;
// U+0301 combining acute (Mn), U+20D0 combining harpoon (Me):
// without a base character they render as nothing.
const LONE = ["\u0301", "\u20d0", "\u0301\u20d0"];

function makeTemplate(overrides: Record<string, unknown> = {}) {
  return {
    template_id: "meta-00" as const,
    template_version: 2 as const,
    name: "META-00",
    launch_profile: "dbc-spl-metaplex-dfs-v2" as const,
    required_capabilities: ["coding"],
    source_identity: { name: "Real Token", symbol: "REAL" },
    configuration: {
      kind: "coding" as const,
      description: "Desc",
      brief: "Brief",
      config: { kind: "coding" as const, language: null, repository_label: null },
    },
    roles: [{ role: "builder" as const, instruction: "Build it" }],
    examples: ["Example"],
    export_hash: hash,
    ...overrides,
  };
}

function makeProvenance(overrides: Record<string, unknown> = {}) {
  return {
    room_id: "room-1",
    owner_id: "owner-1",
    project_id: "project-1",
    template_id: "meta-00" as const,
    template_version: 2 as const,
    export_hash: hash,
    source_identity: { name: "Real Token", symbol: "REAL" },
    launch_profile: "dbc-spl-metaplex-dfs-v2" as const,
    provisioning: "ready" as const,
    export_snapshot: makeTemplate(),
    ...overrides,
  };
}

describe("META-00 text of only lone combining marks", () => {
  it("refuses lone-marks provenance identifiers and source identity", () => {
    for (const blank of LONE) {
      for (const field of ["room_id", "owner_id", "project_id"] as const) {
        expect(
          metaTemplateProvenance.safeParse(makeProvenance({ [field]: blank }))
            .success,
          `${field}=${JSON.stringify(blank)}`,
        ).toBe(false);
      }
      for (const field of ["name", "symbol"] as const) {
        const source_identity = { name: "Real Token", symbol: "REAL", [field]: blank };
        expect(
          metaTemplateProvenance.safeParse(
            makeProvenance({
              source_identity,
              export_snapshot: makeTemplate({ source_identity }),
            }),
          ).success,
        ).toBe(false);
      }
    }
  });

  it("refuses lone-marks published template text fields", () => {
    for (const blank of LONE) {
      const cases: Array<Record<string, unknown>> = [
        { name: blank },
        { required_capabilities: [blank] },
        { source_identity: { name: blank, symbol: "REAL" } },
        { source_identity: { name: "Real Token", symbol: blank } },
        {
          configuration: {
            kind: "coding",
            description: blank,
            brief: "Brief",
            config: { kind: "coding", language: null, repository_label: null },
          },
        },
        {
          configuration: {
            kind: "coding",
            description: "Desc",
            brief: blank,
            config: { kind: "coding", language: null, repository_label: null },
          },
        },
        { roles: [{ role: "builder", instruction: blank }] },
        { examples: [blank] },
      ];
      for (const overrides of cases) {
        expect(publishedMetaTemplate.safeParse(makeTemplate(overrides)).success).toBe(
          false,
        );
      }
    }
  });

  it("accepts marks attached to a base character", () => {
    expect(
      metaTemplateProvenance.safeParse(makeProvenance({ room_id: "room-e\u0301" }))
        .success,
    ).toBe(true);
    expect(
      publishedMetaTemplate.safeParse(makeTemplate({ name: "META-e\u0301" })).success,
    ).toBe(true);
  });
});
