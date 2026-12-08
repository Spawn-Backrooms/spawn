import { describe, expect, it } from "vitest";
import { providerDisplaySchema } from "../../src/features/models/providerDisplaySchema";

function makeDisplay(outputModalities: string[]) {
  return {
    model_selection_id: "provider/model-1",
    name: "Model 1",
    output_modalities: outputModalities,
    input_usd_per_million_tokens: "1.50",
    output_usd_per_million_tokens: "3.00",
    token_price_status: "known" as const,
    has_conditional_pricing: false,
    additional_price_dimensions: [],
    additional_prices: [],
  };
}

describe("providerDisplaySchema.output_modalities uniqueness", () => {
  it("accepts distinct output modalities", () => {
    expect(
      providerDisplaySchema.safeParse(makeDisplay(["text", "image"])).success,
    ).toBe(true);
  });

  it("rejects duplicate output modalities", () => {
    const parsed = providerDisplaySchema.safeParse(makeDisplay(["text", "text"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(["output_modalities"]);
    }
  });
});
