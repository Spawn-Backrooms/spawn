import {describe,expect,it} from 'vitest';
import {PublicKey} from '@solana/web3.js';
import {createEconomyLedger,createEconomyPolicy,economyTreasuryReport,reconcileEconomyFee} from '../src/economy-policy.js';
import type {EconomyBinding,EconomyLedger,FinalizedFeeReceipt} from '../src/economy/types.js';
import {MINT,WALLET} from './fixtures.js';

// verifyEconomyFeeReceipt records platform_received_lamports as the balance
// credit of the policy's 2000bps platform shareholder in a distribution
// whose shareholders it binds to exactly the policy recipients, so that
// credit can never exceed 2000bps of source_distributed_lamports by more
// than its own sub-lamport rounding. The ledger admitted receipts claiming
// a larger platform amount whenever the totals added up, and the treasury
// report then showed a fabricated platform overpayment. The platform share
// is 2000bps under every policy version, so the bound also holds for a
// receipt admitted under an earlier version; a smaller platform amount
// (fee-payer rent the credit does not add back) stays admissible.
const PLATFORM=new PublicKey(new Uint8Array(32).fill(13)).toBase58();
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
  mint_address:binding.mint_address,transaction_signature:'sig-r1',slot:50,event_index:0,status:'finalized',
  source:'pump_shared_creator_distribution',fee_basis:'creator_fees_received',
  eligible_received_lamports:'10000',platform_received_lamports:'2000',source_distributed_lamports:'10000',
  source_dust_lamports:'0',policy_version:1,
  ...overrides,
 };
}
describe('economy ledger platform share producibility',()=>{
 it('refuses a new receipt whose platform amount exceeds its 2000bps share of the distribution',()=>{
  const ledger=createEconomyLedger(binding,policy);
  expect(()=>reconcileEconomyFee(ledger,fee({platform_received_lamports:'9000'}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
  expect(()=>reconcileEconomyFee(ledger,fee({eligible_received_lamports:'100',platform_received_lamports:'21',source_distributed_lamports:'100'}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
  expect(()=>reconcileEconomyFee(ledger,fee({eligible_received_lamports:'50',platform_received_lamports:'50',source_distributed_lamports:'100',source_dust_lamports:'50'}))).toThrow('INCONSISTENT_FEE_AMOUNTS');
 });
 it('still admits producible platform amounts at and below the share',()=>{
  const ledger=createEconomyLedger(binding,policy);
  expect(reconcileEconomyFee(ledger,fee()).receipts).toHaveLength(1);
  // Floor rounding: 1 of 7 distributed is the 2000bps share rounded down.
  expect(reconcileEconomyFee(ledger,fee({eligible_received_lamports:'7',platform_received_lamports:'1',source_distributed_lamports:'7'})).receipts).toHaveLength(1);
  // Ceil rounding of the share itself stays admissible: ceil(7*2000/10000)=2, ceil(3*2000/10000)=1.
  expect(reconcileEconomyFee(ledger,fee({eligible_received_lamports:'7',platform_received_lamports:'2',source_distributed_lamports:'7'})).receipts).toHaveLength(1);
  expect(reconcileEconomyFee(ledger,fee({eligible_received_lamports:'3',platform_received_lamports:'1',source_distributed_lamports:'3'})).receipts).toHaveLength(1);
  // Under-credit (platform wallet funded rent the credit does not add back) and zero stay admissible.
  expect(reconcileEconomyFee(ledger,fee({eligible_received_lamports:'95',platform_received_lamports:'15',source_distributed_lamports:'100',source_dust_lamports:'5'})).receipts).toHaveLength(1);
  expect(reconcileEconomyFee(ledger,fee({platform_received_lamports:'0'})).receipts).toHaveLength(1);
 });
 it('refuses a stored receipt above the share instead of reporting a fabricated overpayment',()=>{
  const ledger={binding,policy,receipts:[fee({platform_received_lamports:'9000'})]} as unknown as EconomyLedger;
  expect(()=>economyTreasuryReport(ledger,[])).toThrow('INVALID_ECONOMY_LEDGER');
  const admitted=reconcileEconomyFee(createEconomyLedger(binding,policy),fee());
  expect(economyTreasuryReport(admitted,[])).toMatchObject({receipt_count:1,platform_received_lamports:'2000',platform_overpaid_lamports:'0',platform_outstanding_lamports:'0',remaining_received_lamports:'8000'});
 });
 it('holds the bound for a receipt admitted under an earlier policy version, since the share is 2000bps in every version',()=>{
  const rotated={...JSON.parse(JSON.stringify(createEconomyLedger(binding,policy))),policy:{...policy,version:2}} as EconomyLedger;
  const forged={...rotated,receipts:[fee({platform_received_lamports:'9000'})]} as unknown as EconomyLedger;
  expect(()=>economyTreasuryReport(forged,[])).toThrow('INVALID_ECONOMY_LEDGER');
  const genuine={...rotated,receipts:[fee()]} as unknown as EconomyLedger;
  expect(economyTreasuryReport(genuine,[])).toMatchObject({receipt_count:1,platform_received_lamports:'2000'});
  expect(reconcileEconomyFee(genuine,fee()).receipts).toHaveLength(1);
 });
});
