import { describe,expect,it,vi } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import { prepareLaunch,validateLaunchInput,validatePreparedLaunch } from '../src/launch.js';
import type { LaunchInput,PreparedLaunch } from '../src/types.js';
import { input,rpc,clock } from './fixtures.js';

describe('launch public keys are refused by length before base58 decoding',()=>{
 it('refuses an overlong wallet before any RPC read',async()=>{
  // bs58 decoding is quadratic in input length; a 32-byte public key is
  // at most 44 base58 characters, so anything longer is refused by
  // length, not decoded first.
  const getGenesisHash=vi.fn(async()=>input.expected_genesis_hash);
  await expect(prepareLaunch({...input,wallet_public_key:'z'.repeat(20_000)} as LaunchInput,rpc({getGenesisHash}),clock)).rejects.toMatchObject({name:'LaunchError',code:'INVALID_MINT_OR_WALLET'});
  expect(getGenesisHash).not.toHaveBeenCalled();
 });

 it('refuses an overlong mint',()=>{
  expect(()=>validateLaunchInput({...input,mint_address:'z'.repeat(20_000)} as LaunchInput)).toThrow('INVALID_MINT_OR_WALLET');
 });

 it('refuses a 45-character wallet, one past the 32-byte maximum',()=>{
  expect(()=>validateLaunchInput({...input,wallet_public_key:'z'.repeat(45)} as LaunchInput)).toThrow('INVALID_MINT_OR_WALLET');
 });

 it('refuses an overlong blockhash from the RPC',async()=>{
  await expect(prepareLaunch(input,rpc({getLatestBlockhash:async()=>({blockhash:'z'.repeat(20_000),last_valid_block_height:100})}),clock)).rejects.toMatchObject({name:'LaunchError',code:'INVALID_BLOCKHASH'});
 });

 it('refuses an overlong stored blockhash',async()=>{
  const launch=await prepareLaunch(input,rpc(),clock);
  await expect(validatePreparedLaunch({...launch,blockhash:'z'.repeat(20_000)} as PreparedLaunch)).rejects.toMatchObject({name:'LaunchError',code:'INVALID_BLOCKHASH'});
 });

 it('still accepts a canonical 44-character public key',()=>{
  const wallet=new PublicKey(Buffer.alloc(32,0xff)).toBase58();
  expect(wallet).toHaveLength(44);
  expect(()=>validateLaunchInput({...input,wallet_public_key:wallet} as LaunchInput)).not.toThrow();
 });

 it('still refuses the all-zero default public key',()=>{
  expect(()=>validateLaunchInput({...input,wallet_public_key:PublicKey.default.toBase58()} as LaunchInput)).toThrow('INVALID_MINT_OR_WALLET');
 });

 it('still prepares and validates an ordinary launch',async()=>{
  const launch=await prepareLaunch(input,rpc(),clock);
  await expect(validatePreparedLaunch(launch)).resolves.toBeUndefined();
 });
});
