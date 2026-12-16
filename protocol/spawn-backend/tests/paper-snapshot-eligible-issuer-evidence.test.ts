import { describe, expect, it } from "vitest";
import { FIXTURE_SOURCE, paperSnapshot } from "../src/trading/contracts";
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  snapshot_id: "snap-1", evidence_mode: "fixture" as const,
  source_id: FIXTURE_SOURCE, endpoint: "local/replay" as const,
  instrument: { chain: "solana:mainnet-beta" as const, mint: "mint-spyx", issuer_id: "issuer-1", instrument_id: "spyx" },
  observed_at_ms: 1700000000000, data_cost_usdc_micros: "0", retry_count: 0,
  issuer_status: "eligible" as const, issuer_evidence_expires_at_ms: 1700003600000,
  session: { status: "regular" as const, calendar: "America/New_York" as const, verified: true,
    opens_at_ms: 1699990000000, closes_at_ms: 1700023400000 },
  mark: null, unavailable_reason: null, ...overrides,
});

describe("a paper snapshot with an eligible issuer must carry issuer evidence unexpired at observation", () => {
  it("keeps the producer-shaped snapshot", () => {
    expect(paperSnapshot.safeParse(snapshot()).success).toBe(true);
  });
  it("refuses an eligible issuer whose evidence expires at observation", () => {
    expect(paperSnapshot.safeParse(snapshot({ issuer_evidence_expires_at_ms: 1700000000000 })).success).toBe(false);
  });
  it("keeps an unavailable issuer with expired evidence", () => {
    expect(paperSnapshot.safeParse(snapshot({ issuer_status: "unavailable", issuer_evidence_expires_at_ms: 1700000000000 })).success).toBe(true);
  });
});
