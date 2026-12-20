import {describe,expect,it} from 'vitest';
import {Keypair} from '@solana/web3.js';
import {createFrontendWalletBridge,type BackendLaunchEnvelope,type FrontendWalletOptions} from '../src/frontend.js';
import {prepareLaunch} from '../src/launch.js';
import {input,rpc,clock,now} from './fixtures.js';
// Explicitly public synthetic fixture vectors. No user wallet/mint/network involved.
const wallet=Keypair.fromSeed(new Uint8Array(32).fill(17)),mint=Keypair.fromSeed(new Uint8Array(32).fill(19));
const setup=async()=>{
 const launch=await prepareLaunch({...input,wallet_public_key:wallet.publicKey.toBase58(),mint_address:mint.publicKey.toBase58()},rpc(),clock);
 const events:string[]=[];
 let browserMs=Date.parse(now);
 const browserClock={now:()=>new Date(browserMs)};
 const envelope:BackendLaunchEnvelope={intent_id:launch.intent_id,agent_id:launch.agent_id,agent_version:launch.agent_version,state:'awaiting_wallet',expected_wallet_public_key:launch.wallet_public_key,network:launch.network,parameters_hash:launch.parameters_hash,prepared_launch:launch};
 const options:FrontendWalletOptions={wallet:{public_key:launch.wallet_public_key,supported_networks:['devnet'],signTransaction:async tx=>{events.push('wallet');tx.partialSign(wallet);return tx;}},rpc:rpc(),clock:browserClock,
  resolveMintSigner:async()=>({public_key:launch.mint_address,partialSign:async tx=>{events.push('mint');tx.partialSign(mint);return tx;}}),
  confirmReview:async()=>{events.push('review');return true;},recordSigned:async()=>{events.push('record');},submitSigned:async submission=>{events.push('submit');return submission.signature;}};
 return {envelope,events,options,advance:(ms:number)=>{browserMs+=ms;}};
};
describe('frontend reviewAndSubmit keeps the intent when the wallet bridge fails before signing',()=>{
 it('still submits after a stale-fee freshness check inside the wallet bridge',async()=>{
  const f=await setup();
  let fees=0;
  const baseRpc=f.options.rpc;
  f.options.rpc={...baseRpc,getFeeForMessage:async message=>{
   fees+=1;
   // The first freshness read sees a moved fee; by the retry it matches
   // the quote again. Nothing was signed on the refused attempt.
   if(fees===1)return '9999';
   return baseRpc.getFeeForMessage(message);
  }};
  const bridge=createFrontendWalletBridge(f.options);
  await expect(bridge.reviewAndSubmit(f.envelope)).rejects.toMatchObject({code:'STALE_QUOTE_NETWORK_FEE'});
  expect(f.events).toEqual(['review']);
  const result=await bridge.reviewAndSubmit(f.envelope);
  expect(result.outcome).toBe('submitted');
  expect(f.events).toEqual(['review','review','mint','wallet','record','submit']);
 });
 it('still refuses a second launch after the wallet refuses to sign',async()=>{
  const f=await setup();
  f.options.wallet={...f.options.wallet,signTransaction:async()=>{f.events.push('wallet');throw new Error('user rejected');}};
  const bridge=createFrontendWalletBridge(f.options);
  await expect(bridge.reviewAndSubmit(f.envelope)).rejects.toThrow('user rejected');
  // A refusal inside signTransaction stays fenced, unlike the
  // pre-signing failures above.
  await expect(bridge.reviewAndSubmit(f.envelope)).rejects.toMatchObject({code:'LAUNCH_ALREADY_ATTEMPTED'});
  expect(f.events).toEqual(['review','mint','wallet']);
 });
});
