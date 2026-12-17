import { describe, expect, it } from "vitest";
import {
  autonomousExecutionObservationSchema,
} from "../src/trading/autonomous-contracts";
const hash = "sha256:" + "b".repeat(64);
const otherHash = "sha256:" + "c".repeat(64);
const baseAsset = "solana:mainnet-beta:XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const quoteAsset = "solana:mainnet-beta:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const mark = (asset_id: string) => ({
  asset_id, observed_at_ms: 1000, available_at_ms: 1100,
  expires_at_ms: 5000,
  price_usdc_micros_per_scaled_unit: { numerator: "10", denominator: "1" },
  multiplier: { numerator: "1", denominator: "1" },
});
const observation = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, evidence_mode: "synthetic_fixture" as const,
  event_id: "event-1", source_id: "source-1", source_hash: hash,
  market_id: "market-1", market_version_hash: otherHash,
  event_at_ms: 1000, available_at_ms: 1200,
  base_mark: mark(baseAsset), quote_mark: mark(quoteAsset),
  spread_bps: 10, impact_bps: 5, route_available: true,
  execution_available: true, quote_observed_at_ms: 1000,
  quote_expires_at_ms: 5000, trading_fee_bps: 25,
  execution_fee_quote_raw: "1", stock_session_available: false,
  stock_evidence_expires_at_ms: 5000, ...overrides,
});

describe("an autonomous execution observation mark asset id must differ from its market version hash", () => {
  it("keeps the producer-shaped execution observation", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation({ base_mark: mark(otherHash) })).success).toBe(false);
  });
  it("keeps an observation with null marks and distinct ids", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation({ base_mark: null, quote_mark: null })).success).toBe(true);
  });
});
