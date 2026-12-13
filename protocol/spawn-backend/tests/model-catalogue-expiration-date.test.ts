import { describe, expect, it } from "vitest";
import { catalogueSchema } from "../../src/features/models/modelCatalogue";

function catalogue(expirationDate: unknown) {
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
        context_length: 128000,
        expiration_date: expirationDate,
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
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
  };
}

describe("catalogue expiration_date", () => {
  it.each(["", "not-a-date", "2026-02-30", "2026-13-01", " "])(
    "rejects a non-date expiration_date %j",
    (value) => {
      expect(catalogueSchema.safeParse(catalogue(value)).success).toBe(false);
    },
  );

  it.each(["2027-01-31", "2027-01-31T00:00:00Z", null])(
    "keeps a real expiration_date %j",
    (value) => {
      expect(catalogueSchema.safeParse(catalogue(value)).success).toBe(true);
    },
  );
});
