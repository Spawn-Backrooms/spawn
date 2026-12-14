import { describe, expect, it } from "vitest";
import { config, researchConfigForWrite } from "../../src/api/roomSchemas";

const research = (questions: string[]) => ({
  kind: "research" as const,
  questions,
  citation_policy: "provided_sources_only" as const,
});

describe("research question lone combining marks", () => {
  it("refuses a new-write question of only lone marks, retained reader unchanged", () => {
    // U+0301 (Mn) / U+20D0 (Me) with no base render as nothing.
    for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(researchConfigForWrite.safeParse(research([blank])).success).toBe(false);
      // Stored rooms keep the original reader grammar.
      expect(config.safeParse(research([blank])).success).toBe(true);
    }
  });

  it("keeps marks on a visible base and spacing marks", () => {
    expect(researchConfigForWrite.safeParse(research(["Cafe\u0301?"])).success).toBe(true);
    expect(researchConfigForWrite.safeParse(research(["1\u20e3?"])).success).toBe(true);
    // U+0903 is Mc (spacing mark): visible on its own, stays valid.
    expect(researchConfigForWrite.safeParse(research(["\u0903"])).success).toBe(true);
  });
});
