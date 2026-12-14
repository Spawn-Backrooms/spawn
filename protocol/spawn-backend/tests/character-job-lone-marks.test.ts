import { describe, expect, it } from "vitest";
import { characterJob } from "../../src/api/characterMediaSchemas";
const make=(model:string,error_code:string|null=null)=>({job_id:"job_1",revision:1,kind:"image" as const,model,state:"failed" as const,stopped:false,reservation:"released" as const,held_micro_usd:"0",actual_micro_usd:null,artifact_ids:[],error_code,cancel_capability:"stop_future_steps_only" as const,bank_state:"released" as const});
describe("characterJob lone combining marks",()=>{
 it("refuses a model or error_code of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(characterJob.safeParse(make(v)).success).toBe(false);
   expect(characterJob.safeParse(make("gen4.5",v)).success).toBe(false);
  }});
 it("keeps marks on a visible base, spacing marks and null error_code",()=>{
  for(const v of ["Cafe\u0301","\u0915\u093e","gen4.5"]) {
   expect(characterJob.safeParse(make(v)).success).toBe(true);
   expect(characterJob.safeParse(make("gen4.5",v)).success).toBe(true);
  }
  expect(characterJob.safeParse(make("gen4.5",null)).success).toBe(true);
 });
});
