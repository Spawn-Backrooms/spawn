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

describe('receiptLinkDecision receipt shape snapshot', () => {
  it('still accepts a plain receipt in the shape verifyLaunchReceipt returns', () => {
    expect(receiptLinkDecision(receipt)).toBe('new');
    expect(receiptLinkDecision(receipt, { ...receipt })).toBe('duplicate');
    expect(() => receiptLinkDecision({ ...receipt, slot: 43 }, receipt)).toThrow('TOKEN_LINK_CONFLICT');
  });

  it('refuses a receipt carrying fields no produced receipt carries', () => {
    // verifyLaunchReceipt returns an object literal with exactly the
    // VerifiedReceipt fields, so a stored row with an extra field is not a
    // receipt it produced.
    const forged = { ...receipt, platform_fee_lamports: '999999' } as VerifiedReceipt;
    expect(() => receiptLinkDecision(forged)).toThrow('UNVERIFIED_RECEIPT');
    expect(() => receiptLinkDecision(receipt, forged)).toThrow('UNVERIFIED_RECEIPT');
    const symbolKeyed = { ...receipt } as VerifiedReceipt;
    Object.defineProperty(symbolKeyed, Symbol('smuggled'), { value: 1, enumerable: true });
    expect(() => receiptLinkDecision(symbolKeyed)).toThrow('UNVERIFIED_RECEIPT');
  });

  it('refuses a receipt whose fields are not plain enumerable data properties', () => {
    const nonEnumerable = { ...receipt };
    Object.defineProperty(nonEnumerable, 'slot', { value: 42, enumerable: false });
    expect(() => receiptLinkDecision(nonEnumerable as VerifiedReceipt)).toThrow('UNVERIFIED_RECEIPT');
    const missing = { ...receipt } as Partial<VerifiedReceipt>;
    delete missing.slot;
    expect(() => receiptLinkDecision(missing as VerifiedReceipt)).toThrow('UNVERIFIED_RECEIPT');
  });

  it('refuses a getter that changes the mint between validation and the identity comparison', () => {
    // Validation reads mint_address and bonding_curve_address for the
    // public-key loop and the PDA check, and the identity comparison reads
    // them again. A getter serving the first mint for validation and a
    // second mint for the comparison previously linked as a duplicate of
    // the second mint's receipt without ever validating as it.
    const otherMint = Keypair.fromSeed(new Uint8Array(32).fill(29)).publicKey;
    const existing = {
      ...receipt,
      mint_address: otherMint.toBase58(),
      bonding_curve_address: bondingCurvePda(otherMint).toBase58(),
    };
    let mintReads = 0;
    let curveReads = 0;
    const forged = { ...receipt };
    Object.defineProperty(forged, 'mint_address', {
      enumerable: true,
      get() {
        mintReads++;
        return mintReads <= 2 ? mint.toBase58() : otherMint.toBase58();
      },
    });
    Object.defineProperty(forged, 'bonding_curve_address', {
      enumerable: true,
      get() {
        curveReads++;
        return curveReads <= 2
          ? bondingCurvePda(mint).toBase58()
          : bondingCurvePda(otherMint).toBase58();
      },
    });
    expect(() => receiptLinkDecision(forged as VerifiedReceipt, existing)).toThrow('UNVERIFIED_RECEIPT');
    expect(mintReads).toBe(0);
    expect(curveReads).toBe(0);
  });
});
