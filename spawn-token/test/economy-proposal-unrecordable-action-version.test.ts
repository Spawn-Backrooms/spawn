import {describe,expect,it} from 'vitest';
import {createEconomyPolicy,evaluateEconomyProposal,recordEconomyProposal} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// evaluateEconomyProposal validated only proposal_id, reason and
// requested_lamports up front (agent_id only for an eligible verdict).
// recordEconomyProposal also validates action as strict text and
// policy_version as a safe integer above zero, so an action holding a
// control or zero-width character evaluated as blocked
// ACTION_NOT_PERMITTED and a policy_version of 0 as blocked
// POLICY_VERSION_MISMATCH, and recording then refused both verdicts with
// INVALID_EVALUATED_PROPOSAL. Evaluating must fail closed with the same
// typed error recording would raise, while a well-formed unknown action
// and a mismatched policy_version stay blocked and recordable, and a
// mismatched identity stays a blocked verdict, as
// economy-proposal-unrecordable.test.ts pins.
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
const proposal=(fields:Record<string,unknown>={}):EconomyProposal=>({
 proposal_id:'p1',agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports:'4',reason:'Renew hosting',...fields,
} as EconomyProposal);

describe('evaluateEconomyProposal never returns a verdict recordEconomyProposal refuses for its action or policy_version',()=>{
 it.each([
  ['a control character','report\u0001'],
  ['a zero-width character','report\u200b'],
  ['a lone surrogate','report\ud83d'],
  ['more than 160 bytes','a'.repeat(161)],
  ['surrounding whitespace',' report'],
  ['an empty string',''],
  ['a non-string',42],
 ])('refuses an action with %s instead of blocking it as ACTION_NOT_PERMITTED',(_label,action)=>{
  expect(()=>evaluateEconomyProposal(binding,policy,proposal({action}),[]))
   .toThrow('INVALID_EVALUATED_PROPOSAL');
 });

 it.each([
  ['zero',0],
  ['a negative integer',-1],
  ['a fraction',1.5],
  ['a string','1'],
  ['null',null],
 ])('refuses a policy_version of %s instead of blocking it as POLICY_VERSION_MISMATCH',(_label,policy_version)=>{
  expect(()=>evaluateEconomyProposal(binding,policy,proposal({policy_version}),[]))
   .toThrow('INVALID_EVALUATED_PROPOSAL');
 });

 it('still blocks and records a well-formed unknown action',()=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal({action:'transfer_all'}),[]);
  expect([verdict.status,verdict.reason]).toEqual(['blocked','ACTION_NOT_PERMITTED']);
  expect(recordEconomyProposal([],verdict)).toHaveLength(1);
 });

 it('still blocks and records a mismatched policy_version',()=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal({policy_version:2}),[]);
  expect([verdict.status,verdict.reason]).toEqual(['blocked','POLICY_VERSION_MISMATCH']);
  expect(recordEconomyProposal([],verdict)).toHaveLength(1);
 });

 it('still returns a blocked verdict for a mismatched unrecordable agent_id',()=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal({agent_id:'agent\u0001_02'}),[]);
  expect([verdict.status,verdict.reason]).toEqual(['blocked','PROPOSAL_IDENTITY_MISMATCH']);
 });

 it('still evaluates and records an ordinary proposal',()=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal(),[]);
  expect(verdict.status).toBe('eligible_human_review');
  expect(recordEconomyProposal([],verdict)).toHaveLength(1);
 });
});
