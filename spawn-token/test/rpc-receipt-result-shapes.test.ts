import {describe,expect,it} from 'vitest';
import {PublicKey,type Connection} from '@solana/web3.js';
import {runInNewContext} from 'node:vm';
import {createSolanaRpcAdapters} from '../src/rpc.js';

// The receipt adapter validates the shape of every other RPC result it
// returns (program account, blockhash, fee, simulation, status, transaction
// message). Three results slipped through unvalidated, so an incoherent RPC
// answer was handed to the receipt verifier as if it were chain evidence.
const adapters=(connection:Record<string,unknown>)=>createSolanaRpcAdapters(connection as unknown as Connection);
const info={lamports:1,data:Buffer.alloc(0),owner:PublicKey.default,executable:false,rentEpoch:0};

describe('receipt RPC adapter refuses incoherent result shapes',()=>{
 it('refuses more signature statuses than the one signature asked for',async()=>{
  const {receipt}=adapters({getSignatureStatuses:async()=>({value:[
   {err:null,confirmationStatus:'finalized',slot:10},
   {err:{InstructionError:[0,'failed']},confirmationStatus:'processed',slot:11},
  ]})});
  await expect(receipt.getSignatureStatus('sig')).rejects.toMatchObject({code:'INVALID_SIGNATURE_STATUS'});
 });
 it('refuses a transaction whose signature list repeats a signature',async()=>{
  const {receipt}=adapters({getTransaction:async()=>({slot:5,meta:{err:null},
   transaction:{signatures:['sigA','sigA'],message:{serialize:()=>new Uint8Array([1,2,3])}}})});
  await expect(receipt.getTransaction('sigA')).rejects.toMatchObject({code:'INVALID_TRANSACTION_SIGNATURES'});
 });
 it.each([
  ['an array',['not','an','account']],
  ['a string','account'],
  ['a number',42],
  ['missing executable',{lamports:1,data:Buffer.alloc(0),owner:PublicKey.default}],
  ['negative lamports',{...info,lamports:-1}],
  ['fractional lamports',{...info,lamports:1.5}],
  ['a string owner',{...info,owner:PublicKey.default.toBase58()}],
  ['string data',{...info,data:'aGVsbG8='}],
 ])('refuses an account value that is %s',async(_name,value)=>{
  const {receipt}=adapters({getAccountInfoAndContext:async()=>({context:{slot:9},value})});
  await expect(receipt.getAccount(PublicKey.default.toBase58(),0)).rejects.toMatchObject({code:'INVALID_ACCOUNT_INFO'});
 });
 it('returns an account whose data bytes come from another realm',async()=>{
  const ForeignUint8Array=runInNewContext('Uint8Array') as typeof Uint8Array;
  const foreign={...info,data:new ForeignUint8Array([1,2,3])};
  expect(foreign.data instanceof Uint8Array).toBe(false);
  const {receipt}=adapters({getAccountInfoAndContext:async()=>({context:{slot:9},value:foreign})});
  await expect(receipt.getAccount(PublicKey.default.toBase58(),0)).resolves.toBe(foreign);
 });
 it('still returns a well-formed account and a missing account',async()=>{
  const present=adapters({getAccountInfoAndContext:async()=>({context:{slot:9},value:info})});
  await expect(present.receipt.getAccount(PublicKey.default.toBase58(),0)).resolves.toBe(info);
  const missing=adapters({getAccountInfoAndContext:async()=>({context:{slot:9},value:null})});
  await expect(missing.receipt.getAccount(PublicKey.default.toBase58(),0)).resolves.toBeNull();
 });
});
