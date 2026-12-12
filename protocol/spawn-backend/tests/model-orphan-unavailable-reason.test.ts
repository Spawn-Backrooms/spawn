import { describe, expect, it } from "vitest";
import { model } from "../../src/api/schemas";

function makeModel(
  available: boolean | undefined,
  unavailable_reason: string | null | undefined,
) {
  return {
    route_id: "route-1",
    provider: "openrouter",
    model: "test-model",
    purpose: "generation" as const,
    enabled: true,
    input_token_limit: 8192,
    output_token_limit: 4096,
    pricing_version: "v1",
    ...(available !== undefined ? { available } : {}),
    ...(unavailable_reason !== undefined ? { unavailable_reason } : {}),
    input_micro_usd_per_token: "1",
    output_micro_usd_per_token: "2",
  };
}

describe("model orphan unavailable_reason consistency", () => {
  it("accepts omitted available when unavailable_reason is absent or null", () => {
    expect(model.safeParse(makeModel(undefined, undefined)).success).toBe(true);
    expect(model.safeParse(makeModel(undefined, null)).success).toBe(true);
    expect(model.safeParse(makeModel(false, "PROVIDER_OFFLINE")).success).toBe(
      true,
    );
  });

  it("rejects an unavailable model with no unavailable_reason", () => {
    for (const reason of [null, undefined, "  "] as const) {
      const parsed = model.safeParse(makeModel(false, reason));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["unavailable_reason"],
              message: "Unavailable model must include an unavailable_reason",
            }),
          ]),
        );
      }
    }
    expect(model.safeParse(makeModel(false, "PROVIDER_OFFLINE")).success).toBe(true);
    expect(model.safeParse(makeModel(true, null)).success).toBe(true);
  });

  it("rejects an unavailable model whose reason renders blank", () => {
    // Same blank-rendering set the room/character capability gates reject
    // (#1618): chars trim() does not strip, so they survived this gate.
    const blankOnly = [
      "\u2800", // U+2800 braille blank
      "\u115F", // U+115F Hangul filler
      "\u1160", // U+1160 Hangul filler
      "\u3164", // U+3164 Hangul filler
      "\uFFA0", // U+FFA0 halfwidth Hangul filler
      "\u200B", // U+200B zero-width space
      "\u200C", // U+200C zero-width non-joiner
      "\u200D", // U+200D zero-width joiner
      "\u2060", // U+2060 word joiner
      "\u00AD", // U+00AD soft hyphen
      "\u034F", // U+034F combining grapheme joiner
      "\u2800\u200B\u200C", // mixed blank-only
    ] as const;
    for (const reason of blankOnly) {
      const parsed = model.safeParse(makeModel(false, reason));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["unavailable_reason"],
              message: "Unavailable model must include an unavailable_reason",
            }),
          ]),
        );
      }
    }
    // Reasons that merely contain blank-rendering chars stay accepted.
    for (const reason of [
      "PROVIDER_OFFLINE",
      "Model \u2800offline",
      "Pro\u2060vider offline",
    ] as const) {
      expect(model.safeParse(makeModel(false, reason)).success).toBe(true);
    }
  });

  it("rejects an orphan unavailable_reason when available is omitted", () => {
    const parsed = model.safeParse(makeModel(undefined, "PROVIDER_OFFLINE"));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["unavailable_reason"],
            message: "unavailable_reason requires available to be specified",
          }),
        ]),
      );
    }
  });
});
