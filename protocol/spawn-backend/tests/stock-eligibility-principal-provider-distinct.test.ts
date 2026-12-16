import { describe, expect, it } from "vitest";
import {
  instrumentEligibilitySchema, instrumentEligibilityScopeSchema,
  stockExecutableTokenPriceSchema, stockInstrumentSnapshotSchema,
  verifiedStockIdentitySchema,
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
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const verified = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, registry_version: "v1", identity,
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
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  ...verified(),
  pump_admission: {
    source: "global" as const, admission_account: "So11111111111111111111111111111111111111112",
    quote_control: null, initial_virtual_quote_reserves: "1000",
    observed_slot: 42, evidence_ref: "pump-evidence-1",
  },
  ...overrides,
});
const scope = (overrides: Record<string, unknown> = {}) => ({
  identity, principal_id: "principal-1", beneficiary: null,
  action: "secondary_trading" as const, provider_id: "provider-1",
  policy_version: "v1", terms_version: "v1",
  evidence_kind: "provider_verified" as const, ...overrides,
});
const price = (overrides: Record<string, unknown> = {}) => ({
  kind: "executable_token" as const, identity,
  quote_asset_mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  price_basis: "quote_base_units_per_scaled_unit" as const,
  price: { numerator: "500000000", denominator: "1000000" },
  side: "buy" as const, for_input_raw: "1000000",
  minimum_output_raw: "2000", quote_id: "quote-1",
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "ref-1",
  ...overrides,
});

describe("a stock eligibility principal id must differ from its provider id", () => {
  it("keeps the producer-shaped eligibility scope", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope({ provider_id: "principal-1" })).success).toBe(false);
  });
  it("keeps an issuance eligibility scope with distinct parties", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(scope({ action: "issuance" })).success).toBe(true);
  });
});

describe("stock eligibility decision principal provider", () => {
  it("refuses a decision naming the principal as provider", () => {
    expect(instrumentEligibilitySchema.safeParse({
      ...scope({ provider_id: "principal-1" }), schema_version: 1,
      decision: "allowed", reason_code: null,
      observed_at_ms: 1000, expires_at_ms: 2000,
      evidence_ref: "evidence-1",
    }).success).toBe(false);
  });
  it("refuses a fee-recipient beneficiary naming the provider", () => {
    const key = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    expect(instrumentEligibilityScopeSchema.safeParse(scope({
      action: "fee_recipient", beneficiary: key, provider_id: key,
    })).success).toBe(false);
    expect(instrumentEligibilitySchema.safeParse({
      ...scope({ action: "fee_recipient", beneficiary: key,
        provider_id: key }),
      schema_version: 1, decision: "allowed", reason_code: null,
      observed_at_ms: 1000, expires_at_ms: 2000,
      evidence_ref: "evidence-1",
    }).success).toBe(false);
  });
});
