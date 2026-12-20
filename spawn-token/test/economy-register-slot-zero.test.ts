import { describe, expect, it } from 'vitest';
import { Keypair } from '@solana/web3.js';
import { registerEconomy } from '../src/economy/policy.js';
import type { EconomyAssociationInput } from '../src/economy/types.js';
import type { VerifiedReceipt } from '../src/types.js';

const association: EconomyAssociationInput = {
  economy_id: 'economy_01',
  agent_id: 'agent_01',
  owner_id: 'owner_01',
  launch_intent_id: 'launch_01',
};

const receipt: VerifiedReceipt = {
  intent_id: 'launch_01',
  parameters_hash: 'sha256:' + 'a'.repeat(64),
  message_hash: 'sha256:' + 'b'.repeat(64),
  transaction_signature: 'fixture-launch',
  network: 'devnet',
  genesis_hash: 'fixture_genesis',
  slot: 42,
  verified_at: '2026-12-01T00:00:00.000Z',
  wallet_public_key: Keypair.generate().publicKey.toBase58(),
  creator_public_key: Keypair.generate().publicKey.toBase58(),
  mint_address: Keypair.generate().publicKey.toBase58(),
  metadata_uri: 'https://example.com/meta.json',
  metadata_hash: 'sha256:' + 'c'.repeat(64),
  pump_program: Keypair.generate().publicKey.toBase58(),
  token_program: Keypair.generate().publicKey.toBase58(),
  decimals: 6,
  bonding_curve_address: Keypair.generate().publicKey.toBase58(),
  status: 'finalized',
};

describe('registerEconomy launch slot binding', () => {
  it('still registers an economy for a launch in a transaction-bearing slot', () => {
    expect(registerEconomy([], association, receipt).launch_slot).toBe(42);
    expect(registerEconomy([], association, { ...receipt, slot: 1 }).launch_slot).toBe(1);
  });

  it('refuses a launch naming the genesis slot, as no verified launch produces one', () => {
    // Slot 0 is the genesis slot and carries no transactions, so the
    // finalized create_v2 transaction verifyLaunchReceipt records can
    // never sit there: its slot comes from the finalized signature
    // status and transaction observation, which must agree.
    expect(() => registerEconomy([], association, { ...receipt, slot: 0 })).toThrow('INVALID_LAUNCH_SLOT');
  });

  it('keeps refusing slots that were already invalid', () => {
    expect(() => registerEconomy([], association, { ...receipt, slot: -1 })).toThrow('INVALID_LAUNCH_SLOT');
    expect(() => registerEconomy([], association, { ...receipt, slot: 1.5 })).toThrow('INVALID_LAUNCH_SLOT');
  });
});
