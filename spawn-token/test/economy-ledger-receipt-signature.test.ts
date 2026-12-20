import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import bs58 from 'bs58';
import {createEconomyLedger,createEconomyPolicy,economyTreasuryReport,reconcileEconomyFee} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyLedger,FinalizedFeeReceipt} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// verifyEconomyFeeReceipt records a receipt only for a signature its
// assertValidSignature accepted (64 base58 bytes, non-zero) and amounts from
// a u64 distribution event. The ledger counted any stored or candidate
// receipt whose signature merely passed validateText — a blank-rendering
// string, a label like 'sig-r1', the zero signature — and amounts past the
// u64 lamport maximum, so a forged receipt could double-count one
// distribution or invent lamports in the treasury report.
const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const SIG=bs58.encode(new Uint8Array(64).fill(21));
const SIG63=bs58.encode(new Uint8Array(63).fill(21));
const ZERO_SIGNATURE=bs58.encode(new Uint8Array(64));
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
function fee(overrides:Partial<FinalizedFeeReceipt>={}):FinalizedFeeReceipt{
 return {
  receipt_id:'r1',economy_id:binding.economy_id,network:binding.network,genesis_hash:binding.genesis_hash,
  mint_address:binding.mint_address,transaction_signature:SIG,slot:50,event_index:0,status:'finalized',
  source:'pump_shared_creator_distribution',fee_basis:'creator_fees_received',
  eligible_received_lamports:'100',platform_received_lamports:'20',source_distributed_lamports:'100',
  source_dust_lamports:'0',policy_version:1,...overrides,
 };
}
const emptyLedger=()=>createEconomyLedger(binding,policy);

describe('a fee receipt the verifier could not have produced is not counted',()=>{
 it.each([
  ['a blank-rendering U+200D signature','\u200d'],
  ['a blank-rendering combining-mark signature','\u0301'],
  ['a label signature that is not base58','sig-r1'],
  ['the zero signature',ZERO_SIGNATURE],
  ['a 63-byte signature',SIG63],
  ['an overlong signature','z'.repeat(129)],
 ])('refuses a candidate receipt with %s',(_name,transaction_signature)=>{
  expect(()=>reconcileEconomyFee(emptyLedger(),fee({transaction_signature}))).toThrow('INVALID_RECEIPT_SIGNATURE');
 });

 it('refuses a stored ledger whose receipt signature is forged instead of counting it',()=>{
  const ledger={binding,policy,receipts:[fee({transaction_signature:'\u200d'})]} as unknown as EconomyLedger;
  expect(()=>economyTreasuryReport(ledger,[])).toThrow('INVALID_ECONOMY_LEDGER');
  expect(()=>reconcileEconomyFee(ledger,fee({receipt_id:'r2',transaction_signature:bs58.encode(new Uint8Array(64).fill(22)),event_index:1}))).toThrow('INVALID_ECONOMY_LEDGER');
 });

 it('does not double-count one distribution under a forged second signature',()=>{
  const ledger=reconcileEconomyFee(emptyLedger(),fee());
  expect(()=>reconcileEconomyFee(ledger,fee({receipt_id:'r2',transaction_signature:'sig-r2',event_index:1}))).toThrow('INVALID_RECEIPT_SIGNATURE');
  expect(economyTreasuryReport(ledger,[])).toMatchObject({receipt_count:1,eligible_received_lamports:'100',platform_entitlement_lamports:'20'});
 });

 it('refuses amounts past the u64 lamport maximum however consistent',()=>{
  const overU64={eligible_received_lamports:'18446744073709551616',platform_received_lamports:'0',source_distributed_lamports:'18446744073709551616'} as const;
  expect(()=>reconcileEconomyFee(emptyLedger(),fee(overU64))).toThrow('INCONSISTENT_FEE_AMOUNTS');
  const ledger={binding,policy,receipts:[fee(overU64)]} as unknown as EconomyLedger;
  expect(()=>economyTreasuryReport(ledger,[])).toThrow('INVALID_ECONOMY_LEDGER');
 });

 it('still admits and replays a writer-shaped receipt, including u64-max amounts',()=>{
  const ledger=reconcileEconomyFee(emptyLedger(),fee());
  expect(reconcileEconomyFee(ledger,fee()).receipts).toHaveLength(1);
  const maxed=fee({eligible_received_lamports:'18446744073709551615',platform_received_lamports:'0',source_distributed_lamports:'18446744073709551615'});
  expect(reconcileEconomyFee(emptyLedger(),maxed).receipts).toHaveLength(1);
 });
});
