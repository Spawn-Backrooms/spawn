import { describe, expect, it } from 'vitest';
import { Keypair } from '@solana/web3.js';
import { bondingCurvePda, PUMP_PROGRAM_ID } from '@pump-fun/pump-sdk';
import { TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import bs58 from 'bs58';
import { receiptLinkDecision } from '../src/receipt.js';
import type { VerifiedReceipt } from '../src/types.js';

const wallet = Keypair.fromSeed(new Uint8Array(32).fill(21)).publicKey.toBase58();
const mint = Keypair.fromSeed(new Uint8Array(32).fill(23)).publicKey;
const receipt: VerifiedReceipt = {
  intent_id: 'launch_01',
  parameters_hash: 'sha256:' + 'a'.repeat(64),
  message_hash: 'sha256:' + 'b'.repeat(64),
  transaction_signature: bs58.encode(Buffer.alloc(64, 7)),
  network: 'devnet',
  genesis_hash: 'fixture_genesis',
  slot: 42,
  verified_at: '2026-12-01T00:00:00.000Z',
  wallet_public_key: wallet,
  creator_public_key: wallet,
  mint_address: mint.toBase58(),
  metadata_uri: 'https://assets.example.org/sha256-abc.json',
  metadata_hash: 'sha256:' + 'c'.repeat(64),
  pump_program: PUMP_PROGRAM_ID.toBase58(),
  token_program: TOKEN_2022_PROGRAM_ID.toBase58(),
  decimals: 6,
  bonding_curve_address: bondingCurvePda(mint).toBase58(),
  status: 'finalized',
};

describe('receiptLinkDecision slot zero binding', () => {
  it('still accepts a receipt in a transaction-bearing slot', () => {
    expect(receiptLinkDecision(receipt)).toBe('new');
    expect(receiptLinkDecision(receipt, { ...receipt })).toBe('duplicate');
    expect(receiptLinkDecision({ ...receipt, slot: 1 })).toBe('new');
  });

  it('refuses a receipt naming the genesis slot, as no verified launch produces one', () => {
    // Slot 0 is the genesis slot and carries no transactions, so the
    // finalized create_v2 transaction verifyLaunchReceipt records can never
    // sit there: its slot comes from the finalized signature status and
    // transaction observation, which must agree.
    const forged = { ...receipt, slot: 0 } as VerifiedReceipt;
    expect(() => receiptLinkDecision(forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(forged, { ...forged })).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(receipt, forged)).toThrow('UNVERIFIED_RECEIPT');
  });
});
