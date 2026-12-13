import { describe, expect, it } from "vitest";
import { providerDisplaySchema } from "../../src/features/models/providerDisplaySchema";

const BLANK = ["", "   ", "\u200b", "\u2800", "\u0085", "\u0007", "\uFFF9", "\u{13430}"];

function makeDisplay(overrides: Record<string, unknown> = {}) {
  return {
    model_selection_id: "vendor/model-v1",
    name: "Model v1",
    output_modalities: ["text"],
    input_usd_per_million_tokens: "1.00",
    output_usd_per_million_tokens: "2.00",
    token_price_status: "known" as const,
    has_conditional_pricing: false,
    additional_price_dimensions: [] as string[],
    additional_prices: [] as unknown[],
    ...overrides,
  };
}

describe("provider display visible text", () => {
  it("accepts a visible name, modality and price dimension", () => {
    expect(providerDisplaySchema.safeParse(makeDisplay()).success).toBe(true);
    expect(
      providerDisplaySchema.safeParse(
        makeDisplay({
          additional_price_dimensions: ["video_output"],
          additional_prices: [
            { dimension: "video_output", unit: null, usd_per_unit: null, status: "price_unavailable" },
          ],
        }),
      ).success,
    ).toBe(true);
  });

  it("preserves the blank-name fallback and empty-modality compatibility", () => {
    // A blank-rendering name parses and renders as the
    // "Model name unavailable" fallback; only a truly empty name is refused.
    for (const blank of BLANK.slice(1)) {
      expect(providerDisplaySchema.safeParse(makeDisplay({ name: blank })).success).toBe(true);
    }
    expect(providerDisplaySchema.safeParse(makeDisplay({ name: "" })).success).toBe(false);
    expect(
      providerDisplaySchema.safeParse(makeDisplay({ output_modalities: [""] })).success,
    ).toBe(true);
  });

  it("rejects a blank-rendering modality or price dimension", () => {
    for (const blank of BLANK.slice(1)) {
      expect(
        providerDisplaySchema.safeParse(makeDisplay({ output_modalities: [blank] })).success,
      ).toBe(false);
      expect(
        providerDisplaySchema.safeParse(
          makeDisplay({
            additional_price_dimensions: [blank],
            additional_prices: [
              { dimension: blank, unit: null, usd_per_unit: null, status: "price_unavailable" },
            ],
          }),
        ).success,
      ).toBe(false);
    }
  });
});
