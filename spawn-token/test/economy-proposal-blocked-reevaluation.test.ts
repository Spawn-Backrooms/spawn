import {describe,expect,it} from 'vitest';
import {createEconomyPolicy,evaluateEconomyProposal,recordEconomyProposal} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal,EvaluatedEconomyProposal} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// A proposal evaluated while its policy still awaited owner approval is
// recorded as blocked. Approving that same policy version afterwards does
// not make the identical proposal recordable as eligible:
// recordEconomyProposal is idempotent only for the exact stored entry and
// refuses a different verdict under the same proposal_id. Evaluation must
// therefore report the conflict instead of returning an eligible verdict
// that recording then rejects.
const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'fixture_genesis',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'fixture-launch',launch_slot:42,
};
const proposedPolicy:EconomyPolicy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'proposed',
 platform_recipient:null,other_recipients:[],
 allowed_actions:['propose_treasury_spend'],
 max_proposal_lamports:'10',max_reserved_lamports:'10',
});
const approvedPolicy:EconomyPolicy={...proposedPolicy,approval_status:'owner_approved'};
const proposal:EconomyProposal={
 proposal_id:'p1',agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports:'4',reason:'Renew hosting',
};

describe('evaluateEconomyProposal recorded verdict replay',()=>{
 it('blocks an identical proposal whose recorded verdict was blocked before policy approval',()=>{
  const blocked=evaluateEconomyProposal(binding,proposedPolicy,proposal,[]);
  expect([blocked.status,blocked.reason]).toEqual(['blocked','OWNER_APPROVAL_REQUIRED']);
  const audit=recordEconomyProposal([],blocked);

  expect(evaluateEconomyProposal(binding,approvedPolicy,proposal,audit)).toMatchObject({
   status:'blocked',reason:'PROPOSAL_CONFLICT',can_sign:false,can_execute:false,
  });
 });

 it('blocks an identical proposal whose stored eligible verdict is not the exact replay',()=>{
  const legacy:EvaluatedEconomyProposal={
   proposal,status:'eligible_human_review',reason:'Legacy review',can_sign:false,can_execute:false,
  };

  expect(evaluateEconomyProposal(binding,approvedPolicy,proposal,[legacy])).toMatchObject({
   status:'blocked',reason:'PROPOSAL_CONFLICT',can_sign:false,can_execute:false,
  });
 });

 it('keeps replaying the exact recorded eligible verdict',()=>{
  const eligible=evaluateEconomyProposal(binding,approvedPolicy,proposal,[]);
  const audit=recordEconomyProposal([],eligible);
  const replay=evaluateEconomyProposal(binding,approvedPolicy,proposal,audit);

  expect(replay).toMatchObject({
   status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED',can_sign:false,can_execute:false,
  });
  expect(recordEconomyProposal(audit,replay)).toBe(audit);
 });
});
