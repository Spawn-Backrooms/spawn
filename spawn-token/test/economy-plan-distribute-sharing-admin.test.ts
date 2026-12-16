import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {feeSharingConfigPda} from '@pump-fun/pump-sdk';
import {NATIVE_MINT} from '@solana/spl-token';
import {buildUnsignedEconomyPlan,createEconomyPolicy} from '../src/index.js';
import type {EconomyBinding,EconomyChainState} from '../src/economy/types.js';
import {WALLET,MINT} from './fixtures.js';

const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const config=feeSharingConfigPda(new PublicKey(MINT)).toBase58();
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
// Shareholders already match the policy, so only the admin fields decide.
const observed={version:2,status:'active' as const,admin:WALLET,admin_revoked:true,shareholders:[{address:PLATFORM,share_bps:2000},{address:WALLET,share_bps:8000}]};
const state=(sharing_config:unknown):EconomyChainState=>({
 network:binding.network,genesis_hash:binding.genesis_hash,slot:45,mint_address:binding.mint_address,
 creator_public_key:config,phase:'bonding_curve',holder_rewards:false,cashback:false,mayhem:false,
 quote_mint:NATIVE_MINT.toBase58(),sharing_config:sharing_config as EconomyChainState['sharing_config'],
});
const distribute=(sharing_config:unknown)=>buildUnsignedEconomyPlan(binding,policy,state(sharing_config),{plan_id:'plan_01',fee_payer:WALLET,action:'distribute_creator_fees'});
const {admin:_admin,...withoutAdmin}=observed;
const {admin_revoked:_adminRevoked,...withoutAdminRevoked}=observed;

describe('distribute_creator_fees reads the observed sharing config admin as it is',()=>{
 it.each([
  ['without an admin',withoutAdmin,'INVALID_PUBLIC_KEY'],
  ['with a null admin',{...observed,admin:null},'INVALID_PUBLIC_KEY'],
  ['with a non-key admin',{...observed,admin:'not-a-pubkey'},'INVALID_PUBLIC_KEY'],
  ['with a zero admin that is not revoked',{...observed,admin:PublicKey.default.toBase58(),admin_revoked:false},'INVALID_PUBLIC_KEY'],
  ['without admin_revoked',withoutAdminRevoked,'INVALID_SHARING_CONFIG'],
  ['with a non-boolean admin_revoked',{...observed,admin_revoked:'yes'},'INVALID_SHARING_CONFIG'],
 ])('refuses a sharing config %s instead of planning the distribution',async(_name,sharing,code)=>{
  await expect(distribute(sharing)).rejects.toMatchObject({name:'LaunchError',code});
 });

 it('still plans for resolver-producible admin observations',async()=>{
  for(const sharing of [
   observed,
   {...observed,admin_revoked:false},
   // The state resolver preserves a canonical zero admin only when revoked.
   {...observed,admin:PublicKey.default.toBase58()},
  ]){
   const plan=await distribute(sharing);
   expect(plan.action).toBe('distribute_creator_fees');
   expect(plan.instructions).toHaveLength(1);
  }
 });
});
