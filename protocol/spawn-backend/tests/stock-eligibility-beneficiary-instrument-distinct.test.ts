import { describe, expect, it } from "vitest";
import { instrumentEligibilitySchema, instrumentEligibilityScopeSchema } from "../src/stock-assets/contracts";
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
const eligibilityScope = (overrides: Record<string, unknown> = {}) => ({
  identity: identity(), principal_id: "principal-1", beneficiary: null,
  action: "secondary_trading" as const, provider_id: "provider-1",
  policy_version: "v1", terms_version: "v1",
  evidence_kind: "provider_verified" as const, ...overrides,
});
const eligibility = (overrides: Record<string, unknown> = {}) => ({
  ...eligibilityScope(), schema_version: 1 as const,
  decision: "allowed" as const, reason_code: null,
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "evidence-1", ...overrides,
});

describe("a stock eligibility beneficiary must differ from its instrument id", () => {
  it("keeps the producer-shaped scope and eligibility", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope()).success).toBe(true);
    expect(instrumentEligibilitySchema.safeParse(eligibility()).success).toBe(true);
  });
  it("refuses the instrument id as beneficiary in both schemas", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope({ action: "fee_recipient", beneficiary: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", identity: identity({ instrument_id: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" }) })).success).toBe(false);
    expect(instrumentEligibilitySchema.safeParse(eligibility({ action: "fee_recipient", beneficiary: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", identity: identity({ instrument_id: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" }) })).success).toBe(false);
  });
  it("keeps a fee-recipient scope with a distinct beneficiary", () => {
    const fee = { action: "fee_recipient", beneficiary: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" };
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope(fee)).success).toBe(true);
    expect(instrumentEligibilitySchema.safeParse(eligibility(fee)).success).toBe(true);
  });
});
