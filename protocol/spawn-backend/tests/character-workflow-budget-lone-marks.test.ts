import { describe, expect, it } from "vitest";
import { characterSharedBudget, characterWorkflow } from "../../src/api/characterMediaSchemas";
const wf=(created_at:string,updated_at:string)=>({workflow_id:"wf_1",room_id:"room_1",revision:1,kind:"image" as const,state:"succeeded" as const,execution_mode:"live" as const,job_id:null,stopped:false,result_access_allowed:true,created_at,updated_at});
const budget=(name:string)=>({budget_id:"bud_1",name,room_ids:["room_1"],limit_micro_usd:"100"});
describe("character workflow/budget lone combining marks",()=>{
 it("refuses timestamps or a budget name of only lone marks",()=>{
  for(const v of ["\u0301","\u20d0","\u0301\u20d0"]) {
   expect(characterWorkflow.safeParse(wf(v,"2026-12-15T00:00:00Z")).success).toBe(false);
   expect(characterWorkflow.safeParse(wf("2026-12-15T00:00:00Z",v)).success).toBe(false);
   expect(characterSharedBudget.safeParse(budget(v)).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0915\u093e","2026-12-15T00:00:00Z"]) {
   expect(characterWorkflow.safeParse(wf(v,v)).success).toBe(true);
   expect(characterSharedBudget.safeParse(budget(v)).success).toBe(true);
  }});
});
