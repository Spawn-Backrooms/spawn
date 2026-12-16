import { describe, expect, it } from "vitest";
import { datasetSchema } from "../src/trading/causal/domain";
const asset = (mint: string) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null,
});
const dataset = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets: [asset("mint-base"), asset("mint-quote")],
  conditions: {
    spread_bps: 10, impact_bps: 10, trading_fee_bps: 10,
    execution_fee_quote_raw: "1", quote_lifetime_ms: 5000,
    stock_session_available: true,
  },
  records: [], execution_tape: [], ...overrides,
});

describe("an authored synthetic causal dataset must name its fixture", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(datasetSchema.safeParse(dataset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(datasetSchema.safeParse(dataset({ fixture: null })).success).toBe(false);
  });
  it("keeps an unverified dataset with no fixture", () => {
    expect(datasetSchema.safeParse(dataset({ classification: "unverified", fixture: null })).success).toBe(true);
  });
});
