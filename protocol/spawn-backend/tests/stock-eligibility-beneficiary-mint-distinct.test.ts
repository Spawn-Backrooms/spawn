import { describe, expect, it } from "vitest";
import {
  reviewedStockRegistryEntrySchema, instrumentEligibilityScopeSchema,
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
const identity = {
  chain: "solana:mainnet-beta" as const, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx",
};
const registry = (overrides: Record<string, unknown> = {}) => ({
  status: "reviewed" as const, identity,
  version: "v1", token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8,
  control_profile: profile, terms_version: "terms-1",
  genesis_hash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  pump_program: "So11111111111111111111111111111111111111112",
  pump_global: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", pump_quote_control: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  max_issuer_age_ms: 3600000, max_chain_age_ms: 60000,
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "registry-evidence-1",
  ...overrides,
});
const scope = (overrides: Record<string, unknown> = {}) => ({
  identity, principal_id: "principal-1", beneficiary: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  action: "fee_recipient" as const, provider_id: "provider-1",
  policy_version: "v1", terms_version: "v1",
  evidence_kind: "provider_verified" as const, ...overrides,
});

describe("a stock eligibility beneficiary must differ from its mint", () => {
  it("keeps the producer-shaped eligibility scope", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope({ beneficiary: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" })).success).toBe(false);
  });
  it("keeps a non-fee-recipient scope with no beneficiary", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope({ action: "secondary_trading", beneficiary: null })).success).toBe(true);
  });
});
