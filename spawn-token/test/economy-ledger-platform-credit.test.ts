import {describe,expect,it} from 'vitest';
import bs58 from 'bs58';
import {PublicKey} from '@solana/web3.js';
import {createEconomyLedger,createEconomyPolicy,economyTreasuryReport,reconcileEconomyFee} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyLedger,FinalizedFeeReceipt} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// verifyEconomyFeeReceipt counts a platform credit only for the policy's
// platform recipient, so a receipt claiming platform lamports under a
// policy naming no platform recipient is not one the verifier produced.
// The ledger admitted and counted such receipts, crediting lamports to a
// recipient that does not exist. A zero platform amount under a
// recipient-less policy stays admissible, as the pre-#101 legacy ledgers
// require, and a stored receipt admitted under an earlier policy version
// is not judged against the policy now in force.
const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
const binding:EconomyBinding={
 economy_id:'economy_01',agent_id:'agent_01',owner_id:'owner_01',launch_intent_id:'launch_01',
 network:'devnet',genesis_hash:'FAKE_GENESIS_DEVNET',mint_address:MINT,creator_public_key:WALLET,
 launch_signature:'launch-sig',launch_slot:42,
};
const recipientlessPolicy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:null,other_recipients:[{address:WALLET,share_bps:8000}],
 allowed_actions:['report'],max_proposal_lamports:'0',max_reserved_lamports:'0',
});
const fullPolicy=createEconomyPolicy({
 economy_id:binding.economy_id,owner_id:binding.owner_id,version:1,
 fee_basis:'creator_fees_received',basis_confirmed:true,approval_status:'owner_approved',
 platform_recipient:PLATFORM,other_recipients:[{address:WALLET,share_bps:8000}],
 allowed_actions:['report','propose_fee_claim'],max_proposal_lamports:'100',max_reserved_lamports:'200',
});
function fee(overrides:Partial<FinalizedFeeReceipt>={}):FinalizedFeeReceipt{
 return {
  receipt_id:'r1',economy_id:binding.economy_id,network:binding.network,genesis_hash:binding.genesis_hash,
  mint_address:binding.mint_address,transaction_signature:bs58.encode(new Uint8Array(64).fill(31)),slot:50,event_index:0,status:'finalized',
  source:'pump_shared_creator_distribution',fee_basis:'creator_fees_received',
  eligible_received_lamports:'100',platform_received_lamports:'20',source_distributed_lamports:'100',
  source_dust_lamports:'0',policy_version:1,
  ...overrides,
 };
}
describe('economy ledger platform credit producibility',()=>{
 it('refuses a new receipt claiming a platform credit under a recipient-less policy',()=>{
  const ledger=createEconomyLedger(binding,recipientlessPolicy);
  expect(()=>reconcileEconomyFee(ledger,fee())).toThrow('INCONSISTENT_FEE_AMOUNTS');
  expect(()=>reconcileEconomyFee(ledger,fee({platform_received_lamports:'1'}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
 });
 it('still admits a zero platform amount under a recipient-less policy',()=>{
  const ledger=createEconomyLedger(binding,recipientlessPolicy);
  const next=reconcileEconomyFee(ledger,fee({platform_received_lamports:'0'}));
  expect(next.receipts).toHaveLength(1);
  expect(economyTreasuryReport(next,[])).toMatchObject({receipt_count:1,platform_received_lamports:'0',platform_outstanding_lamports:'20'});
 });
 it('still admits a platform credit under a policy naming the platform recipient',()=>{
  const ledger=createEconomyLedger(binding,fullPolicy);
  expect(reconcileEconomyFee(ledger,fee()).receipts).toHaveLength(1);
 });
 it('refuses a stored receipt claiming a platform credit under its own recipient-less policy version',()=>{
  const ledger={binding,policy:recipientlessPolicy,receipts:[fee()]} as unknown as EconomyLedger;
  expect(()=>economyTreasuryReport(ledger,[])).toThrow('INVALID_ECONOMY_LEDGER');
  expect(()=>reconcileEconomyFee(ledger,fee({receipt_id:'r2',transaction_signature:bs58.encode(new Uint8Array(64).fill(32)),event_index:1,platform_received_lamports:'0'}))).toThrow('INVALID_ECONOMY_LEDGER');
 });
 it('does not judge a stored receipt against a later recipient-less policy version',()=>{
  const ledger=reconcileEconomyFee(createEconomyLedger(binding,fullPolicy),fee());
  const rotated={...JSON.parse(JSON.stringify(ledger)),policy:{...recipientlessPolicy,version:2}} as EconomyLedger;
  expect(economyTreasuryReport(rotated,[])).toMatchObject({receipt_count:1,platform_received_lamports:'20'});
  expect(reconcileEconomyFee(rotated,fee()).receipts).toHaveLength(1);
  expect(()=>reconcileEconomyFee(rotated,fee({receipt_id:'r2',transaction_signature:bs58.encode(new Uint8Array(64).fill(32)),event_index:1,policy_version:2}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
 });

 it.each(['',false,0])('still reads a stored ledger whose pre-#101 policy stored a falsy platform_recipient %j', (value)=>{
  // Ledgers written before #101 stored ''/false/0 for "no recipient" and
  // their writer admitted the platform credit below; re-judging that
  // receipt against the recipient-less rule would make the ledger
  // unreadable. A new receipt claiming a platform credit is still refused.
  const ledger={binding,policy:{...recipientlessPolicy,platform_recipient:value},receipts:[fee()]} as unknown as EconomyLedger;
  expect(economyTreasuryReport(ledger,[])).toMatchObject({receipt_count:1,platform_received_lamports:'20'});
  expect(()=>reconcileEconomyFee(ledger,fee({receipt_id:'r2',transaction_signature:bs58.encode(new Uint8Array(64).fill(32)),event_index:1}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
  const extended=reconcileEconomyFee(ledger,fee({receipt_id:'r2',transaction_signature:bs58.encode(new Uint8Array(64).fill(32)),event_index:1,platform_received_lamports:'0'}));
  expect(extended.receipts).toHaveLength(2);
  expect(extended.policy.platform_recipient).toBe(value);
 });
});
