import { describe, expect, it } from "vitest";
import { researchIngestionPayloadSchema, researchPayloadSchema } from "../src/trading/trusted-research-contracts";

const ratio = { numerator: "100", denominator: "1" };
const cost = (kind: string) => ({
  kind, asset_id: "asset_1", amount_raw: "1",
  price_per_raw_unit: { numerator: "1", denominator: "10000" }, currency: "USD",
});
const execution = (overrides: Record<string, unknown> = {}) => ({
  kind: "execution", decision_at_ms: 1000, fill_at_ms: 3000,
  price_basis: "currency_per_scaled_unit", currency: "USD",
  base_price: ratio, quote_price: ratio, maximum_base_raw: "100",
  trading_fee_bps: 1, native_fee_raw: "1", native_asset_id: "native_1",
  native_decimals: 9, native_price_basis: "currency_per_raw_unit",
  native_price: ratio, spread_bps: 1, impact_bps: 1, execution_available: true,
  costs: [cost("data"), cost("model"), cost("operating"), cost("failed_attempt")],
  ...overrides,
});

describe("trusted research positive prices", () => {
  it("refuses zero and negative mark and multiplier ratios", () => {
    for (const numerator of ["0", "-1"]) {
      expect(researchPayloadSchema.safeParse({
        kind: "mark", asset_id: "asset_1", price: { numerator, denominator: "1" },
        currency: "USD", price_basis: "currency_per_scaled_unit",
      }).success).toBe(false);
      expect(researchPayloadSchema.safeParse({
        kind: "multiplier", asset_id: "asset_1", ratio: { numerator, denominator: "1" },
      }).success).toBe(false);
    }
  });

  it("refuses zero and negative execution and cost prices", () => {
    for (const field of ["base_price", "quote_price", "native_price"]) {
      expect(researchPayloadSchema.safeParse(
        execution({ [field]: { numerator: "0", denominator: "1" } }),
      ).success).toBe(false);
      expect(researchPayloadSchema.safeParse(
        execution({ [field]: { numerator: "-5", denominator: "2" } }),
      ).success).toBe(false);
    }
    expect(researchPayloadSchema.safeParse(execution({
      costs: [cost("data"), cost("model"), cost("operating"),
        { ...cost("failed_attempt"), price_per_raw_unit: { numerator: "0", denominator: "1" } }],
    })).success).toBe(false);
  });

  it("refuses at ingestion an execution cost set that misses or repeats a kind", () => {
    expect(researchIngestionPayloadSchema.safeParse(execution({
      costs: [cost("data"), cost("model"), cost("operating")],
    })).success).toBe(false);
    expect(researchIngestionPayloadSchema.safeParse(execution({
      costs: [cost("data"), cost("data"), cost("operating"), cost("failed_attempt")],
    })).success).toBe(false);
  });

  it("keeps retained executions with incomplete costs readable for evaluation", () => {
    // Records accepted under earlier rules may miss or repeat a cost
    // kind; retained readers must still parse them so the historical
    // evaluator can report them incomparable instead of throwing.
    expect(researchPayloadSchema.safeParse(execution({
      costs: [cost("data"), cost("model"), cost("operating")],
    })).success).toBe(true);
    expect(researchPayloadSchema.safeParse(execution({
      costs: [cost("data"), cost("data"), cost("operating"), cost("failed_attempt")],
    })).success).toBe(true);
  });

  it("still accepts positive prices and one cost per kind", () => {
    expect(researchPayloadSchema.safeParse(execution()).success).toBe(true);
    expect(researchPayloadSchema.safeParse({
      kind: "mark", asset_id: "asset_1", price: { numerator: "1", denominator: "3" },
      currency: "USD", price_basis: "currency_per_scaled_unit",
    }).success).toBe(true);
    expect(researchPayloadSchema.safeParse({
      kind: "multiplier", asset_id: "asset_1", ratio: { numerator: "3", denominator: "2" },
    }).success).toBe(true);
  });
});
