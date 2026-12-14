import { describe, expect, it } from "vitest";
import { agent, run } from "../../src/api/schemas";
const ag={agent_id:"a1",project_id:"p1",owner_id:"o1",version:1,status:"active" as const,name:"A",model_route_id:"r1",system_instructions:"s",backstory:"b",visibility:"private" as const,verified_mint_address:"m1"};
const rn={run_id:"run1",revision:0,state:"queued" as const,agent_id:"a1",model_route_id:"r1",attempt_id:"at1",attempts:[{attempt_id:"at1",number:1,state:"queued",error_code:null}]};
describe("agent/run identifier lone combining marks",()=>{
 it("refuses lone-mark agent and run identifiers",()=>{
  for(const v of ["\u0301","\u20d0"]){
   for(const f of ["agent_id","project_id","owner_id","model_route_id","verified_mint_address"] as const)
    expect(agent.safeParse({...ag,[f]:v}).success).toBe(false);
   for(const f of ["run_id","agent_id","model_route_id","attempt_id"] as const)
    expect(run.safeParse({...rn,[f]:v}).success).toBe(false);
   expect(run.safeParse({...rn,attempts:[{attempt_id:v,number:1,state:"queued",error_code:null}]}).success).toBe(false);
  }});
 it("keeps marks on a visible base and spacing marks",()=>{
  for(const v of ["Cafe\u0301","\u0903"]){
   expect(agent.safeParse({...ag,agent_id:v,project_id:v,owner_id:v,model_route_id:v,verified_mint_address:v}).success).toBe(true);
   expect(run.safeParse({...rn,run_id:v,agent_id:v,model_route_id:v,attempt_id:v,attempts:[{attempt_id:v,number:1,state:"queued",error_code:null}]}).success).toBe(true);
  }});
});
