import { describe, expect, it } from "vitest";
import { paperReplayCommand } from "../src/trading/contracts";
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  snapshot_id: "snapshot-1", evidence_mode: "fixture" as const,
  source_id: "fixture:spyx-v1" as const, endpoint: "local/replay" as const,
  instrument: { chain: "solana:mainnet-beta" as const,
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", issuer_id: "issuer-1", instrument_id: "spyx" },
  observed_at_ms: 1000, data_cost_usdc_micros: "0", retry_count: 0,
  issuer_status: "eligible" as const, issuer_evidence_expires_at_ms: 2000,
  session: { status: "regular" as const, calendar: "America/New_York" as const,
    verified: true, opens_at_ms: 0, closes_at_ms: 10000 },
  mark: null, unavailable_reason: null, ...overrides,
});
const quote = (overrides: Record<string, unknown> = {}) => ({
  quote_id: "quote-1", snapshot_id: "snapshot-1",
  source_id: "fixture:spyx-v1" as const, evidence_mode: "fixture" as const,
  side: "buy" as const, stock_raw_units: "1000000",
  gross_usdc_micros: "500000000", trading_fee_usdc_micros: "0",
  execution_fee_usdc_micros: "0", observed_at_ms: 1000,
  available_at_ms: 1000, valid_until_ms: 2000,
  amount_context: { decimals: 8, multiplier: { numerator: "1", denominator: "1" } },
  adverse_impact_bps: 0, round_trip_loss_bps: 0, ...overrides,
});
const command = (overrides: Record<string, unknown> = {}) => ({
  expected_strategy_version: 1, decision_at_ms: 1000,
  snapshot: snapshot(), quote_observations: [quote()], ...overrides,
});

describe("a paper quote id may equal the snapshot instrument chain", () => {
  it("keeps the producer-shaped fresh replay command", () => {
    expect(paperReplayCommand.safeParse(command()).success).toBe(true);
  });
  it("keeps a quote whose id equals the snapshot instrument chain", () => {
    expect(paperReplayCommand.safeParse(command({ quote_observations: [quote({ quote_id: "solana:mainnet-beta" })] })).success).toBe(true);
  });
  it("still refuses repeated quote ids", () => {
    expect(paperReplayCommand.safeParse(command({ quote_observations: [quote(), quote()] })).success).toBe(false);
  });
  it("keeps a fresh replay command with a sell quote and distinct identity ids", () => {
    expect(paperReplayCommand.safeParse(command({ quote_observations: [quote({ side: "sell" as const })] })).success).toBe(true);
  });
});
