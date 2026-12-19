import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {evaluateEconomyProposal,recordEconomyProposal,registerEconomy} from '../src/economy-policy.js';
import type {EconomyAssociationInput,EconomyBinding,EconomyPolicy,EvaluatedEconomyProposal} from '../src/economy/types.js';
import type {VerifiedReceipt} from '../src/types.js';
import {MINT,WALLET} from './fixtures.js';

// Records written before the mixed-Malayalam rule: the association ids, the
// launch intent and the proposal id each fuse a Malayalam letter into a
// print word. Replaying them exactly must keep working; admitting a new id
// of that shape, or changed data under a stored id, must not.
const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const association:EconomyAssociationInput={economy_id:'economy\u0D1501',agent_id:'agent\u0D1501',owner_id:'owner\u0D1501',launch_intent_id:'launch\u0D15-edition'};
const receipt:VerifiedReceipt={intent_id:'launch\u0D15-edition',parameters_hash:'params',message_hash:'message',transaction_signature:'launch-sig',network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',slot:42,verified_at:'2026-10-03T21:20:00.000Z',wallet_public_key:WALLET,creator_public_key:WALLET,mint_address:MINT,metadata_uri:'https://assets.example.org/sha256-abc.json',metadata_hash:`sha256:${'a'.repeat(64)}`,pump_program:WALLET,token_program:WALLET,decimals:6,bonding_curve_address:WALLET,status:'finalized'};
function stored():{binding:EconomyBinding;policy:EconomyPolicy;audit:EvaluatedEconomyProposal[]}{
 return JSON.parse(JSON.stringify({
  binding:{...association,network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,launch_signature:'launch-sig',launch_slot:42},
  policy:{economy_id:association.economy_id,owner_id:association.owner_id,version:1,fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',platform_recipient:PLATFORM,other_recipients:[{address:WALLET,share_bps:8000}],allowed_actions:['report','propose_fee_setup','propose_fee_claim'],max_proposal_lamports:'100',max_reserved_lamports:'200',revoked:false,platform_share_bps:2000,execution_mode:'human_review_only'},
  audit:[{proposal:{proposal_id:'proposal\u0D15',agent_id:association.agent_id,owner_id:association.owner_id,economy_id:association.economy_id,policy_version:1,action:'propose_fee_claim',requested_lamports:'50',reason:'claim fees'},status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED',can_sign:false,can_execute:false}],
 }));
}

describe('exact retries of an economy stored before the mixed-Malayalam rule',()=>{
 it('re-registers the stored binding, re-evaluates and re-records the stored proposal',()=>{
  const s=stored();
  const frozenBinding=Object.freeze({...s.binding});
  expect(registerEconomy([frozenBinding],association,receipt)).toBe(frozenBinding);
  expect(recordEconomyProposal(s.audit,s.audit[0]!)).toEqual(s.audit);
  expect(evaluateEconomyProposal(s.binding,s.policy,s.audit[0]!.proposal,s.audit)).toEqual(s.audit[0]);
 });

 it('still refuses the same ids as a new registration or a new proposal',()=>{
  const s=stored();
  expect(()=>registerEconomy([],association,receipt)).toThrow('INVALID_ECONOMY_ID');
  expect(()=>evaluateEconomyProposal(s.binding,s.policy,{...s.audit[0]!.proposal,proposal_id:'proposals\u0D15'},s.audit)).toThrow('INVALID_PROPOSAL_ID');
  expect(()=>recordEconomyProposal(s.audit,{...s.audit[0]!,proposal:{...s.audit[0]!.proposal,proposal_id:'proposals\u0D15'}})).toThrow('INVALID_PROPOSAL_ID');
 });

 it('keeps the conflict checks for changed data under a stored id',()=>{
  const s=stored();
  expect(()=>registerEconomy([s.binding],{...association,owner_id:'owner_02'},receipt)).toThrow('ECONOMY_ASSOCIATION_CONFLICT');
  const changed=evaluateEconomyProposal(s.binding,s.policy,{...s.audit[0]!.proposal,requested_lamports:'60'},s.audit);
  expect([changed.status,changed.reason]).toEqual(['blocked','PROPOSAL_CONFLICT']);
  expect(()=>recordEconomyProposal(s.audit,{...s.audit[0]!,proposal:{...s.audit[0]!.proposal,requested_lamports:'60'}})).toThrow('PROPOSAL_CONFLICT');
 });

 it('does not reopen the zero-width rule on a retry',()=>{
  const s=stored();
  expect(()=>registerEconomy([s.binding],{...association,economy_id:'economy\u0D1501\u200b'},receipt)).toThrow('INVALID_ECONOMY_ID');
  expect(()=>evaluateEconomyProposal(s.binding,s.policy,{...s.audit[0]!.proposal,proposal_id:'proposal\u0D15\u200b'},s.audit)).toThrow('INVALID_PROPOSAL_ID');
 });

 it('still admits clean new ids',()=>{
  const s=stored();
  const clean={economy_id:'economy_02',agent_id:'agent_02',owner_id:'owner_02',launch_intent_id:'launch_02'};
  expect(registerEconomy([],clean,{...receipt,intent_id:'launch_02'})).toMatchObject(clean);
  const next=evaluateEconomyProposal(s.binding,s.policy,{...s.audit[0]!.proposal,proposal_id:'p2'},s.audit);
  expect([next.status,next.reason]).toEqual(['eligible_human_review','HUMAN_REVIEW_REQUIRED']);
 });
});
