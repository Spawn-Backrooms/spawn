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
const proposal=(proposal_id:string,requested_lamports='10'):EconomyProposal=>({
 proposal_id,agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports,
 reason:'Consider infrastructure spending',
});
// Eligible in isolation: each entry passes every per-entry stored check
// (allowed action, at most max_proposal_lamports, this binding's identity).
const eligibleAlone=(id:string,requested='10'):EvaluatedEconomyProposal=>
 evaluateEconomyProposal(binding,policy,proposal(id,requested),[]);
// What the writer actually produces: the second evaluation sees the first
// reservation, so a well-formed audit is built against the growing list.
const written=(...ids:string[]):readonly EvaluatedEconomyProposal[]=>{
 let audit:readonly EvaluatedEconomyProposal[]=[];
 for(const id of ids)audit=recordEconomyProposal(audit,evaluateEconomyProposal(binding,policy,proposal(id,'5'),audit));
 return audit;
};
const evaluate=(audit:unknown,requested='0')=>()=>
 evaluateEconomyProposal(binding,policy,proposal('p_next',requested),audit as readonly EvaluatedEconomyProposal[]);

describe('stored eligible reservations together fit the reserved cap', () => {
 it('rejects eligible entries that each fit alone but sum past max_reserved_lamports',()=>{
  // The writer could never have stored both: evaluated against the first
  // reservation, the second proposal blocks with RESERVED_BUDGET_EXCEEDED.
  const first=eligibleAlone('p1');
  expect(evaluateEconomyProposal(binding,policy,proposal('p2'),[first]).reason).toBe('RESERVED_BUDGET_EXCEEDED');
  // Stored together anyway, the pair would be counted toward the reserved
  // budget and veto every legitimate proposal, even a 0-lamport one.
  expect(evaluate([first,eligibleAlone('p2')])).toThrow('INVALID_PROPOSAL_AUDIT');
  expect(evaluate([eligibleAlone('p1','4'),eligibleAlone('p2','4'),eligibleAlone('p3','4')])).toThrow('INVALID_PROPOSAL_AUDIT');
 });

 it('keeps counting a well-formed audit whose reservations fit the cap exactly',()=>{
  const audit=written('p1','p2');
  expect(audit.map(entry=>entry.status)).toEqual(['eligible_human_review','eligible_human_review']);
  expect(evaluateEconomyProposal(binding,policy,proposal('p_next','0'),audit)).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
  expect(evaluateEconomyProposal(binding,policy,proposal('p_next','1'),audit).reason).toBe('RESERVED_BUDGET_EXCEEDED');
 });

 it('does not count eligible entries from another policy version toward this cap',()=>{
  const otherVersion:EvaluatedEconomyProposal={...eligibleAlone('p_other'),proposal:{...proposal('p_other','999'),policy_version:2}};
  expect(evaluateEconomyProposal(binding,policy,proposal('p_next','0'),[eligibleAlone('p1'),otherVersion])).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });

 it('does not count blocked entries toward the cap',()=>{
  const blocked:EvaluatedEconomyProposal={proposal:proposal('p_blocked','999'),status:'blocked',reason:'RESERVED_BUDGET_EXCEEDED',can_sign:false,can_execute:false};
  expect(evaluateEconomyProposal(binding,policy,proposal('p_next','0'),[eligibleAlone('p1'),blocked])).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });

 it('refuses the over-cap audit in the treasury report instead of counting it',()=>{
  const ledger=createEconomyLedger(binding,policy);
  expect(()=>economyTreasuryReport(ledger,[eligibleAlone('p1'),eligibleAlone('p2')])).toThrow('INVALID_PROPOSAL_AUDIT');
  expect(economyTreasuryReport(ledger,written('p1','p2'))).toMatchObject({proposal_count:2,blocked_proposal_count:0});
 });
});
