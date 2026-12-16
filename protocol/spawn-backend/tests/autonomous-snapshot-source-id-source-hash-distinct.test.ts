import { describe, expect, it } from "vitest";
import {
  autonomousExecutionObservationSchema, autonomousSnapshotSchema,
} from "../src/trading/autonomous-contracts";
const hash = "sha256:" + "c".repeat(64);
const mark = (asset_id: string) => ({
  asset_id, observed_at_ms: 900, available_at_ms: 950, expires_at_ms: 5000,
  price_usdc_micros_per_scaled_unit: { numerator: "10", denominator: "1" },
  multiplier: { numerator: "1", denominator: "1" },
});
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, evidence_mode: "synthetic_fixture" as const,
  event_id: "event-1", source_id: "source-1", source_hash: hash,
  market_id: "market-1", market_version_hash: hash,
  event_at_ms: 900, available_at_ms: 950, decision_at_ms: 1000,
  base_mark: mark("base-asset"), quote_mark: mark("quote-asset"),
  signal_observed_at_ms: 900, signal_available_at_ms: 950,
  signal_expires_at_ms: 5000, sentiment_bps: 100, flow_bps: 100,
  independent_sources: 3, liquidity_bps: 6000,
  quote_normalized_residual_bps: 0, spread_bps: 10, impact_bps: 10,
  route_available: true, execution_available: true,
  quote_observed_at_ms: 950, quote_expires_at_ms: 5000,
  trading_fee_bps: 10, execution_fee_quote_raw: "1",
  stock_session_available: true, stock_evidence_expires_at_ms: 5000,
  fixture_model_agreement: true, data_cost_usdc_micros: "0",
  ...overrides,
});
const observation = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, evidence_mode: "synthetic_fixture" as const,
  event_id: "event-1", source_id: "source-1", source_hash: hash,
  market_id: "market-1", market_version_hash: hash,
  event_at_ms: 900, available_at_ms: 950,
  base_mark: mark("base-asset"), quote_mark: mark("quote-asset"),
  spread_bps: 10, impact_bps: 10, route_available: true,
  execution_available: true, quote_observed_at_ms: 950,
  quote_expires_at_ms: 5000, trading_fee_bps: 10,
  execution_fee_quote_raw: "1", stock_session_available: true,
  stock_evidence_expires_at_ms: 5000,
  ...overrides,
});

describe("an autonomous snapshot source id must differ from its source hash", () => {
  it("keeps the producer-shaped snapshot and observation", () => {
    expect(autonomousSnapshotSchema.safeParse(snapshot()).success).toBe(true);
    expect(autonomousExecutionObservationSchema.safeParse(observation()).success).toBe(true);
  });
  it("refuses the collision in both schemas", () => {
    expect(autonomousSnapshotSchema.safeParse(snapshot({ source_id: hash })).success).toBe(false);
    expect(autonomousExecutionObservationSchema.safeParse(observation({ source_id: hash })).success).toBe(false);
  });
  it("keeps a snapshot and observation with no marks", () => {
    expect(autonomousSnapshotSchema.safeParse(snapshot({ base_mark: null, quote_mark: null })).success).toBe(true);
    expect(autonomousExecutionObservationSchema.safeParse(observation({ base_mark: null, quote_mark: null })).success).toBe(true);
  });
  it("refuses the uppercase and bare-digest forms in both schemas", () => {
    expect(autonomousSnapshotSchema.safeParse(snapshot({ source_id: "SHA256:" + "C".repeat(64) })).success).toBe(false);
    expect(autonomousSnapshotSchema.safeParse(snapshot({ source_id: "C".repeat(64) })).success).toBe(false);
    expect(autonomousExecutionObservationSchema.safeParse(observation({ source_id: "SHA256:" + "C".repeat(64) })).success).toBe(false);
    expect(autonomousExecutionObservationSchema.safeParse(observation({ source_id: "C".repeat(64) })).success).toBe(false);
  });
});
