import { describe, expect, it } from "vitest";
import {
  creatorDefinition,
  creatorPlanCommand,
} from "../../src/api/creatorPipelineSchemas";

const definition = (name: string) => ({
  version: 1 as const,
  name,
  preset_id: null,
  sources: [],
  nodes: [
    {
      node_id: "gen_1",
      kind: "generate_video" as const,
      prompt: "A scenic sunrise",
      recipe_id: null,
      role_id: null,
      reference_artifact_id: null,
    },
  ],
});

describe("creator pipeline lone combining marks", () => {
  it("refuses a definition name or plan prompt of only lone marks", () => {
    // U+0301 (Mn) / U+20D0 (Me) with no base render as nothing.
    for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(creatorDefinition.safeParse(definition(blank)).success).toBe(false);
      expect(
        creatorPlanCommand.safeParse({ expected_revision: 1, prompt: blank })
          .success,
      ).toBe(false);
    }
  });

  it("keeps marks on a visible base and spacing marks", () => {
    expect(creatorDefinition.safeParse(definition("Cafe\u0301 flow")).success).toBe(true);
    expect(
      creatorPlanCommand.safeParse({ expected_revision: 1, prompt: "1\u20e3 plan" })
        .success,
    ).toBe(true);
    // U+0903 is Mc (spacing mark): visible on its own, stays valid.
    expect(creatorDefinition.safeParse(definition("\u0903")).success).toBe(true);
  });
});
