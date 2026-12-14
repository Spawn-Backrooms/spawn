import { describe, expect, it } from "vitest";
import { characterRequest } from "../../src/api/characterMediaSchemas";
const req=(prompt:string)=>({kind:"image" as const,model:"openai/gpt-image-2.5-sunburst",aspect_ratio:"1:1",quality:"auto" as const,prompt});
describe("character prompt lone combining marks",()=>{
 it("refuses a prompt of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]){
   expect(characterRequest.safeParse(req(v)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301 portrait","\u0903","Launch film"]){
   expect(characterRequest.safeParse(req(v)).success).toBe(true);
  }});
});
