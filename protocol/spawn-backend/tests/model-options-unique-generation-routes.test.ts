import { describe, expect, it } from "vitest";
import { modelOptionsSchema } from "../../src/features/models/modelCatalogue";

function makeModel(id: string, routeIds: string[]) {
  return {
    model_selection_id: id,
    name: id,
    output_modalities: ["text"],
    input_usd_per_million_tokens: "1.0",
    output_usd_per_million_tokens: "2.0",
    token_price_status: "known" as const,
    has_conditional_pricing: false,
    additional_price_dimensions: [],
    additional_prices: [],
    available: true,
    unavailable_reason: null,
    generation_routes: routeIds.map((route_id) => ({
      route_id,
      pricing_version: "v1",
    })),
  };
}

function makeOptions(models: ReturnType<typeof makeModel>[]) {
  return {
    schema_version: "spawn.model-options.v1" as const,
    snapshot_sha256: "a".repeat(64),
    observed_at: "2026-12-12T00:00:00.000Z",
    models,
  };
}

describe("modelOptionsSchema cross-model generation_routes route_id uniqueness", () => {
  it("accepts distinct generation_routes route_ids across models", () => {
    const res = modelOptionsSchema.safeParse(
      makeOptions([
        makeModel("openai/gpt-5", ["route_a", "route_b"]),
        makeModel("google/gemini-2.5", ["route_c"]),
      ]),
    );
    expect(res.success).toBe(true);
  });

  it("rejects duplicate generation_routes route_id claimed by two different models", () => {
    const res = modelOptionsSchema.safeParse(
      makeOptions([
        makeModel("openai/gpt-5", ["route_shared"]),
        makeModel("google/gemini-2.5", ["route_shared"]),
      ]),
    );
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["models", 1, "generation_routes", 0, "route_id"],
        }),
      );
    }
  });
});
