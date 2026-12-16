import { describe, expect, it } from "vitest";
import {
  reviewedStockRegistryEntrySchema, stockInstrumentSnapshotSchema,
  stockMintEvidenceSchema, verifiedStockIdentitySchema,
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
const identity = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx", ...overrides,
});
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const registry = (overrides: Record<string, unknown> = {}) => ({
  status: "reviewed" as const, identity: identity(),
  version: "v1", token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8,
  control_profile: profile, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, pump_program: "So11111111111111111111111111111111111111112",
  pump_global: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", pump_quote_control: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  max_issuer_age_ms: 3600000, max_chain_age_ms: 60000,
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "registry-evidence-1",
  ...overrides,
});
const verified = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, registry_version: "v1", identity: identity(),
  symbol: "SPYx", name: "SPY xStock", token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  decimals: 8, control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 0 }, pending: null },
  transfers_paused: false, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  observed_slot: 42, observed_at_ms: 1000, expires_at_ms: 2000,
  issuer_evidence_ref: "issuer-evidence-1",
  registry_evidence_ref: "registry-evidence-1",
  ...overrides,
});

describe("a verified stock identity token program must differ from its genesis hash", () => {
  it("keeps the producer-shaped verified identity", () => {
    expect(verifiedStockIdentitySchema.safeParse(verified()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(verifiedStockIdentitySchema.safeParse(verified({ token_program: MAINNET_GENESIS })).success).toBe(false);
  });
  it("keeps an rpc-finalized verified identity with distinct accounts", () => {
    expect(verifiedStockIdentitySchema.safeParse(verified({ evidence_kind: "rpc_finalized" })).success).toBe(true);
  });
  it("refuses the genesis hash as token program in a snapshot", () => {
    const snapshot = { ...verified({ token_program: MAINNET_GENESIS }),
      pump_admission: { source: "global" as const,
        admission_account: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        quote_control: null, initial_virtual_quote_reserves: "1000",
        observed_slot: 42, evidence_ref: "pump-evidence-1" } };
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot).success).toBe(false);
    expect(stockInstrumentSnapshotSchema.safeParse({
      ...snapshot, token_program: verified().token_program,
    }).success).toBe(true);
  });
  it("refuses the genesis hash as token program in mint evidence", () => {
    const mint = { identity: identity(), token_program: MAINNET_GENESIS,
      decimals: 8, control_profile: profile,
      multiplier: { active: { value: { numerator: "1", denominator: "1" },
        effective_from_ms: 0 }, pending: null },
      initialized: true, executable: true, is_native: false,
      transfers_paused: false, commitment: "finalized" as const,
      observed_slot: 42, genesis_hash: MAINNET_GENESIS,
      evidence_kind: "synthetic_fixture" as const,
      observed_at_ms: 1000, expires_at_ms: 2000,
      evidence_ref: "mint-evidence-1" };
    expect(stockMintEvidenceSchema.safeParse(mint).success).toBe(false);
    expect(stockMintEvidenceSchema.safeParse({
      ...mint, token_program: verified().token_program,
    }).success).toBe(true);
  });
});
