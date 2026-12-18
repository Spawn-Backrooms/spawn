import {describe,expect,it} from 'vitest';
import {createEconomyPolicy,evaluateEconomyProposal} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal,EvaluatedEconomyProposal} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// Block-reason canonicalisation: an eligible stored entry whose reason
// is a block code padded with an unassigned code point (Tamil U+0B80,
// Cherokee U+13F6 -- \p{Cn}, no glyph of their own) renders as the
// code and must not evade the check, exactly like the Cf padding
// already stripped. An assigned neighbour (Tamil U+0B85) is not
// stripped, so that reason stays free text. \p{Cn} follows the
// runtime's Unicode tables, like the other \p{...} classes here.
const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'fixture_genesis',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'fixture-launch',launch_slot:42,
};
const policy:EconomyPolicy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:null,other_recipients:[],
 allowed_actions:['propose_treasury_spend'],
 max_proposal_lamports:'10',max_reserved_lamports:'10',
});
const proposal=(proposal_id:string,reason:string):EconomyProposal=>({
 proposal_id,agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports:'4',reason,
});
const storedEligible=(reason:string):EvaluatedEconomyProposal=>({
 proposal:proposal('p_stored','Renew hosting'),status:'eligible_human_review',reason,can_sign:false,can_execute:false,
});

describe('economy proposal block reason padded with unassigned code points',()=>{
 it.each(['POLICY\u0B80_REVOKED','POLICY_REVOKED\u13F6','\u038BPOLICY_REVOKED'])(
  'refuses a stored eligible entry with reason %j',(reason)=>{
   expect(()=>evaluateEconomyProposal(binding,policy,proposal('p_next','Renew hosting'),[storedEligible(reason)]))
    .toThrow('INVALID_PROPOSAL_AUDIT');
  });
 it('keeps an assigned-neighbour reason as free text',()=>{
  const next=evaluateEconomyProposal(binding,policy,proposal('p_next','Renew hosting'),[storedEligible('POLICY\u0B85_REVOKED')]);
  expect(next.status).toBe('eligible_human_review');
 });
});
