import { describe, expect, it } from 'vitest';
import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import {
  createEconomyLedger,
  createEconomyPolicy,
  reconcileEconomyFee,
} from '../src/economy-policy.js';
import type { EconomyBinding, FinalizedFeeReceipt } from '../src/economy/types.js';
import { MINT, WALLET } from './fixtures.js';

const SIG1 = bs58.encode(new Uint8Array(64).fill(22));
const PLATFORM = new PublicKey(new Uint8Array(32).fill(14)).toBase58();
const binding: EconomyBinding = {
  economy_id: 'economy_01',
  agent_id: 'agent_01',
  owner_id: 'owner_01',
  launch_intent_id: 'launch_01',
  network: 'devnet',
  genesis_hash: 'FAKE_GENESIS_DEVNET',
  mint_address: MINT,
  creator_public_key: WALLET,
  launch_signature: 'launch-sig',
  launch_slot: 42,
};
const policy = createEconomyPolicy({
  economy_id: binding.economy_id,
  owner_id: binding.owner_id,
  version: 1,
  fee_basis: 'creator_fees_received',
  basis_confirmed: true,
  approval_status: 'owner_approved',
  platform_recipient: PLATFORM,
  other_recipients: [{ address: WALLET, share_bps: 8000 }],
  allowed_actions: ['report', 'propose_fee_claim', 'propose_fee_setup'],
  max_proposal_lamports: '100',
  max_reserved_lamports: '200',
});

function fee(overrides: Partial<FinalizedFeeReceipt> = {}): FinalizedFeeReceipt {
  return {
    receipt_id: `devnet:${SIG1}:0`,
    economy_id: binding.economy_id,
    network: binding.network,
    genesis_hash: binding.genesis_hash,
    mint_address: binding.mint_address,
    transaction_signature: SIG1,
    slot: 50,
    event_index: 0,
    status: 'finalized',
    source: 'pump_shared_creator_distribution',
    fee_basis: 'creator_fees_received',
    eligible_received_lamports: '100',
    platform_received_lamports: '20',
    source_distributed_lamports: '100',
    source_dust_lamports: '0',
    policy_version: 1,
    ...overrides,
  };
}

describe('reconcileEconomyFee shifted-coordinate replay policy_version validation', () => {
  it('refuses non-positive, fractional, non-finite, unsafe, or non-numeric policy_version on shifted-coordinate replay', () => {
    const ledger = reconcileEconomyFee(createEconomyLedger(binding, policy), fee());
    const invalidVersions: unknown[] = [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      '1',
      null,
      undefined,
    ];
    for (const policy_version of invalidVersions) {
      expect(() =>
        reconcileEconomyFee(
          ledger,
          fee({
            receipt_id: `devnet:${SIG1}:3`,
            event_index: 3,
            policy_version: policy_version as number,
          }),
        ),
      ).toThrow('FEE_SOURCE_ALREADY_ACCOUNTED');
    }
  });

  it('still replays a shifted-coordinate receipt under a valid positive integer policy_version', () => {
    const ledger = reconcileEconomyFee(createEconomyLedger(binding, policy), fee());
    const replayed = reconcileEconomyFee(
      ledger,
      fee({
        receipt_id: `devnet:${SIG1}:3`,
        event_index: 3,
        policy_version: 2,
      }),
    );
    expect(replayed.receipts).toHaveLength(1);
    expect(replayed.receipts[0]?.receipt_id).toBe(`devnet:${SIG1}:0`);
  });
});
