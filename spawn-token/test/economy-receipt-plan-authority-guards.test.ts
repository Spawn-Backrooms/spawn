import {describe,expect,it,vi} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {BorshCoder,type Idl} from '@coral-xyz/anchor';
import {PUMP_PROGRAM_ID,PUMP_EVENT_AUTHORITY_PDA,feeSharingConfigPda,bondingCurvePda,pumpIdl} from '@pump-fun/pump-sdk';
import {NATIVE_MINT} from '@solana/spl-token';
import bs58 from 'bs58';
import {buildUnsignedEconomyPlan,createEconomyPolicy,verifyEconomyFeeReceipt} from '../src/index.js';
import {canonicalJson,sha256} from '../src/metadata.js';
import type {EconomyBinding,EconomyChainState,EconomyReceiptRpc,FeeTransactionObservation,UnsignedEconomyPlan} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const SIG=bs58.encode(new Uint8Array(64).fill(21));
const CONFIG=feeSharingConfigPda(new PublicKey(MINT)).toBase58();

const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'launch-sig',launch_slot:42,
};
const policy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:PLATFORM,other_recipients:[{address:WALLET,share_bps:8000}],
 allowed_actions:['propose_fee_setup','propose_fee_claim'],
 max_proposal_lamports:'10000',max_reserved_lamports:'10000',
});
const sharing={
 version:2,status:'active' as const,admin:WALLET,admin_revoked:true,
 shareholders:[{address:PLATFORM,share_bps:2000},{address:WALLET,share_bps:8000}],
};

async function makePlan():Promise<UnsignedEconomyPlan>{
 const state:EconomyChainState={
  ...binding,slot:45,creator_public_key:CONFIG,phase:'bonding_curve',
  holder_rewards:false,cashback:false,mayhem:false,quote_mint:NATIVE_MINT.toBase58(),
  sharing_config:sharing,
 };
 return buildUnsignedEconomyPlan(binding,policy,state,{plan_id:'plan_01',fee_payer:WALLET,action:'distribute_creator_fees'});
}

// A stored body tampered after the fact can carry a self-consistent
// plan_hash; the hash alone must not make it a builder-produced plan.
async function rehashPlan(plan:UnsignedEconomyPlan,patch:Record<string,unknown>):Promise<UnsignedEconomyPlan>{
 const {plan_hash:_old,...unsigned}={...plan,...patch};
 return {...unsigned,plan_hash:await sha256(canonicalJson(unsigned))} as UnsignedEconomyPlan;
}

async function makeTx(plan:UnsignedEconomyPlan):Promise<FeeTransactionObservation>{
 const {BN}=await import('@coral-xyz/anchor');
 const body=new BorshCoder(pumpIdl as Idl).types.encode('DistributeCreatorFeesEvent',{
  timestamp:new BN(1),mint:new PublicKey(MINT),bonding_curve:bondingCurvePda(new PublicKey(MINT)),
  sharing_config:new PublicKey(CONFIG),admin:new PublicKey(WALLET),
  shareholders:sharing.shareholders.map(x=>({address:new PublicKey(x.address),share_bps:x.share_bps})),
  distributed:new BN(100),quote_mint:NATIVE_MINT,
 });
 const discriminator=pumpIdl.events.find(x=>x.name==='DistributeCreatorFeesEvent')!.discriminator;
 const data=Buffer.concat([Buffer.from([228,69,165,46,81,203,154,29]),Buffer.from(discriminator),body]);
 return {
  slot:50,signatures:[SIG],fee_payer:WALLET,meta_err:null,network_fee_lamports:'5000',
  instructions:plan.instructions,
  inner_instructions:[{
   top_level_index:plan.instructions.length-1,program_id:PUMP_PROGRAM_ID.toBase58(),
   accounts:[PUMP_EVENT_AUTHORITY_PDA.toBase58()],data_base64:data.toString('base64'),
  }],
  balances:[
   {address:PLATFORM,pre_lamports:'10000',post_lamports:'10020'},
   {address:WALLET,pre_lamports:'10000',post_lamports:'5080'},
  ],
 };
}

function makeRpc(tx:FeeTransactionObservation){
 const rpc:EconomyReceiptRpc={
  getGenesisHash:vi.fn(async()=>binding.genesis_hash),
  getSignatureStatus:vi.fn(async()=>({confirmation_status:'finalized' as const,err:null,slot:50})),
  getFeeTransaction:vi.fn(async()=>tx),
 };
 return rpc;
}

describe('verifyEconomyFeeReceipt stored plan authority guards',()=>{
 it('still verifies an untouched builder plan',async()=>{
  const plan=await makePlan();
  const result=await verifyEconomyFeeReceipt(binding,policy,plan,SIG,makeRpc(await makeTx(plan)));
  expect(result.status).toBe('finalized');
 });

 it.each([
  {requires_human_review:false},
  {can_sign:true},
  {can_execute:true},
  {irreversible_admin_revocation:true},
  {secret_key:'never-store-this'},
 ])('refuses a rehashed stored plan tampered with %j before any RPC read',async patch=>{
  const plan=await makePlan();
  const tampered=await rehashPlan(plan,patch);
  const rpc=makeRpc(await makeTx(plan));
  const result=await verifyEconomyFeeReceipt(binding,policy,tampered,SIG,rpc);
  expect(result).toEqual({status:'rejected',reason:'PLAN_AUTHORITY_MISMATCH'});
  expect(rpc.getGenesisHash).not.toHaveBeenCalled();
  expect(rpc.getSignatureStatus).not.toHaveBeenCalled();
  expect(rpc.getFeeTransaction).not.toHaveBeenCalled();
 });
});
