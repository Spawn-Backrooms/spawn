import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {NATIVE_MINT} from '@solana/spl-token';
import {buildUnsignedEconomyPlan,createEconomyPolicy} from '../src/index.js';
import type {EconomyBinding,EconomyChainState} from '../src/economy/types.js';
import {WALLET,MINT} from './fixtures.js';

const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'launch-sig',launch_slot:42,
};
const policy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,fee_basis:'creator_fees_received',
 basis_confirmed:true,approval_status:'owner_approved',platform_recipient:PLATFORM,
 other_recipients:[{address:WALLET,share_bps:8000}],allowed_actions:['propose_fee_setup','propose_fee_claim'],
 max_proposal_lamports:'10000',max_reserved_lamports:'10000',
});
const state:EconomyChainState={
 network:binding.network,genesis_hash:binding.genesis_hash,slot:45,mint_address:binding.mint_address,
 creator_public_key:WALLET,phase:'bonding_curve',holder_rewards:false,cashback:false,mayhem:false,
 quote_mint:NATIVE_MINT.toBase58(),sharing_config:null,
};
const plan=(plan_id:string)=>buildUnsignedEconomyPlan(binding,policy,state,{plan_id,fee_payer:WALLET,action:'setup_fee_sharing'});

describe('buildUnsignedEconomyPlan plan_id must render as something',()=>{
 // Combining marks, a joiner and a blank filler have no base character to
 // render on: each passes validateText yet displays as a blank plan id in
 // human review, and distinct values collapse to the same visible id.
 it.each(['\u0301','\u0301\u20d0','\u200d','\u2800'])('refuses a blank-rendering plan_id %j',async(plan_id)=>{
  await expect(plan(plan_id)).rejects.toMatchObject({name:'LaunchError',code:'INVALID_PLAN_ID'});
 });

 it('still accepts a visible plan_id, marks on a base letter included',async()=>{
  await expect(plan('plan_01')).resolves.toMatchObject({plan_id:'plan_01'});
  await expect(plan('cafe\u0301-plan')).resolves.toMatchObject({plan_id:'cafe\u0301-plan'});
 });
});
