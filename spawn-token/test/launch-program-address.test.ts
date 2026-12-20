import {describe,expect,it} from 'vitest';
import {OFFICIAL_PUMP_PROGRAM,TOKEN_PROGRAM,prepareLaunch,validateLaunchInput,validatePreparedLaunch} from '../src/launch.js';
import {input,rpc,clock} from './fixtures.js';

// The wallet must sign and pay and the mint is a fresh account creation
// allocates, so neither can be one of the programs the launch itself
// invokes. Naming the Pump or Token-2022 program in either slot passed
// input validation and only failed later, at simulation or signing.
describe('launch wallet and mint must differ from the invoked programs',()=>{
 it.each([OFFICIAL_PUMP_PROGRAM,TOKEN_PROGRAM])('refuses %s as the mint',program=>{
  expect(()=>validateLaunchInput({...input,mint_address:program})).toThrowError(expect.objectContaining({name:'LaunchError',code:'INVALID_MINT_OR_WALLET'}));
 });
 it.each([OFFICIAL_PUMP_PROGRAM,TOKEN_PROGRAM])('refuses %s as the wallet',program=>{
  expect(()=>validateLaunchInput({...input,wallet_public_key:program})).toThrowError(expect.objectContaining({name:'LaunchError',code:'INVALID_MINT_OR_WALLET'}));
 });
 it('refuses a prepared launch naming a program as its mint before any RPC',async()=>{
  await expect(prepareLaunch({...input,mint_address:OFFICIAL_PUMP_PROGRAM},rpc(),clock)).rejects.toMatchObject({name:'LaunchError',code:'INVALID_MINT_OR_WALLET'});
 });
 it('still prepares and validates the ordinary wallet and mint',async()=>{
  expect(()=>validateLaunchInput(input)).not.toThrow();
  const launch=await prepareLaunch(input,rpc(),clock);
  await expect(validatePreparedLaunch(launch)).resolves.toBeUndefined();
 });
});
