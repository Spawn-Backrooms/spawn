import { describe, expect, it } from "vitest";
import { autonomousExecutionObservationSchema } from "../src/trading/autonomous-contracts";
const hash = "sha256:" + "c".repeat(64);
const observation = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, evidence_mode: "synthetic_fixture" as const,
  event_id: "event-1", source_id: "source-1", source_hash: hash,
  market_id: "market-1", market_version_hash: hash,
  event_at_ms: 900, available_at_ms: 950,
  base_mark: null, quote_mark: null,
  spread_bps: 10, impact_bps: 10, route_available: true, execution_available: true,
  quote_observed_at_ms: 950, quote_expires_at_ms: 5000,
  trading_fee_bps: 10, execution_fee_quote_raw: "1",
  stock_session_available: true, stock_evidence_expires_at_ms: 5000,
  ...overrides,
});

describe("an autonomous execution observation with a stock session available must carry unexpired stock evidence", () => {
  it("keeps the producer-shaped observation", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation()).success).toBe(true);
  });
  it("refuses the inconsistent observation", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation({ stock_evidence_expires_at_ms: 950 })).success).toBe(false);
  });
  it("keeps an observation with no stock session and expired stock evidence", () => {
    expect(autonomousExecutionObservationSchema.safeParse(observation({ stock_session_available: false, stock_evidence_expires_at_ms: 950 })).success).toBe(true);
  });
});
