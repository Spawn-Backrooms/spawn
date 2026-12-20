import {PublicKey,type TransactionInstruction} from '@solana/web3.js';
import {NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {PUMP_SDK,feeSharingConfigPda,bondingCurvePda,canonicalPumpPoolPda,type SharingConfig} from '@pump-fun/pump-sdk';
import {canonicalJson,cloneStructured,requireCondition,requirePlainName,requireVisibleText,sha256,validateText} from '../metadata.js';
import {normalizeStoredEconomyPolicy,frozen,onlyFields,policyBlockReason,publicKey,snapshotOwnEnumerableObject,validateRecipients} from './policy.js';
import {validateBinding} from './ledger.js';
import type {EconomyBinding,EconomyPolicy,EconomyChainState,InstructionDto,UnsignedEconomyPlan,FeeRecipient} from './types.js';
export function instructionDto(instruction:TransactionInstruction):InstructionDto{return {program_id:instruction.programId.toBase58(),accounts:instruction.keys.map(key=>({public_key:key.pubkey.toBase58(),is_signer:key.isSigner,is_writable:key.isWritable})),data_base64:instruction.data.toString('base64')};}
/** Solana message privileges are the union across all occurrences of an account, including the fee payer. */
function messageInstructionDtos(instructions:readonly TransactionInstruction[],feePayer:string):InstructionDto[]{
 const privileges=new Map<string,{is_signer:boolean;is_writable:boolean}>([[feePayer,{is_signer:true,is_writable:true}]]);
 for(const instruction of instructions)for(const key of instruction.keys){const address=key.pubkey.toBase58(),previous=privileges.get(address);privileges.set(address,{is_signer:key.isSigner||previous?.is_signer===true,is_writable:key.isWritable||previous?.is_writable===true});}
 return instructions.map(instruction=>{const dto=instructionDto(instruction);return {...dto,accounts:dto.accounts.map(account=>({...account,...privileges.get(account.public_key)!}))};});
}
export function policyRecipients(policy:EconomyPolicy):readonly FeeRecipient[]{
 const snapshot=snapshotOwnEnumerableObject(policy,'INVALID_ECONOMY_POLICY');
 requireCondition(snapshot.platform_share_bps===2000,'INVALID_PLATFORM_SHARE');
 requireCondition(snapshot.platform_recipient!==null,'PLATFORM_RECIPIENT_REQUIRED');
 requireCondition(Array.isArray(snapshot.other_recipients),'INVALID_RECIPIENTS');
 const recipients=[{address:snapshot.platform_recipient,share_bps:snapshot.platform_share_bps},...snapshot.other_recipients];validateRecipients(recipients,10000);return recipients;
}
/** Allocation identity is address -> share_bps; list order is not. A sharing
 * config created outside SPAWN can hold the policy allocation in another
 * order, and once its admin is revoked setup can never rewrite it into
 * policy order, so an order-sensitive comparison would refuse distribution
 * forever. Self-guarding: a list repeating one address and omitting another
 * is never the same allocation, so callers need not validate uniqueness
 * first (the receipt fee-event and plan comparisons do not). */
export function sameRecipientAllocations(left:readonly FeeRecipient[],right:readonly FeeRecipient[]):boolean{
 if(left.length!==right.length)return false;
 const wellFormed=(recipient:FeeRecipient)=>recipient!==null&&typeof recipient==='object'&&typeof recipient.address==='string'&&typeof recipient.share_bps==='number';
 if(!left.every(wellFormed)||!right.every(wellFormed))return false;
 if(new Set(left.map(recipient=>recipient.address)).size!==left.length)return false;
 if(new Set(right.map(recipient=>recipient.address)).size!==right.length)return false;
 const shares=new Map(right.map(recipient=>[recipient.address,recipient.share_bps]));
 return left.every(recipient=>shares.get(recipient.address)===recipient.share_bps);
}
/** The fee payer must be a human-owned wallet that can sign and pay. The mint and its
 * program-derived accounts (sharing config, bonding curve, canonical pool) can never sign
 * a transaction, so a plan naming one as fee payer could never be executed. */
function validateFeePayer(mintAddress:string,feePayer:string):void{
 publicKey(feePayer);const mint=new PublicKey(mintAddress);
 requireCondition(feePayer!==mintAddress&&feePayer!==feeSharingConfigPda(mint).toBase58()&&feePayer!==bondingCurvePda(mint).toBase58()&&feePayer!==canonicalPumpPoolPda(mint).toBase58(),'INVALID_FEE_PAYER');
}
export async function distributionInstructions(mintAddress:string,feePayer:string,phase:'bonding_curve'|'graduated',recipients:readonly FeeRecipient[]):Promise<InstructionDto[]>{
 publicKey(mintAddress);validateFeePayer(mintAddress,feePayer);
 requireCondition(phase==='bonding_curve'||phase==='graduated','INVALID_ECONOMY_PHASE');
 const snapshotRecipients=cloneStructured(recipients,'INVALID_RECIPIENTS');
 validateRecipients(snapshotRecipients,10000);
 const mint=new PublicKey(mintAddress),payer=new PublicKey(feePayer),config=feeSharingConfigPda(mint);
 const sharing:SharingConfig={version:2,mint,admin:payer,adminRevoked:true,shareholders:snapshotRecipients.map(recipient=>({address:new PublicKey(recipient.address),shareBps:recipient.share_bps}))};
 const instructions:TransactionInstruction[]=[];
 if(phase==='graduated')instructions.push(await PUMP_SDK.transferCreatorFeesToPumpV2({payer,mint,quoteMint:NATIVE_MINT,quoteTokenProgram:TOKEN_PROGRAM_ID}));
 instructions.push(await PUMP_SDK.distributeCreatorFeesV2({mint,sharingConfig:sharing,sharingConfigAddress:config,quoteMint:NATIVE_MINT,payer,shouldInitializeAta:false,quoteTokenProgram:TOKEN_PROGRAM_ID}));
 return messageInstructionDtos(instructions,feePayer);
}
/** Offline instruction-only builder. State must come from a backend-controlled finalized resolver, never client/agent claims. */
export async function buildUnsignedEconomyPlan(binding:EconomyBinding,policy:EconomyPolicy,state:EconomyChainState,request:{plan_id:string;fee_payer:string;action:UnsignedEconomyPlan['action']}):Promise<Readonly<UnsignedEconomyPlan>>{
 binding=validateBinding(cloneStructured(binding,'INVALID_ECONOMY_BINDING'),{zeroWidth:'stored'});policy=normalizeStoredEconomyPolicy(policy);state=cloneStructured(state,'INVALID_CHAIN_STATE');request=cloneStructured(request,'INVALID_PLAN_REQUEST');
 requireCondition(state!==null&&typeof state==='object'&&!Array.isArray(state),'INVALID_CHAIN_STATE');
 onlyFields(request,['plan_id','fee_payer','action'],'INVALID_PLAN_REQUEST');
 requireCondition(policyBlockReason(binding,policy)===null,'INACTIVE_ECONOMY_POLICY');validateText(request.plan_id,160,'INVALID_PLAN_ID');
 // The plan_id names the plan in human review: a value of only combining
 // marks, joiners or blank fillers passes validateText yet renders blank,
 // so distinct plans would carry the same visible id. Same visible-text
 // rule the launch name and symbol already apply. New requests only;
 // stored bindings and policies keep their re-read rule.
 requireVisibleText(request.plan_id,'INVALID_PLAN_ID');requirePlainName(request.plan_id,'INVALID_PLAN_ID');validateFeePayer(binding.mint_address,request.fee_payer);
 requireCondition(request.action==='setup_fee_sharing'||request.action==='distribute_creator_fees','UNSUPPORTED_ECONOMY_ACTION');
 requireCondition(policy.allowed_actions.includes(request.action==='setup_fee_sharing'?'propose_fee_setup':'propose_fee_claim'),'ACTION_NOT_PERMITTED');
 requireCondition(state.network===binding.network&&state.genesis_hash===binding.genesis_hash&&state.mint_address===binding.mint_address,'CHAIN_STATE_IDENTITY_MISMATCH');
 requireCondition(Number.isSafeInteger(state.slot)&&state.slot>=binding.launch_slot,'STALE_CHAIN_STATE');requireCondition(['bonding_curve','graduated'].includes(state.phase),'INVALID_ECONOMY_PHASE');
 requireCondition(state.holder_rewards===false&&state.cashback===false&&state.mayhem===false&&state.quote_mint===NATIVE_MINT.toBase58(),'UNSUPPORTED_ECONOMY_COIN_MODE');
 const mint=new PublicKey(binding.mint_address),sharingAddress=feeSharingConfigPda(mint).toBase58(),recipients=policyRecipients(policy);
 // The mint and its sharing-config PDA have no signer that could ever withdraw a fee share,
 // and setup permanently revokes admin updates, so a share naming either would strand that
 // fraction of every distribution. The policy cannot know the mint; this is the first point
 // where both identities are known, and it covers setup and distribute alike.
 requireCondition(!recipients.some(recipient=>recipient.address===binding.mint_address||recipient.address===sharingAddress),'RECIPIENT_IS_MINT_OR_SHARING_CONFIG');
 requireCondition(Object.hasOwn(state,'sharing_config')&&state.sharing_config!==undefined,'SHARING_CONFIG_REQUIRED');
 requireCondition(state.sharing_config===null||(typeof state.sharing_config==='object'&&!Array.isArray(state.sharing_config)),'INVALID_SHARING_CONFIG');
 requireCondition(state.creator_public_key===(state.sharing_config!==null?sharingAddress:binding.creator_public_key),'CHAIN_CREATOR_MISMATCH');
 if(state.sharing_config!==null)requireCondition(state.sharing_config.status==='active','SHARING_CONFIG_NOT_ACTIVE');
 let instructions:InstructionDto[];const warnings:string[]=[];let recipientShares:readonly FeeRecipient[]=recipients;
 if(request.action==='setup_fee_sharing'){
  requireCondition(!state.sharing_config||state.sharing_config.admin_revoked===false,'SHARING_ADMIN_REVOKED');
  requireCondition(!state.sharing_config||state.sharing_config.version!==1,'LEGACY_SHARING_CONFIG_UNSUPPORTED');
  requireCondition(!state.sharing_config||state.sharing_config.version===2,'UNSUPPORTED_SHARING_CONFIG_VERSION');
  // The creator and its 100% share are the defaults only when no sharing config exists yet. An observed
  // config is read as it is, so a missing admin or shareholder list is refused instead of replaced.
  const authority=state.sharing_config?state.sharing_config.admin:binding.creator_public_key;requireCondition(authority===binding.creator_public_key,'SHARING_ADMIN_NOT_OWNER_CREATOR');
  const current=state.sharing_config?state.sharing_config.shareholders:[{address:binding.creator_public_key,share_bps:10000}];validateRecipients(current,10000);
  const result:TransactionInstruction[]=[];
  if(!state.sharing_config)result.push(await PUMP_SDK.createFeeSharingConfig({creator:new PublicKey(authority),mint,pool:state.phase==='graduated'?canonicalPumpPoolPda(mint):null}));
  result.push(await PUMP_SDK.updateFeeSharesV2({authority:new PublicKey(authority),mint,currentShareholders:current.map(recipient=>new PublicKey(recipient.address)),newShareholders:recipients.map(recipient=>({address:new PublicKey(recipient.address),shareBps:recipient.share_bps})),quoteMint:NATIVE_MINT,quoteTokenProgram:TOKEN_PROGRAM_ID}));
  instructions=messageInstructionDtos(result,request.fee_payer);warnings.push('Final V2 shares permanently revoke fee-sharing admin updates. Pending creator fees are swept to the current (old) shareholders before new shares apply. Setup requires a fresh human review, wallet signatures, live simulation and actual rent/network-fee quote.');
 }else{
  requireCondition(state.sharing_config!=null,'SHARING_CONFIG_REQUIRED');requireCondition(state.sharing_config.version!==1,'LEGACY_SHARING_CONFIG_UNSUPPORTED');requireCondition(state.sharing_config.version===2,'UNSUPPORTED_SHARING_CONFIG_VERSION');
  // An observed config is read as it is (see setup above): a malformed admin
  // or admin_revoked is not a resolver observation and is refused, except the
  // canonical zero admin the resolver preserves once admin is revoked.
  requireCondition(typeof state.sharing_config.admin_revoked==='boolean','INVALID_SHARING_CONFIG');
  if(!(state.sharing_config.admin_revoked&&state.sharing_config.admin===PublicKey.default.toBase58()))publicKey(state.sharing_config.admin);
  // An observed config is read as it is, as in the setup branch: the state
  // resolver always emits an admin key and a boolean admin_revoked, and it
  // preserves a canonical zero admin only as a revoked observation. A
  // config missing either field (or carrying a non-key admin) is not a
  // resolver observation and must not plan a distribution as if it were.
  requireCondition(typeof state.sharing_config.admin_revoked==='boolean','INVALID_SHARING_CONFIG');
  if(!(state.sharing_config.admin_revoked&&state.sharing_config.admin===PublicKey.default.toBase58()))publicKey(state.sharing_config.admin);
  validateRecipients(state.sharing_config.shareholders,10000);
  requireCondition(sameRecipientAllocations(state.sharing_config.shareholders,recipients),'ONCHAIN_SHARE_POLICY_MISMATCH');
  // The distribution instruction accounts follow the on-chain shareholder
  // order, so build (and record) the plan in that order, not policy order.
  recipientShares=state.sharing_config.shareholders;
  instructions=await distributionInstructions(binding.mint_address,request.fee_payer,state.phase,recipientShares);warnings.push('Distribution is permissionless on chain but SPAWN agents only propose it. A human-owned wallet must review, sign and pay the actual network fee. Vault rent and provider dust are excluded from fees actually received.');
 }
 const unsigned:Omit<UnsignedEconomyPlan,'plan_hash'>={plan_id:request.plan_id,economy_id:binding.economy_id,agent_id:binding.agent_id,owner_id:binding.owner_id,policy_version:policy.version,network:binding.network,genesis_hash:binding.genesis_hash,mint_address:binding.mint_address,fee_payer:request.fee_payer,action:request.action,phase:state.phase,observed_slot:state.slot,instructions,recipient_shares:structuredClone(recipientShares),sharing_config_address:sharingAddress,requires_human_review:true,can_sign:false,can_execute:false,irreversible_admin_revocation:request.action==='setup_fee_sharing',warnings};
 return frozen({...unsigned,plan_hash:await sha256(canonicalJson(unsigned))});
}
