import { describe, expect, it } from 'vitest';
import { validatePublicMetadata } from '../src/metadata.js';
import { prepareLaunch } from '../src/launch.js';
import { evaluateEconomyProposal, recordEconomyProposal, registerEconomy, createEconomyPolicy } from '../src/economy-policy.js';
import type { EconomyBinding, EconomyProposal, EvaluatedEconomyProposal } from '../src/economy/types.js';
import type { VerifiedReceipt } from '../src/types.js';
import { input, rpc, clock, MINT, WALLET } from './fixtures.js';

const metadata = {
  name: 'Neon Karaoke', symbol: 'SPWN', description: 'A sign reads N\u0435on.', image: 'https://assets.example.org/image.png',
  showName: true, createdOn: 'https://spawn.example.org',
};
describe('new token names', () => {
  it.each(['N\u0435on', 'N\u24d4on', 'Neon\u200d', 'Neon\u0c15'])('refuses %j in metadata and launches', async (name) => {
    expect(() => validatePublicMetadata({ ...metadata, name })).toThrow(expect.objectContaining({ code: 'INVALID_NAME' }));
    expect(() => validatePublicMetadata({ ...metadata, symbol: name })).toThrow(expect.objectContaining({ code: 'INVALID_SYMBOL' }));
    await expect(prepareLaunch({ ...input, name }, rpc(), clock)).rejects.toMatchObject({ code: 'INVALID_NAME' });
  });
  it.each(['Неон Neon', '東京タワー', 'می\u200cخواهم', 'Neon x²'])('accepts %j', (name) => {
    expect(() => validatePublicMetadata({ ...metadata, name })).not.toThrow();
  });
});

const binding: EconomyBinding = {
  economy_id: '\u0435conomy', agent_id: 'ag\u0435nt', owner_id: 'owner_01', launch_intent_id: 'launch-\u0435a', network: 'devnet',
  genesis_hash: 'fixture_genesis', mint_address: MINT, creator_public_key: WALLET, launch_signature: 'fixture-launch', launch_slot: 42,
};
const launch = {
  status: 'finalized', intent_id: binding.launch_intent_id, slot: 42, mint_address: MINT, creator_public_key: WALLET,
  network: 'devnet', genesis_hash: binding.genesis_hash, transaction_signature: binding.launch_signature,
} as unknown as VerifiedReceipt;
const ids = { economy_id: binding.economy_id, agent_id: binding.agent_id, owner_id: binding.owner_id, launch_intent_id: binding.launch_intent_id };
describe('stored economies written before the rule', () => {
  it('replays a stored association and refuses a new one', () => {
    expect(registerEconomy([binding], ids, launch)).toEqual(binding);
    expect(() => registerEconomy([], ids, launch)).toThrow('INVALID_ECONOMY_ID');
    expect(registerEconomy([], { ...ids, economy_id: 'economy_01' }, launch)).toMatchObject({ agent_id: binding.agent_id, launch_intent_id: binding.launch_intent_id });
  });
  it('re-evaluates an audited proposal and refuses a new one', () => {
    const policy = createEconomyPolicy({
      economy_id: binding.economy_id, owner_id: binding.owner_id, version: 1, fee_basis: 'creator_fees_received', basis_confirmed: true,
      approval_status: 'owner_approved', platform_recipient: null, other_recipients: [], allowed_actions: ['report'],
    });
    const proposal: EconomyProposal = {
      proposal_id: 'w\u0435ekly', agent_id: binding.agent_id, owner_id: binding.owner_id, economy_id: binding.economy_id,
      policy_version: 1, action: 'report', requested_lamports: '0', reason: 'Weekly report',
    };
    const decision: EvaluatedEconomyProposal = { proposal, status: 'eligible_human_review', reason: 'HUMAN_REVIEW_REQUIRED', can_sign: false, can_execute: false };
    expect(evaluateEconomyProposal(binding, policy, proposal, [decision])).toEqual(decision);
    expect(evaluateEconomyProposal(binding, policy, { ...proposal, reason: 'Changed' }, [decision]).reason).toBe('PROPOSAL_CONFLICT');
    expect(() => evaluateEconomyProposal(binding, policy, proposal, [])).toThrow('INVALID_PROPOSAL_ID');
    expect(() => recordEconomyProposal([], decision)).toThrow('INVALID_PROPOSAL_ID');
    expect(recordEconomyProposal([], { ...decision, proposal: { ...proposal, proposal_id: 'weekly' } })).toHaveLength(1);
  });
});
