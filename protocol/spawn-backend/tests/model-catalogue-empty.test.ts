import { describe, expect, it } from "vitest";
import { catalogueSchema } from "../../src/features/models/modelCatalogue";

const base = {
  schema_version: "spawn.model-catalogue.v1",
  fetched_at: "2026-12-01T00:00:00Z",
  source_catalogue_sha256: "a".repeat(64),
  complete: true,
  links: { next: null },
};

describe("complete model catalogue", () => {
  it("refuses a complete catalogue with no models", () => {
    const parsed = catalogueSchema.safeParse({
      ...base,
      total_count: 0,
      models: [],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((issue) => issue.path)).toContainEqual([
        "models",
      ]);
    }
  });

  it("keeps a complete catalogue carrying a model", () => {
    expect(
      catalogueSchema.safeParse({
        ...base,
        total_count: 1,
        models: [
          {
            id: "openai/gpt-5",
            name: "OpenAI: GPT-5",
            context_length: 128000,
            architecture: {
              input_modalities: ["text"],
              output_modalities: ["text"],
            },
            pricing: {},
            supported_parameters: [],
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
          },
        ],
      }).success,
    ).toBe(true);
  });
});
