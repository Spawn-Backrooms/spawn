import {describe,expect,it} from 'vitest';
import {createEconomyLedger,createEconomyPolicy,evaluateEconomyProposal,recordEconomyProposal,registerEconomy} from '../src/economy-policy.js';
import {LaunchError} from '../src/metadata.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal,EvaluatedEconomyProposal} from '../src/economy/types.js';
import type {VerifiedReceipt} from '../src/types.js';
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
const proposal:EconomyProposal={
 proposal_id:'p1',agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports:'10',reason:'Consider infrastructure spending',
};
/** A stored policy is read back from the host's store, so it is untyped data here. */
const stored=(fields:Record<string,unknown>)=>({...policy,...fields}) as unknown as EconomyPolicy;
const evaluate=(storedPolicy:EconomyPolicy,item:EconomyProposal=proposal)=>()=>evaluateEconomyProposal(binding,storedPolicy,item,[]);

describe('evaluateEconomyProposal reads the stored policy like createEconomyLedger', () => {
 it('keeps evaluating a well-formed stored policy',()=>{
  expect(evaluate(policy)()).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
  expect(evaluate(policy,{...proposal,requested_lamports:'11'})().reason).toBe('PROPOSAL_BUDGET_EXCEEDED');
 });

 it.each([
  ['a string basis_confirmed flag',{basis_confirmed:'false'},'INVALID_POLICY_FLAGS'],
  ['a platform share other than 2000 bps',{platform_share_bps:0},'INVALID_PLATFORM_SHARE'],
  ['an execution mode other than human review',{execution_mode:'autonomous'},'INVALID_EXECUTION_MODE'],
  ['an allowed action outside the action list',{allowed_actions:['propose_treasury_spend','sign_transaction']},'INVALID_ALLOWED_ACTIONS'],
  ['a per-proposal cap above the reserved cap',{max_proposal_lamports:'10',max_reserved_lamports:'5'},'INVALID_POLICY_BUDGET'],
 ])('rejects a stored policy with %s, as createEconomyLedger does',(_name,fields,code)=>{
  const corrupted=stored(fields);
  expect(()=>createEconomyLedger(binding,corrupted)).toThrow(code);
  expect(evaluate(corrupted)).toThrow(LaunchError);
  expect(evaluate(corrupted)).toThrow(code);
 });

 it('does not mark a proposal for an action outside the action list as eligible',()=>{
  const corrupted=stored({allowed_actions:['sign_transaction']});
  expect(evaluate(corrupted,{...proposal,action:'sign_transaction' as EconomyProposal['action'],requested_lamports:'0'})).toThrow('INVALID_ALLOWED_ACTIONS');
 });

 it('applies the documented defaults to a stored policy that omits optional fields',()=>{
  const {allowed_actions:_a,max_proposal_lamports:_p,max_reserved_lamports:_r,...legacy}=policy;
  const legacyPolicy=legacy as unknown as EconomyPolicy;
  expect(evaluate(legacyPolicy)().reason).toBe('ACTION_NOT_PERMITTED');
  expect(evaluate(legacyPolicy,{...proposal,action:'report',requested_lamports:'0'})()).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });
});

describe('evaluateEconomyProposal proposal_id conflict', () => {
 it('blocks a changed proposal reusing a recorded proposal_id, while an identical re-evaluation stays eligible',()=>{
  const original:EconomyProposal={...proposal,requested_lamports:'9'};
  const recorded=recordEconomyProposal([],evaluateEconomyProposal(binding,policy,original,[]));
  expect(evaluateEconomyProposal(binding,policy,original,recorded)).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED',can_sign:false,can_execute:false});
  const control:EconomyProposal={...proposal,proposal_id:'p2',requested_lamports:'2'};
  expect(evaluateEconomyProposal(binding,policy,control,recorded)).toMatchObject({status:'blocked',reason:'RESERVED_BUDGET_EXCEEDED'});
  const changed:EconomyProposal={...original,requested_lamports:'10'};
  expect(evaluateEconomyProposal(binding,policy,changed,recorded)).toMatchObject({status:'blocked',reason:'PROPOSAL_CONFLICT',can_sign:false,can_execute:false});
 });
});

describe('historical Telugu-mixed ids replay under the prior text rules', () => {
 it('re-evaluates the same historical report proposal',()=>{
  const report:EconomyProposal={...proposal,proposal_id:'weekly\u0c15-report',action:'report',requested_lamports:'0',reason:'Weekly report'};
  const decision:EvaluatedEconomyProposal={proposal:report,status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED',can_sign:false,can_execute:false};
  const audit=JSON.parse(JSON.stringify([decision])) as EvaluatedEconomyProposal[];
  expect(recordEconomyProposal(audit,decision)).toEqual(audit);
  expect(evaluateEconomyProposal(binding,policy,report,audit)).toEqual(decision);
  // Normal policy checks still run on the replay; it is not returned blind.
  expect(evaluateEconomyProposal(binding,{...policy,revoked:true},report,audit)).toMatchObject({status:'blocked',reason:'POLICY_REVOKED'});
  // A changed proposal under the recorded id still conflicts, and an unseen
  // mixed id is a new proposal and stays strict.
  expect(evaluateEconomyProposal(binding,policy,{...report,reason:'Changed report'},audit)).toMatchObject({status:'blocked',reason:'PROPOSAL_CONFLICT'});
  expect(()=>evaluateEconomyProposal(binding,policy,report,[])).toThrow('INVALID_PROPOSAL_ID');
  // The waiver covers only the Telugu rule: zero-width text still refuses.
  const zeroWidth:EconomyProposal={...report,proposal_id:'weekly\u0c15\u200b-report'};
  const zeroWidthAudit=JSON.parse(JSON.stringify([{...decision,proposal:zeroWidth}])) as EvaluatedEconomyProposal[];
  expect(()=>evaluateEconomyProposal(binding,policy,zeroWidth,zeroWidthAudit)).toThrow('INVALID_PROPOSAL_ID');
 });

 it('re-registers the same historical economy association',()=>{
  const storedBinding:EconomyBinding={...binding,launch_intent_id:'launch\u0c15-01'};
  const association={economy_id:storedBinding.economy_id,agent_id:storedBinding.agent_id,owner_id:storedBinding.owner_id,launch_intent_id:storedBinding.launch_intent_id};
  const launch={status:'finalized',intent_id:storedBinding.launch_intent_id,slot:storedBinding.launch_slot,mint_address:storedBinding.mint_address,creator_public_key:storedBinding.creator_public_key,network:storedBinding.network,genesis_hash:storedBinding.genesis_hash,transaction_signature:storedBinding.launch_signature} as VerifiedReceipt;
  expect(registerEconomy([storedBinding],association,launch)).toEqual(storedBinding);
  expect(()=>registerEconomy([storedBinding],association,{...launch,slot:43})).toThrow('ECONOMY_ASSOCIATION_CONFLICT');
  expect(()=>registerEconomy([],association,launch)).toThrow('INVALID_ECONOMY_ID');
 });
});
