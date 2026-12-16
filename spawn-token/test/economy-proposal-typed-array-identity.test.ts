import {describe,expect,it} from 'vitest';
import {createEconomyPolicy,evaluateEconomyProposal,recordEconomyProposal} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyPolicy,EconomyProposal,EvaluatedEconomyProposal} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// A cloneable identity mismatch returns a blocked verdict, as the cyclic
// and shared-object cases in economy-policy-guards.test.ts pin. A typed
// array is cloneable too, but Object.freeze throws a raw TypeError on
// array-buffer views with elements, so a proposal whose agent_id held a
// Uint8Array crashed the deep-freeze of its blocked verdict instead of
// returning it. The same crash hit recordEconomyProposal when a stored
// blocked entry carried such a value and the audit list was frozen.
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
const proposal=(fields:Partial<EconomyProposal>={}):EconomyProposal=>({
 proposal_id:'p1',agent_id:binding.agent_id,owner_id:binding.owner_id,economy_id:binding.economy_id,
 policy_version:1,action:'propose_treasury_spend',requested_lamports:'4',reason:'Renew hosting',...fields,
});

describe('evaluateEconomyProposal returns a blocked verdict for a typed-array identity mismatch',()=>{
 it.each([
  ['a Uint8Array',new Uint8Array([1])],
  ['an Int32Array',new Int32Array([1])],
  ['a Float64Array',new Float64Array([1])],
  ['a BigInt64Array',new BigInt64Array([1n])],
 ] as const)('returns blocked, not a raw TypeError, when agent_id is %s',(_label,agent_id)=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal({agent_id:agent_id as unknown as string}),[]);
  expect([verdict.status,verdict.reason]).toEqual(['blocked','PROPOSAL_IDENTITY_MISMATCH']);
  expect(Object.isFrozen(verdict)).toBe(true);
  expect(Object.isFrozen(verdict.proposal)).toBe(true);
 });

 it('records a new verdict alongside a stored blocked entry carrying a typed-array agent_id',()=>{
  const storedBlocked:EvaluatedEconomyProposal={
   proposal:{...proposal({proposal_id:'p0'}),agent_id:new Uint8Array([1]) as unknown as string},
   status:'blocked',reason:'PROPOSAL_IDENTITY_MISMATCH',can_sign:false,can_execute:false,
  };
  const verdict=evaluateEconomyProposal(binding,policy,proposal(),[]);
  expect(verdict.status).toBe('eligible_human_review');
  expect(recordEconomyProposal([storedBlocked],verdict)).toHaveLength(2);
 });

 it('still evaluates and records an ordinary proposal',()=>{
  const verdict=evaluateEconomyProposal(binding,policy,proposal(),[]);
  expect(verdict.status).toBe('eligible_human_review');
  expect(recordEconomyProposal([],verdict)).toHaveLength(1);
 });
});
