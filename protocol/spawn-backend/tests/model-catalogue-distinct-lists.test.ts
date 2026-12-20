import { describe, expect, it } from "vitest";
import { catalogueSchema } from "../../src/features/models/modelCatalogue";

function catalogue(model: Record<string, unknown> = {}) {
  return {
    schema_version: "spawn.model-catalogue.v1",
    fetched_at: "2026-12-01T00:00:00Z",
    source_catalogue_sha256: "a".repeat(64),
    total_count: 1,
    complete: true,
    links: { next: null },
    models: [
      {
        id: "openai/gpt-5",
        name: "OpenAI: GPT-5",
        canonical_slug: "openai/gpt-5-2026",
        context_length: 128000,
        architecture: {
          input_modalities: ["text", "image"],
          output_modalities: ["text"],
          tokenizer: "o200k_base",
        },
        pricing: {},
        supported_parameters: ["temperature", "top_p"],
        display: {
          model_selection_id: "openai/gpt-5",
          name: "GPT-5",
          output_modalities: ["text"],
          input_usd_per_million_tokens: "1.25",
          output_usd_per_million_tokens: "10.00",
          token_price_status: "known",
          has_conditional_pricing: false,
          additional_price_dimensions: [],
          additional_prices: [],
        },
        ...model,
      },
    ],
  };
}

describe("catalogue model distinct lists", () => {
  it("accepts distinct input modalities and supported parameters", () => {
    expect(catalogueSchema.safeParse(catalogue()).success).toBe(true);
  });

  it("refuses an input modality listed twice, including respelled", () => {
    for (const input_modalities of [
      ["text", "text"],
      ["text", "Text"],
      ["text", " text\u200b"],
    ]) {
      expect(catalogueSchema.safeParse(catalogue({
        architecture: {
          input_modalities,
          output_modalities: ["text"],
          tokenizer: "o200k_base",
        },
      })).success).toBe(false);
    }
  });

  it("refuses a supported parameter listed twice", () => {
    expect(catalogueSchema.safeParse(catalogue({
      supported_parameters: ["temperature", "temperature"],
    })).success).toBe(false);
  });
});
