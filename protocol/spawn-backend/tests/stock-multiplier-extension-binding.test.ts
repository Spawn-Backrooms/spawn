import { describe, expect, it } from "vitest";
import {
  stockInstrumentSnapshotSchema,
  stockMintEvidenceSchema,
  verifiedStockIdentitySchema,
} from "../src/stock-assets/contracts";

const KEY = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

const profile = (extensions: string[]) => ({
  extensions,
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
});

const identity = {
  chain: "solana:mainnet-beta",
  mint: "So11111111111111111111111111111111111111112",
  issuer_id: "issuer-1",
  instrument_id: "instrument-1",
};

const schedule = (active: [string, string], pending: [string, string] | null = null) => ({
  active: {
    value: { numerator: active[0], denominator: active[1] },
    effective_from_ms: 100,
  },
  pending:
    pending === null
      ? null
      : {
          value: { numerator: pending[0], denominator: pending[1] },
          effective_from_ms: 5000,
        },
});

const evidence = (extensions: string[], multiplier: unknown) => ({
  identity,
  token_program: KEY,
  decimals: 6,
  control_profile: profile(extensions),
  multiplier,
  initialized: true,
  executable: false,
  is_native: false,
  transfers_paused: false,
  commitment: "finalized",
  observed_at_ms: 1000,
  expires_at_ms: 2000,
  observed_slot: 42,
  genesis_hash: MAINNET_GENESIS,
  evidence_kind: "synthetic_fixture",
  evidence_ref: "fixture-1",
});

const verified = (extensions: string[], multiplier: unknown) => ({
  schema_version: 1,
  registry_version: "registry-1",
  identity,
  symbol: "ACME",
  name: "Acme Corp",
  token_program: KEY,
  decimals: 6,
  control_profile: profile(extensions),
  multiplier,
  transfers_paused: false,
  terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS,
  evidence_kind: "synthetic_fixture",
  observed_slot: 42,
  observed_at_ms: 1000,
  expires_at_ms: 2000,
  issuer_evidence_ref: "fixture-1",
  registry_evidence_ref: "fixture-2",
});

describe("stock multiplier extension binding", () => {
  it("refuses a non-unit multiplier when the mint has no ScaledUiAmountConfig", () => {
    // Without the extension the Token-2022 multiplier is implicitly
    // exactly 1 and no pending change can exist, so evidence or a
    // verified identity naming 2/1 would double every scaled quantity.
    for (const multiplier of [schedule(["2", "1"]), schedule(["1", "1"], ["2", "1"])]) {
      expect(
        stockMintEvidenceSchema.safeParse(evidence([], multiplier)).success,
      ).toBe(false);
      expect(
        verifiedStockIdentitySchema.safeParse(verified([], multiplier)).success,
      ).toBe(false);
      expect(
        stockInstrumentSnapshotSchema.safeParse({
          ...verified([], multiplier),
          pump_admission: {
            source: "global",
            admission_account: KEY,
            account_owner: KEY,
            quote_control: null,
            initial_virtual_quote_reserves: "1000",
            observed_slot: 42,
            evidence_ref: "fixture-3",
          },
        }).success,
      ).toBe(false);
    }
  });

  it("accepts a unit multiplier without the extension and any multiplier with it", () => {
    for (const multiplier of [schedule(["1", "1"]), schedule(["2", "2"])]) {
      expect(
        stockMintEvidenceSchema.safeParse(evidence([], multiplier)).success,
      ).toBe(true);
      expect(
        verifiedStockIdentitySchema.safeParse(verified([], multiplier)).success,
      ).toBe(true);
    }
    expect(
      stockMintEvidenceSchema.safeParse(
        evidence(["ScaledUiAmountConfig"], schedule(["2", "1"], ["3", "1"])),
      ).success,
    ).toBe(true);
    expect(
      verifiedStockIdentitySchema.safeParse(
        verified(["ScaledUiAmountConfig"], schedule(["2", "1"])),
      ).success,
    ).toBe(true);
  });
});
