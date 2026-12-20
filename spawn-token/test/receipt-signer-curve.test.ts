import { describe, expect, it } from 'vitest';
import { Keypair, PublicKey } from '@solana/web3.js';
import { bondingCurvePda, PUMP_PROGRAM_ID } from '@pump-fun/pump-sdk';
import { TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import bs58 from 'bs58';
import { receiptLinkDecision } from '../src/receipt.js';
import type { VerifiedReceipt } from '../src/types.js';

const wallet = Keypair.fromSeed(new Uint8Array(32).fill(21)).publicKey;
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
  wallet_public_key: wallet.toBase58(),
  creator_public_key: wallet.toBase58(),
  mint_address: mint.toBase58(),
  metadata_uri: 'https://assets.example.org/sha256-abc.json',
  metadata_hash: 'sha256:' + 'c'.repeat(64),
  pump_program: PUMP_PROGRAM_ID.toBase58(),
  token_program: TOKEN_2022_PROGRAM_ID.toBase58(),
  decimals: 6,
  bonding_curve_address: bondingCurvePda(mint).toBase58(),
  status: 'finalized',
};

describe('receiptLinkDecision signer curve binding', () => {
  it('still accepts a receipt whose wallet and mint are signer keys', () => {
    expect(PublicKey.isOnCurve(wallet.toBytes())).toBe(true);
    expect(PublicKey.isOnCurve(mint.toBytes())).toBe(true);
    // The bonding curve is a PDA: off-curve by design, and admissible.
    expect(PublicKey.isOnCurve(bondingCurvePda(mint).toBytes())).toBe(false);
    expect(receiptLinkDecision(receipt)).toBe('new');
    expect(receiptLinkDecision(receipt, { ...receipt })).toBe('duplicate');
  });

  it('refuses a receipt naming an off-curve wallet, as no verified launch produces one', () => {
    // The wallet is the fee payer and first signer of the verified
    // transaction, whose signatures verifyLaunchReceipt checks, so an
    // off-curve point (here the mint's own bonding-curve PDA) can
    // never be the wallet on a produced receipt.
    const forged: VerifiedReceipt = {
      ...receipt,
      wallet_public_key: bondingCurvePda(mint).toBase58(),
      creator_public_key: bondingCurvePda(mint).toBase58(),
    };
    expect(() => receiptLinkDecision(forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(receipt, forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(forged, forged)).toThrow('UNVERIFIED_RECEIPT');
  });

  it('refuses a receipt naming an off-curve mint, as no verified launch produces one', () => {
    // The mint is the second signer of the verified transaction and
    // must be a Token-2022-owned initialized mint account, which an
    // off-curve point (here a PDA of the wallet) cannot be.
    const offCurveMint = bondingCurvePda(wallet);
    const forged: VerifiedReceipt = {
      ...receipt,
      mint_address: offCurveMint.toBase58(),
      bonding_curve_address: bondingCurvePda(offCurveMint).toBase58(),
    };
    expect(() => receiptLinkDecision(forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(receipt, forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(forged, forged)).toThrow('UNVERIFIED_RECEIPT');
  });
});
