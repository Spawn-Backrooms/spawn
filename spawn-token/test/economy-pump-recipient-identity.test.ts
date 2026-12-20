import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {feeSharingConfigPda} from '@pump-fun/pump-sdk';
import {NATIVE_MINT} from '@solana/spl-token';
import * as token from '../src/index.js';
import {WALLET,MINT} from './fixtures.js';
const api=token as unknown as Record<string,(...args:any[])=>any>;
const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const config=feeSharingConfigPda(new PublicKey(MINT)).toBase58();
const b={economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,launch_signature:'launch-sig',launch_slot:42};
const policy=(platform:string,other:string)=>api.createEconomyPolicy!({economy_id:b.economy_id,owner_id:b.owner_id,version:1,fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',platform_recipient:platform,other_recipients:[{address:other,share_bps:8000}],allowed_actions:['propose_fee_setup','propose_fee_claim'],max_proposal_lamports:'10000',max_reserved_lamports:'10000'});
const state=(overrides:Record<string,unknown>={})=>({...b,slot:45,creator_public_key:WALLET,phase:'bonding_curve',holder_rewards:false,cashback:false,mayhem:false,quote_mint:NATIVE_MINT.toBase58(),sharing_config:null,...overrides});
const req={plan_id:'plan_01',fee_payer:WALLET,action:'setup_fee_sharing'};
describe('fee recipients cannot be the mint or its sharing config',()=>{
 it('refuses the mint as platform recipient',async()=>{
  await expect(api.buildUnsignedEconomyPlan!(b,policy(MINT,WALLET),state(),req)).rejects.toThrow('RECIPIENT_IS_MINT_OR_SHARING_CONFIG');
 });
 it('refuses the sharing config as another recipient',async()=>{
  await expect(api.buildUnsignedEconomyPlan!(b,policy(PLATFORM,config),state(),req)).rejects.toThrow('RECIPIENT_IS_MINT_OR_SHARING_CONFIG');
 });
 it('refuses the mint on the distribute path too',async()=>{
  const sharing={version:2,status:'active',admin:WALLET,admin_revoked:true,shareholders:[{address:MINT,share_bps:2000},{address:WALLET,share_bps:8000}]};
  await expect(api.buildUnsignedEconomyPlan!(b,policy(MINT,WALLET),state({creator_public_key:config,sharing_config:sharing}),{...req,action:'distribute_creator_fees'})).rejects.toThrow('RECIPIENT_IS_MINT_OR_SHARING_CONFIG');
 });
 it('still builds for ordinary recipients',async()=>{
  const plan=await api.buildUnsignedEconomyPlan!(b,policy(PLATFORM,WALLET),state(),req);
  expect(plan.recipient_shares).toEqual([{address:PLATFORM,share_bps:2000},{address:WALLET,share_bps:8000}]);
 });
});
