import { describe, expect, it } from "vitest";
import { FIXTURE_SOURCE, paperSnapshot } from "../src/trading/contracts";

function makeSnapshot(unavailable_reason: string | null) {
  return {
    snapshot_id: "snap-1",
    evidence_mode: "fixture" as const,
    source_id: FIXTURE_SOURCE,
    endpoint: "local/replay" as const,
    instrument: {
      chain: "solana:mainnet-beta" as const,
      mint: "mint-spyx",
      issuer_id: "issuer-1",
      instrument_id: "spyx",
    },
    observed_at_ms: 1_700_000_000_000,
    data_cost_usdc_micros: "0",
    retry_count: 0,
    issuer_status: "unavailable" as const,
    issuer_evidence_expires_at_ms: 1_700_003_600_000,
    session: {
      status: "unavailable" as const,
      calendar: "America/New_York" as const,
      verified: true,
      opens_at_ms: 1_699_990_000_000,
      closes_at_ms: 1_700_020_000_000,
    },
    mark: null,
    unavailable_reason,
  };
}

describe("paperSnapshot unavailable_reason lone combining marks", () => {
  it("refuses a reason of only lone combining marks", () => {
    for (const reason of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(paperSnapshot.safeParse(makeSnapshot(reason)).success).toBe(false);
    }
  });

  it("keeps marks on a base, spacing marks, and a null reason", () => {
    for (const reason of ["e\u0301 halted", "\u0915\u093e", null]) {
      expect(paperSnapshot.safeParse(makeSnapshot(reason)).success).toBe(true);
    }
  });
});
