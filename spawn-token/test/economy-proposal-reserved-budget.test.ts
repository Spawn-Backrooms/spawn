import {describe,expect,it} from 'vitest';
import {createEconomyLedger,createEconomyPolicy,economyTreasuryReport,evaluateEconomyProposal,recordEconomyProposal} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal,EvaluatedEconomyProposal} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'fixture_genesis',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'fixture-launch',launch_slot:42,
};
const policy:EconomyPolicy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:null,other_recipients:[],
 allowed_actions:['report','propose_treasury_spend'],
 max_proposal_lamports:'10',max_reserved_lamports:'10',
});
type Lamports=EconomyProposal['requested_lamports'];
const proposal=(proposal_id:string,requested_lamports:Lamports='10'):EconomyProposal=>({
 proposal_id,agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports,
 reason:'Consider infrastructure spending',
});
// Eligible in isolation: each entry passes every per-entry stored check
// (allowed action, at most max_proposal_lamports, this binding's identity).
const eligibleAlone=(id:string,requested:Lamports='10'):EvaluatedEconomyProposal=>
 evaluateEconomyProposal(binding,policy,proposal(id,requested),[]);
// What a policy-aware writer produces: each evaluation sees the audit it
// joins, so a well-formed audit is built against the growing list.
const written=(...ids:string[]):readonly EvaluatedEconomyProposal[]=>{
 let audit:readonly EvaluatedEconomyProposal[]=[];
 for(const id of ids)audit=recordEconomyProposal(audit,evaluateEconomyProposal(binding,policy,proposal(id,'5'),audit),{binding,policy});
 return audit;
};
const evaluate=(audit:readonly EvaluatedEconomyProposal[],requested:Lamports='0')=>
 evaluateEconomyProposal(binding,policy,proposal('p_next',requested),audit);

describe('stored eligible reservations together fit the reserved cap', () => {
 it('re-evaluates an eligible verdict against the audit it joins at append time',()=>{
  // Two verdicts from one empty snapshot each fit alone (6 and 5 under a
  // cap of 10), so a plain append would store a set reserving 11. The
  // policy-aware append re-evaluates the second against the audit it
  // joins and records it blocked instead.
  const first=evaluateEconomyProposal(binding,policy,proposal('p1','6'),[]);
  const second=evaluateEconomyProposal(binding,policy,proposal('p2','5'),[]);
  expect([first.status,second.status]).toEqual(['eligible_human_review','eligible_human_review']);
  const audit=recordEconomyProposal(recordEconomyProposal([],first,{binding,policy}),second,{binding,policy});
  expect(audit.map(entry=>[entry.status,entry.reason])).toEqual([
   ['eligible_human_review','HUMAN_REVIEW_REQUIRED'],
   ['blocked','RESERVED_BUDGET_EXCEEDED'],
  ]);
  expect(economyTreasuryReport(createEconomyLedger(binding,policy),audit)).toMatchObject({proposal_count:2,blocked_proposal_count:1});
  expect(evaluate(audit,'5').reason).toBe('RESERVED_BUDGET_EXCEEDED');
 });

 it('keeps a legacy over-cap audit readable and leaves it no reserved budget',()=>{
  // Appends made without a policy context (the legacy recorder shape)
  // could already store the over-cap set. It stays readable: the report
  // counts what was recorded, and evaluation blocks every new proposal,
  // even a 0-lamport one, instead of refusing the audit outright.
  const audit=recordEconomyProposal(recordEconomyProposal([],eligibleAlone('p1','6')),eligibleAlone('p2','5'));
  expect(economyTreasuryReport(createEconomyLedger(binding,policy),audit)).toMatchObject({proposal_count:2,blocked_proposal_count:0});
  expect(evaluate(audit).reason).toBe('RESERVED_BUDGET_EXCEEDED');
  expect(evaluate([eligibleAlone('p1','4'),eligibleAlone('p2','4'),eligibleAlone('p3','4')]).reason).toBe('RESERVED_BUDGET_EXCEEDED');
 });

 it('keeps counting a well-formed audit whose reservations fit the cap exactly',()=>{
  const audit=written('p1','p2');
  expect(audit.map(entry=>entry.status)).toEqual(['eligible_human_review','eligible_human_review']);
  expect(evaluate(audit)).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
  expect(evaluate(audit,'1').reason).toBe('RESERVED_BUDGET_EXCEEDED');
 });

 it('does not count eligible entries from another policy version toward this cap',()=>{
  const otherVersion:EvaluatedEconomyProposal={...eligibleAlone('p_other'),proposal:{...proposal('p_other','999'),policy_version:2}};
  expect(evaluate([eligibleAlone('p1'),otherVersion])).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });

 it('does not count blocked entries toward the cap',()=>{
  const blocked:EvaluatedEconomyProposal={proposal:proposal('p_blocked','999'),status:'blocked',reason:'RESERVED_BUDGET_EXCEEDED',can_sign:false,can_execute:false};
  expect(evaluate([eligibleAlone('p1'),blocked])).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });
});
