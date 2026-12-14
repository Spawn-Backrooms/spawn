import { describe, expect, it } from "vitest";
import { model } from "../../src/api/schemas";
const base={route_id:"route_1",provider:"openai",model:"gpt-x",purpose:"generation" as const,enabled:true,input_token_limit:1000,output_token_limit:1000,pricing_version:"v1",input_micro_usd_per_token:"0.001",output_micro_usd_per_token:"0.002",available:true,unavailable_reason:null};
describe("model metadata lone combining marks",()=>{
 it("refuses lone-mark provider/model/pricing/schema/unavailable reason",()=>{
  for(const v of ["\u0301","\u20d0"]){
   expect(model.safeParse({...base,provider:v}).success).toBe(false);
   expect(model.safeParse({...base,model:v}).success).toBe(false);
   expect(model.safeParse({...base,pricing_version:v}).success).toBe(false);
   expect(model.safeParse({...base,supported_output_schema:v}).success).toBe(false);
   expect(model.safeParse({...base,available:false,unavailable_reason:v}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(model.safeParse({...base,provider:v,supported_output_schema:v}).success).toBe(true);
   expect(model.safeParse({...base,available:false,unavailable_reason:v}).success).toBe(true);
  }});
});
