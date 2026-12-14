import { describe, expect, it } from "vitest";
import {
  characterConsent,
  characterRequest,
} from "../../src/api/characterMediaSchemas";

const validRequest = {
  kind: "image" as const,
  model: "openai/gpt-image-2.5-sunburst",
  aspect_ratio: "1:1",
  quality: "auto" as const,
  prompt: "Portrait in warm studio light.",
};
const validConsent = {
  mode: "live" as const,
  allow_media_calls: true as const,
  max_budget_micro_usd: "100000",
  allow_reference_disclosure: false,
  allow_result_access: true as const,
};

describe("character media lone combining marks", () => {
  it("refuses a prompt or public work title of only lone combining marks", () => {
    // U+0301 combining acute (Mn), U+20D0 combining left harpoon (Me):
    // without a base character they render as nothing.
    for (const blank of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(
        characterRequest.safeParse({ ...validRequest, prompt: blank })
          .success,
      ).toBe(false);
      expect(
        characterConsent.safeParse({
          ...validConsent,
          public_work_title: blank,
        }).success,
      ).toBe(false);
    }
  });

  it("still accepts marks attached to a base character", () => {
    expect(
      characterRequest.safeParse({ ...validRequest, prompt: "Cafe\u0301" })
        .success,
    ).toBe(true);
    expect(
      characterConsent.safeParse({
        ...validConsent,
        public_work_title: "1\u20e3",
      }).success,
    ).toBe(true);
    expect(characterRequest.safeParse(validRequest).success).toBe(true);
    expect(characterConsent.safeParse(validConsent).success).toBe(true);
  });
});
