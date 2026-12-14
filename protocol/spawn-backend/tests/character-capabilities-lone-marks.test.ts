import { describe, expect, it } from "vitest";
import { characterCapabilities } from "../../src/api/characterMediaSchemas";
const pin={artifact_id:"art_1",owner_id:"owner_1",project_id:"proj_1",sha256:"a".repeat(64),mime_type:"image/png" as const};
const make=(title:string,reason:string|null=null,available=true)=>({version:"character-room-capabilities-v1" as const,available,reason,reference_transport:"private_inline_images" as const,live_avatar_available:false as const,recipes:[],references:[{artifact_id:"art_1",title,pin}]});
describe("characterCapabilities lone combining marks",()=>{
 it("refuses a reference title or unavailable reason of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(characterCapabilities.safeParse(make(v)).success).toBe(false);
   expect(characterCapabilities.safeParse(make("Headshot",v,false)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0915\u093e","Headshot"]) {
   expect(characterCapabilities.safeParse(make(v)).success).toBe(true);
   expect(characterCapabilities.safeParse(make("Headshot",v,false)).success).toBe(true);
  }});
});
