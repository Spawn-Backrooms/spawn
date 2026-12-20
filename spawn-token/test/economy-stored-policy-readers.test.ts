import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {NATIVE_MINT} from '@solana/spl-token';
import {feeSharingConfigPda} from '@pump-fun/pump-sdk';
import bs58 from 'bs58';
import {buildUnsignedEconomyPlan,createEconomyPolicy,evaluateEconomyProposal,verifyEconomyFeeReceipt} from '../src/index.js';
import type {EconomyBinding,EconomyPolicy} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const SIG=bs58.encode(new Uint8Array(64).fill(17));
const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'launch-sig',launch_slot:42,
};
const policy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:PLATFORM,other_recipients:[{address:WALLET,share_bps:8000}],
 allowed_actions:['report','propose_fee_claim'],max_proposal_lamports:'100',max_reserved_lamports:'200',
});
// Policies as writers before #101 stored them: platform_recipient '' meant
// "no recipient". requireLedger/economyTreasuryReport already read them that
// way (see economy-ledger-stored-policy.test.ts); every other consumer of a
// stored policy must read the same stored bytes the same way.
const legacyReport={...policy,platform_recipient:'',other_recipients:[],allowed_actions:['report'],max_proposal_lamports:'0',max_reserved_lamports:'0'} as unknown as EconomyPolicy;
const legacyFeeClaim={...policy,platform_recipient:''} as unknown as EconomyPolicy;
const state={...binding,slot:45,creator_public_key:WALLET,phase:'bonding_curve' as const,holder_rewards:false as const,cashback:false as const,mayhem:false as const,quote_mint:NATIVE_MINT.toBase58(),sharing_config:null};

describe('every consumer reads a stored policy the way the ledger reads it',()=>{
 it('evaluates a report proposal under a legacy policy with platform_recipient ""',()=>{
  const verdict=evaluateEconomyProposal(binding,legacyReport,{
   proposal_id:'proposal_01',agent_id:binding.agent_id,owner_id:binding.owner_id,
   economy_id:binding.economy_id,policy_version:1,action:'report',requested_lamports:'0',reason:'monthly report',
  },[]);
  expect(verdict).toMatchObject({status:'eligible_human_review',reason:'HUMAN_REVIEW_REQUIRED'});
 });

 it('refuses a plan under a legacy fee-claim policy for the missing recipient, not a malformed key',async()=>{
  await expect(buildUnsignedEconomyPlan(binding,legacyFeeClaim,state,{plan_id:'plan_01',fee_payer:WALLET,action:'distribute_creator_fees'}))
   .rejects.toThrow('PLATFORM_RECIPIENT_REQUIRED');
 });

 it('verifies a receipt against the stored policy shape the plan builder accepted',async()=>{
  const config=feeSharingConfigPda(new PublicKey(MINT)).toBase58();
  const plan=await buildUnsignedEconomyPlan(binding,policy,{
   ...state,creator_public_key:config,
   sharing_config:{version:2 as const,status:'active',admin:WALLET,admin_revoked:true,shareholders:[{address:PLATFORM,share_bps:2000},{address:WALLET,share_bps:8000}]},
  },{plan_id:'plan_01',fee_payer:WALLET,action:'distribute_creator_fees'});
  // The compatibility reader defaults an omitted fee_basis/platform_share_bps
  // when building the plan, so the same stored policy must not fail the
  // receipt identity check before the RPC is even consulted.
  const {fee_basis:_basis,platform_share_bps:_share,...storedShape}=policy;
  const rpc={getGenesisHash:async()=>binding.genesis_hash,getSignatureStatus:async()=>null,getFeeTransaction:async()=>null};
  expect(await verifyEconomyFeeReceipt(binding,storedShape as EconomyPolicy,plan,SIG,rpc))
   .toEqual({status:'inconclusive',reason:'SIGNATURE_HISTORY_UNKNOWN'});
 });
});
