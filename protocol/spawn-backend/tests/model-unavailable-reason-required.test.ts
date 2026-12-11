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
    available,
    unavailable_reason,
    input_micro_usd_per_token: "1",
    output_micro_usd_per_token: "2",
  };
}

describe("model unavailable_reason requirement", () => {
  it("accepts unavailable models with a reason and legacy rows without availability", () => {
    expect(model.safeParse(makeModel(false, "PROVIDER_OFFLINE")).success).toBe(true);
    expect(model.safeParse(makeModel(undefined, undefined)).success).toBe(true);
    expect(model.safeParse(makeModel(true, null)).success).toBe(true);
  });

  it("rejects an unavailable model with no usable reason", () => {
    for (const reason of [null, undefined, "", "   "]) {
      const parsed = model.safeParse(makeModel(false, reason));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["unavailable_reason"] }),
          ]),
        );
      }
    }
  });
});
