import { describe, expect, it } from "vitest";
import { catalogueSchema } from "../../src/features/models/modelCatalogue";

function makeCatalogue(supportedParameters: string[]) {
  return {
    schema_version: "spawn.model-catalogue.v1" as const,
    fetched_at: "2026-12-08T00:00:00.000Z",
    source_catalogue_sha256: "a".repeat(64),
    total_count: 1,
    complete: true as const,
    links: { next: null },
    models: [
      {
        id: "provider/model-1",
        name: "Model 1",
        context_length: 128000,
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
        },
        pricing: {},
        supported_parameters: supportedParameters,
        display: {
          model_selection_id: "provider/model-1",
          name: "Model 1",
          output_modalities: ["text"],
          input_usd_per_million_tokens: "1.00",
          output_usd_per_million_tokens: "2.00",
          token_price_status: "known" as const,
          has_conditional_pricing: false,
          additional_price_dimensions: [],
          additional_prices: [],
        },
      },
    ],
  };
}

describe("catalogueSchema model.supported_parameters uniqueness", () => {
  it("accepts distinct supported_parameters", () => {
    expect(
      catalogueSchema.safeParse(makeCatalogue(["temperature", "top_p"]))
        .success,
    ).toBe(true);
  });

  it("rejects duplicate supported_parameters", () => {
    const parsed = catalogueSchema.safeParse(
      makeCatalogue(["temperature", "temperature"]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual([
        "models",
        0,
        "supported_parameters",
      ]);
    }
  });
});
