import {describe,expect,it} from 'vitest';
import {createFrontendWalletBridge} from '../src/frontend.js';
// availability() is the UI gate for offering a launch: a wallet whose
// public key renders as nothing, or whose supported-networks list names
// no visible network, can never match a prepared launch, so it must not
// report available. trim() alone left zero-width format characters, lone
// combining marks and blank fillers standing as a "key", and any
// non-empty array (even [123]) counted as supported networks.
const bridge=(wallet:unknown)=>createFrontendWalletBridge({
 wallet,rpc:{},resolveMintSigner:async()=>{throw new Error('unused');},
 confirmReview:async()=>false,recordSigned:async()=>{},submitSigned:async()=>'',
} as never);
const signTransaction=async(tx:unknown)=>tx;
describe('frontend wallet availability needs visible identity',()=>{
 it.each(['\u200b','\u2060\ufeff','\u200d','\u0301','\u20d0','\u2800','\u3164','   ',''])(
  'reports unavailable for blank-rendering public key %j',public_key=>{
   expect(bridge({public_key,supported_networks:['devnet'],signTransaction}).availability().available).toBe(false);
  });
 it.each([[123],[null],[{}],['\u200b'],['\u0301'],[''],[undefined]])(
  'reports unavailable when no supported network is visible text %j',supported_networks=>{
   expect(bridge({public_key:'11111111111111111111111111111111',supported_networks,signTransaction}).availability().available).toBe(false);
  });
 it('still reports available for a visible key and network',()=>{
  expect(bridge({public_key:'11111111111111111111111111111111',supported_networks:['devnet'],signTransaction}).availability()).toEqual({available:true});
  expect(bridge({public_key:'11111111111111111111111111111111',supported_networks:[123,'devnet'],signTransaction}).availability()).toEqual({available:true});
 });
});
