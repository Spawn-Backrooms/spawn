import { describe, expect, it } from "vitest";
import { paperQuoteObservation, paperSnapshot } from "../src/trading/contracts";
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

describe("a paper snapshot id must differ from its instrument chain", () => {
  it("keeps the producer-shaped paper snapshot", () => {
    expect(paperSnapshot.safeParse(snapshot()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(paperSnapshot.safeParse(snapshot({ snapshot_id: "solana:mainnet-beta" })).success).toBe(false);
  });
  it("keeps a paper snapshot after one retry with distinct identity ids", () => {
    expect(paperSnapshot.safeParse(snapshot({ retry_count: 1 })).success).toBe(true);
  });
});
