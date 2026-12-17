import { describe, expect, it } from "vitest";
import {
  autonomousAdmissionSchema, marketVersion,
} from "../src/trading/autonomous-contracts";
const admissionHash = "sha256:" + "b".repeat(64);
const authorizationHash = "sha256:" + "c".repeat(64);
const strategyHash = "sha256:" + "d".repeat(64);
const analysisHash = "sha256:" + "e".repeat(64);
const executionHash = "sha256:" + "f".repeat(64);
const decisionHash = "sha256:" + "1".repeat(64);
const quoteHash = "sha256:" + "2".repeat(64);
const program = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const asset = (mint: string, symbol: string, leg: string) => ({
  asset_id: `solana:mainnet-beta:${mint}`,
  chain: "solana:mainnet-beta" as const, mint, token_program: program,
  decimals: 8, symbol, name: `${symbol} fixture`,
  kind: "stock_backed" as const,
  issuer: { issuer_id: `${leg}-issuer`, instrument_id: `${leg}-instrument` },
});
const base = asset("XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", "SPYx", "base");
const quote = asset("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", "NVDAx", "quote");
const market = marketVersion({
  market_id: "market-1", venue: "fixture_route",
  base_asset: base, quote_asset: quote,
});
const admission = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, mode: "paper" as const,
  evidence_mode: "synthetic_fixture" as const,
  admission_id: "admission-1", admission_hash: admissionHash,
  reservation_id: "reservation-1", owner_id: "owner",
  project_id: "project", room_id: "room", book_id: "book",
  run_id: "run", run_epoch: 1, authorization_hash: authorizationHash,
  strategy_hash: strategyHash, policy_version: "autonomous-risk.v1" as const,
  analysis_snapshot_hash: analysisHash, execution_snapshot_hash: executionHash,
  decision_evidence_hash: null, quote_hash: quoteHash, market_pin: market,
  side: "buy" as const, base_raw: "10", quote_gross_raw: "20",
  fee_quote_raw: "1",
  asset_deltas: [
    { asset_id: base.asset_id, max_debit_raw: "0", min_credit_raw: "10" },
    { asset_id: quote.asset_id, max_debit_raw: "21", min_credit_raw: "0" },
  ],
  fee_reserves: [{ asset_id: quote.asset_id, raw_units: "1" }],
  admitted_at_ms: 1000, expires_at_ms: 2000, ...overrides,
});

describe("an autonomous admission decision evidence hash must differ from its pinned quote instrument id", () => {
  it("keeps the producer-shaped admission", () => {
    expect(autonomousAdmissionSchema.safeParse(admission()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousAdmissionSchema.safeParse(admission({ decision_evidence_hash: decisionHash, market_pin: marketVersion({ market_id: "market-1", venue: "fixture_route", quote_asset: { ...quote, issuer: { ...quote.issuer, instrument_id: decisionHash } }, base_asset: base }) })).success).toBe(false);
  });
  it("keeps a sell admission with distinct hashes and pinned ids", () => {
    expect(autonomousAdmissionSchema.safeParse(admission({ side: "sell" })).success).toBe(true);
  });
});
