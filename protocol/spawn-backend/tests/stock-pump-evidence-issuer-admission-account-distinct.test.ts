import { describe, expect, it } from "vitest";
import { stockPumpEvidenceSchema, stockInstrumentSnapshotSchema } from "../src/stock-assets/contracts";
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
const pumpEvidence = (overrides: Record<string, unknown> = {}) => ({
  identity: identity({ instrument_id: "inst-1" }),
  source: "global" as const, admission_account: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  account_owner: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", quote_control: null,
  initial_virtual_quote_reserves: "1000", admitted: true,
  create_v2_enabled: true, creator_fee_enabled: false,
  commitment: "finalized" as const, observed_at_ms: 1000, expires_at_ms: 2000,
  observed_slot: 100, genesis_hash: MAINNET_GENESIS,
  evidence_kind: "synthetic_fixture" as const,
  evidence_ref: "ref-pump-evidence", ...overrides,
});

describe("a stock pump evidence issuer id must differ from its admission account", () => {
  it("keeps the producer-shaped pump evidence", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence({ identity: identity({ instrument_id: "inst-1", issuer_id: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" }) })).success).toBe(false);
  });
  it("keeps a not-admitted pump evidence row with distinct identity ids", () => {
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence({ admitted: false })).success).toBe(true);
  });
});

const snapshot = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, registry_version: "v1",
  identity: identity({ instrument_id: "inst-1" }), symbol: "SPYX",
  name: "Sample Stock", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", decimals: 8,
  control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 500 }, pending: null },
  transfers_paused: false, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  observed_slot: 100, observed_at_ms: 1000, expires_at_ms: 2000,
  issuer_evidence_ref: "ref-issuer", registry_evidence_ref: "ref-reg",
  pump_admission: { source: "global" as const,
    admission_account: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", quote_control: null,
    initial_virtual_quote_reserves: "1000", observed_slot: 100,
    evidence_ref: "ref-pump" },
  ...overrides,
});

describe("snapshot twin: issuer id vs admission account", () => {
  it("keeps the producer-shaped snapshot", () => {
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot()).success).toBe(true);
  });
  it("refuses the admission account as issuer id in the snapshot", () => {
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot({ identity: identity({ instrument_id: "inst-1", issuer_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }) })).success).toBe(false);
  });
  it("keeps a paused snapshot with a distinct issuer id", () => {
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot({ transfers_paused: true })).success).toBe(true);
  });
});
