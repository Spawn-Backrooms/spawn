import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";
const base=(o:any={})=>({intent_id:"i1",agent_id:"a1",agent_version:1,state:"prepared" as const,expected_wallet_public_key:"wallet1",network:"mainnet",parameters_hash:"h1",transaction_signature:null,verified_mint_address:null,...o});
describe("launch lone combining marks",()=>{
 it("refuses lone-mark network, signature, mint, receipt, signing expiry or history state",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(launch.safeParse(base({network:v})).success).toBe(false);
   expect(launch.safeParse(base({transaction_signature:v})).success).toBe(false);
   expect(launch.safeParse(base({verified_mint_address:v,mint_public_key:v})).success).toBe(false);
   expect(launch.safeParse(base({signing:{unsigned_message_base64:"AA",required_signer_public_keys:["wallet1"],expires_at:v}})).success).toBe(false);
   expect(launch.safeParse(base({history:[{state:v}]})).success).toBe(false);
   expect(launch.safeParse(base({state:"finalized",transaction_signature:"sig",verified_mint_address:"mint",expected_wallet_public_key:"wallet1",verified_receipt:{slot:1,network:v,creator_public_key:"wallet1",mint_address:"mint",wallet_public_key:"wallet1",status:"finalized"}})).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(launch.safeParse(base({network:v,transaction_signature:v,verified_mint_address:v,mint_public_key:v,history:[{state:v}]})).success).toBe(true);
  }});
});
