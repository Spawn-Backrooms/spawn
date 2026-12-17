import { describe, expect, it } from "vitest";
import {
  historicalPaperStrategyDefinition, paperStrategyDefinition,
} from "../src/trading/contracts";
const strategy = (overrides: Record<string, unknown> = {}) => ({
  version: 1 as const, mode: "paper" as const,
  preset: "index-allocation.v1" as const,
  accounting_version: "risk-accounting.v2" as const,
  instrument: { chain: "solana:mainnet-beta" as const,
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", issuer_id: "issuer-1", instrument_id: "spyx" },
  prompt: null, target_weight_bps: 5000, lower_weight_bps: 4500,
  upper_weight_bps: 5500, decision_interval_ms: 1800000,
  max_order_bps: 2500, daily_turnover_bps: 5000, max_position_bps: 6000,
  minimum_order_usdc_micros: "25000000", mark_max_age_ms: 60000,
  quote_max_age_ms: 10000, max_adverse_impact_bps: 100,
  max_all_in_deviation_bps: 100, max_round_trip_loss_bps: 200,
  max_slippage_bps: 50, daily_loss_bps: 200, simulation_latency_ms: 500,
  data_budget: { source_id: "fixture:spyx-v1" as const,
    endpoint: "local/replay" as const, max_calls: 1000,
    max_cost_usdc_micros: "0", min_refresh_ms: 1000, max_retries: 0 },
  ...overrides,
});
const instrument = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx", ...overrides,
});

describe("a paper strategy accounting version must differ from its instrument mint", () => {
  it("keeps the producer-shaped paper strategy definition", () => {
    expect(paperStrategyDefinition.safeParse(strategy()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperStrategyDefinition.safeParse(strategy({ instrument: instrument({ mint: "risk-accounting.v2" }) })).success).toBe(false);
  });
  it("keeps an owner-paper strategy with distinct references", () => {
    expect(paperStrategyDefinition.safeParse(strategy({ preset: "owner-paper.v1" })).success).toBe(true);
  });
});

describe("a retained paper strategy definition settles under the pre-refinement schema", () => {
  it("keeps a retained definition whose mint equals the accounting version", () => {
    expect(historicalPaperStrategyDefinition.safeParse(
      strategy({ instrument: instrument({ mint: "risk-accounting.v2" }) }),
    ).success).toBe(true);
  });
  it("still refuses that definition at fresh admission", () => {
    expect(paperStrategyDefinition.safeParse(
      strategy({ instrument: instrument({ mint: "risk-accounting.v2" }) }),
    ).success).toBe(false);
  });
});
