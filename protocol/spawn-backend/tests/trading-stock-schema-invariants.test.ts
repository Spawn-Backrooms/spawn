import { describe, expect, it } from "vitest";
import { autonomousAssetSchema, autonomousMarketSchema } from "../src/trading/autonomous-contracts";
import { hash } from "../src/common";
import { RESEARCH_FIXTURE_QUALIFICATION, researchDatasetSchema } from "../src/trading/trusted-research-contracts";
import { assetSchema as causalAssetSchema } from "../src/trading/causal/domain";
import { historicalAttemptSchema } from "../src/trading/historical-evaluation-contracts";
import {
  reviewedStockRegistryEntrySchema,
  stockIssuerEvidenceSchema,
  verifiedStockIdentitySchema,
} from "../src/stock-assets/contracts";

const MINT = "11111111111111111111111111111112";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const PUMP_GLOBAL = "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf";
const QUOTE_CONTROL = "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM";
const HASH = `sha256:${"a".repeat(64)}`;
const DAY = 86_400_000;

describe("consolidated trading and stock-assets schema invariants", () => {
  it("refuses asset mint colliding with token_program or pump_program", () => {
    expect(
      autonomousAssetSchema.safeParse({
        asset_id: `solana:mainnet-beta:${MINT}`,
        chain: "solana:mainnet-beta",
        mint: MINT,
        token_program: MINT,
        decimals: 6,
        symbol: "TST",
        name: "Test Asset",
        kind: "token",
        issuer: null,
      }).success,
    ).toBe(false);

    expect(
      causalAssetSchema.safeParse({
        chain: "solana:mainnet-beta",
        mint: MINT,
        token_program: MINT,
        decimals: 6,
        issuer: null,
      }).success,
    ).toBe(false);

    const stockIdentity = {
      chain: "solana:mainnet-beta" as const,
      mint: MINT,
      issuer_id: "issuer-1",
      instrument_id: "inst-1",
    };
    expect(
      stockIssuerEvidenceSchema.safeParse({
        identity: stockIdentity,
        token_program: MINT,
        decimals: 8,
        terms_version: "v1",
        deployment_status: "active",
        evidence_kind: "synthetic_fixture",
        observed_at_ms: 1000,
        expires_at_ms: 2000,
        evidence_ref: "ref-1",
      }).success,
    ).toBe(false);

    const reviewedBase = {
      status: "reviewed" as const,
      identity: stockIdentity,
      version: "v1",
      token_program: TOKEN_PROGRAM,
      decimals: 8,
      control_profile: {
        extensions: [],
        mint_authority: null,
        freeze_authority: null,
        metadata_pointer_authority: null,
        metadata_address: null,
        token_metadata_update_authority: null,
        permanent_delegate: null,
        scaled_ui_amount_authority: null,
        pausable_authority: null,
        transfer_hook_authority: null,
        transfer_hook_program: null,
        confidential_transfer_authority: null,
        confidential_transfer_auto_approve_new_accounts: null,
        confidential_transfer_auditor_elgamal_pubkey: null,
        default_account_state: null,
      },
      terms_version: "terms-1",
      genesis_hash: MAINNET_GENESIS,
      pump_program: PUMP_PROGRAM,
      pump_global: PUMP_GLOBAL,
      pump_quote_control: QUOTE_CONTROL,
      max_issuer_age_ms: 60_000,
      max_chain_age_ms: 30_000,
      observed_at_ms: 1000,
      expires_at_ms: 2000,
      evidence_ref: "ref-1",
    };
    expect(reviewedStockRegistryEntrySchema.safeParse(reviewedBase).success).toBe(true);
    expect(
      reviewedStockRegistryEntrySchema.safeParse({ ...reviewedBase, pump_program: MINT }).success,
    ).toBe(false);
    // One on-chain account cannot hold two of these roles.
    for (const clash of [
      { pump_global: MINT },
      { pump_quote_control: MINT },
      { pump_program: TOKEN_PROGRAM },
      { pump_global: TOKEN_PROGRAM },
      { pump_quote_control: TOKEN_PROGRAM },
      { pump_global: PUMP_PROGRAM },
      { pump_quote_control: PUMP_PROGRAM },
      { pump_quote_control: PUMP_GLOBAL },
    ]) {
      expect(
        reviewedStockRegistryEntrySchema.safeParse({ ...reviewedBase, ...clash }).success,
        JSON.stringify(clash),
      ).toBe(false);
    }

    expect(
      verifiedStockIdentitySchema.safeParse({
        schema_version: 1,
        registry_version: "v1",
        identity: stockIdentity,
        symbol: "SPYX",
        name: "Sample Stock",
        token_program: MINT,
        decimals: 8,
        control_profile: reviewedBase.control_profile,
        multiplier: {
          active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 500 },
          pending: null,
        },
        transfers_paused: false,
        terms_version: "terms-1",
        genesis_hash: MAINNET_GENESIS,
        evidence_kind: "synthetic_fixture",
        observed_slot: 100,
        observed_at_ms: 1000,
        expires_at_ms: 2000,
        issuer_evidence_ref: "ref-issuer",
        registry_evidence_ref: "ref-reg",
      }).success,
    ).toBe(false);
  });

  it("enforces kernel-aligned historical attempt delay and cost completeness invariants", () => {
    const baseAttempt = {
      index: 0,
      decision_id: HASH,
      decision_at_ms: DAY,
      feature_at_ms: DAY,
      donor_at_ms: null,
      fill_at_ms: null,
      score_at_ms: DAY + 2000,
      actual_delay_ms: 500,
      risk_day: 1,
      day_opening_equity: { numerator: "1000", denominator: "1" },
      day_opening_input_hash: HASH,
      outcome: "no_fill" as const,
      reason: "HISTORICAL_DEPTH_INSUFFICIENT",
      action: "target" as const,
      target_weight_bps: 5000,
      achieved_base_weight_bps: 0,
      cluster_ids: [],
      feature_hash: HASH,
      decision_input_hash: HASH,
      causal_input_hash: HASH,
      fill_input_hash: null,
      score_input_hash: HASH,
      cost_input_hash: HASH,
      input_hash: HASH,
      comparable: true,
      costs_complete: true,
      valuation_complete: true,
      net_equity: { numerator: "1000", denominator: "1" },
      period_return: { numerator: "0", denominator: "1" },
      turnover_value: { numerator: "0", denominator: "1" },
      balances: [{ asset_id: "base", raw: "0" }, { asset_id: "quote", raw: "1000" }],
      charges: [{ kind: "failed_attempt" as const, asset_id: "quote", amount_raw: "1" }],
      attempt_hash: HASH,
    };
    expect(historicalAttemptSchema.safeParse(baseAttempt).success).toBe(true);
    expect(
      historicalAttemptSchema.safeParse({
        ...baseAttempt,
        actual_delay_ms: null,
        cost_input_hash: null,
        costs_complete: false,
        charges: [],
        comparable: false,
        period_return: null,
      }).success,
    ).toBe(false);
    expect(
      historicalAttemptSchema.safeParse({ ...baseAttempt, costs_complete: false, comparable: false, period_return: null }).success,
    ).toBe(false);
    expect(
      historicalAttemptSchema.safeParse({ ...baseAttempt, feature_hash: null }).success,
    ).toBe(false);
  });

  it("refuses a market leg whose mint is the other leg's token program", () => {
    const leg = (mint: string, token_program: string) => ({
      asset_id: `solana:mainnet-beta:${mint}`,
      chain: "solana:mainnet-beta" as const,
      mint,
      token_program,
      decimals: 6,
      symbol: "TST",
      name: "Test Asset",
      kind: "token" as const,
      issuer: null,
    });
    const market = (base: ReturnType<typeof leg>, quote: ReturnType<typeof leg>) => {
      const body = { market_id: "market-1", venue: "fixture_route" as const, base_asset: base, quote_asset: quote };
      return { ...body, version_hash: hash(body) };
    };
    const ok = leg(MINT, TOKEN_PROGRAM);
    const other = leg(PUMP_GLOBAL, TOKEN_PROGRAM);
    expect(autonomousMarketSchema.safeParse(market(ok, other)).success).toBe(true);
    expect(autonomousMarketSchema.safeParse(market(ok, leg(PUMP_GLOBAL, MINT))).success).toBe(false);
    expect(autonomousMarketSchema.safeParse(market(leg(PUMP_GLOBAL, MINT), ok)).success).toBe(false);
  });

  it("refuses a research partition that lists one record twice", () => {
    const asset = (asset_id: string) => ({
      asset_id, chain: "fixture-chain", genesis: "fixture-genesis", mint: `mint-${asset_id}`,
      account_owner: "fixture-owner", token_program: "fixture-program", decimals: 6,
      classification: "ordinary" as const, issuer_id: null, instrument_id: null, terms_version: null,
    });
    const dataset = (train: string[]) => ({
      version: "spawn.trusted-research-dataset.v1", id: "dataset-1",
      scope: { owner_id: "owner", project_id: "project", room_id: "room" },
      qualification: RESEARCH_FIXTURE_QUALIFICATION, allocation_id: HASH, producer_policy_hash: HASH,
      corpus_id: "authored-paired-corpus-v1", grant_hash: HASH, state: "sealed", reason: null,
      seal_at_ms: 4000, manifest_hash: HASH,
      partitions: ["train", "calibration", "final"].map((partition) => ({
        partition, plan_id: `plan-${partition}`, original_id: `original-${partition}`, raw_hash: HASH,
        record_hashes: partition === "train" ? train : [HASH],
      })),
      assets: [asset("base"), asset("quote")],
      intervals: [0, 1000, 2000].map((start_ms) => ({ start_ms, end_ms: start_ms + 1000 })),
      source_event_ids: ["event-1"], untouched_scope: "native_sql_owner_only", live_execution_available: false,
    });
    expect(researchDatasetSchema.safeParse(dataset([HASH, `sha256:${"b".repeat(64)}`])).success).toBe(true);
    expect(researchDatasetSchema.safeParse(dataset([HASH, HASH])).success).toBe(false);
  });
});
