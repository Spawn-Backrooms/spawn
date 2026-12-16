import { describe, expect, it } from "vitest";
import {
  reviewedStockRegistryEntrySchema, stockIssuerEvidenceSchema,
  stockInstrumentSnapshotSchema, stockMintEvidenceSchema,
  stockPumpEvidenceSchema,
} from "../src/stock-assets/contracts";
const profile = {
  extensions: [] as string[], mint_authority: null, freeze_authority: null,
  metadata_pointer_authority: null, metadata_address: null,
  token_metadata_update_authority: null, permanent_delegate: null,
  scaled_ui_amount_authority: null, pausable_authority: null,
  transfer_hook_authority: null, transfer_hook_program: null,
  confidential_transfer_authority: null,
  confidential_transfer_auto_approve_new_accounts: null,
  confidential_transfer_auditor_elgamal_pubkey: null, default_account_state: null,
};
const identity = (chain: string) => ({
  chain, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", issuer_id: "issuer-1", instrument_id: "spyx",
});
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const registry = (overrides: Record<string, unknown> = {}) => ({
  status: "reviewed" as const, identity: identity("solana:mainnet-beta"),
  version: "v1", token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8,
  control_profile: profile, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, pump_program: "So11111111111111111111111111111111111111112",
  pump_global: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", pump_quote_control: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  max_issuer_age_ms: 3600000, max_chain_age_ms: 60000,
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "registry-evidence-1",
  ...overrides,
});
const issuer = (overrides: Record<string, unknown> = {}) => ({
  identity: identity("solana:mainnet-beta"),
  token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8, terms_version: "terms-1",
  deployment_status: "active" as const,
  evidence_kind: "synthetic_fixture" as const,
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "issuer-evidence-1",
  ...overrides,
});
const verified = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, registry_version: "v1",
  identity: identity("solana:mainnet-beta"), symbol: "SPYx", name: "SPY xStock",
  token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8, control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 0 }, pending: null },
  transfers_paused: false, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  observed_slot: 42, observed_at_ms: 1000, expires_at_ms: 2000,
  issuer_evidence_ref: "issuer-evidence-1", registry_evidence_ref: "registry-evidence-1",
  ...overrides,
});
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  ...verified(),
  pump_admission: {
    source: "global" as const, admission_account: "So11111111111111111111111111111111111111112",
    quote_control: null, initial_virtual_quote_reserves: "1000",
    observed_slot: 42, evidence_ref: "pump-evidence-1",
  },
  ...overrides,
});
const mintEvidence = (overrides: Record<string, unknown> = {}) => ({
  identity: identity("solana:mainnet-beta"),
  token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8, control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 0 }, pending: null },
  initialized: true, executable: false, is_native: false, transfers_paused: false,
  commitment: "finalized" as const,
  observed_at_ms: 1000, expires_at_ms: 2000, observed_slot: 42,
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  evidence_ref: "mint-evidence-1",
  ...overrides,
});
const pumpEvidence = (overrides: Record<string, unknown> = {}) => ({
  identity: identity("solana:mainnet-beta"), source: "global" as const,
  admission_account: "So11111111111111111111111111111111111111112", account_owner: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  quote_control: null, initial_virtual_quote_reserves: "1000",
  admitted: true, create_v2_enabled: true, creator_fee_enabled: false,
  commitment: "finalized" as const,
  observed_at_ms: 1000, expires_at_ms: 2000, observed_slot: 42,
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  evidence_ref: "pump-evidence-1",
  ...overrides,
});

describe("a stock pump evidence admission account must differ from its mint", () => {
  it("keeps the producer-shaped pump evidence", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence({ admission_account: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" })).success).toBe(false);
  });
  it("keeps quote-control pump evidence naming its admission account", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence({ source: "quote_control", admission_account: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", quote_control: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" })).success).toBe(true);
  });
});
