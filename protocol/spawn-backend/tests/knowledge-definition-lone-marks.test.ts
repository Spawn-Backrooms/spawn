import { describe, expect, it } from "vitest";
import {
  AGENT_DEFINITION_VERSION,
  readPortableAgentDefinition,
} from "../src/backroom-privacy/knowledge-definition-transfer";

function makeDefinition(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: AGENT_DEFINITION_VERSION,
    name: "Helper",
    systemInstructions: "Be helpful.",
    backstory: "",
    ...overrides,
  };
}

describe("portable agent definition lone combining marks", () => {
  it("rejects a name or systemInstructions made only of lone combining marks", () => {
    // Mn/Me marks with no base character render as nothing of their own,
    // are not Default_Ignorable and survive trim(), so they passed the
    // required-text check while naming nothing and instructing nothing.
    for (const blank of ["\u0301", "\u20d0", "\u0301\u093c"]) {
      for (const field of ["name", "systemInstructions"] as const) {
        expect(
          () => readPortableAgentDefinition(makeDefinition({ [field]: blank })),
          `${field} ${JSON.stringify(blank)}`,
        ).toThrow("KNOWLEDGE_DEFINITION_IMPORT_REFUSED");
      }
    }
  });

  it("still accepts combining marks on a visible base, stored unchanged", () => {
    const parsed = readPortableAgentDefinition(
      makeDefinition({ name: "cafe\u0301 helper" }),
    );
    expect(parsed.name).toBe("cafe\u0301 helper");
  });
});
