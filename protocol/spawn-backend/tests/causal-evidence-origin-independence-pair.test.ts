import { describe, expect, it } from "vitest";
import { datasetSchema } from "../src/trading/causal/domain";
const asset = (mint: string) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program", decimals: 6, issuer: null,
});
const ratio = { numerator: "10", denominator: "1" };
const dataset = (tape: Record<string, unknown> = {}, record: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets: [asset("mint-base"), asset("mint-quote")],
  conditions: {
    spread_bps: 10, impact_bps: 10, trading_fee_bps: 10,
    execution_fee_quote_raw: "1", quote_lifetime_ms: 5000, stock_session_available: true,
  },
  records: [{
    id: "mark-1", lineage: "marks", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "mark" as const,
    asset: asset("mint-base"), price: ratio, multiplier: ratio, ...record,
  }],
  execution_tape: [{
    decision_at_ms: 1000, event_at_ms: 1050, available_at_ms: 1100,
    expires_at_ms: 5000, quote_observed_at_ms: 1000, quote_expires_at_ms: 5000,
    stock_evidence_expires_at_ms: 5000, execution_available: true,
    base_price: ratio, quote_price: ratio, base_multiplier: ratio, quote_multiplier: ratio,
    trading_fee_bps: 10, execution_fee_quote_raw: "1", ...tape,
  }],
});

describe("a causal evidence record must carry origin and independence group together", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(datasetSchema.safeParse({ ...dataset(), records: [{
    id: "evidence-1", lineage: "evidence", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "evidence",
    asset: asset("mint-base"), claim_group: "claim-1", source: "source-1",
    text: "claim text", direction: 1, origin: "origin-1", independence_group: "group-1",
  }] }).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(datasetSchema.safeParse({ ...dataset(), records: [{
    id: "evidence-1", lineage: "evidence", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "evidence",
    asset: asset("mint-base"), claim_group: "claim-1", source: "source-1",
    text: "claim text", direction: 1, origin: "origin-1", independence_group: null,
  }] }).success).toBe(false);
  });
  it("keeps an evidence record with neither origin nor independence group", () => {
    expect(datasetSchema.safeParse({ ...dataset(), records: [{
    id: "evidence-1", lineage: "evidence", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "evidence",
    asset: asset("mint-base"), claim_group: "claim-1", source: "source-1",
    text: "claim text", direction: 1, origin: null, independence_group: null,
  }] }).success).toBe(true);
  });
});
